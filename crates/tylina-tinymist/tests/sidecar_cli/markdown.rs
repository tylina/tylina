use serde_json::json;

use super::{MAIN_FILE, run_sidecar, serve_request, serve_workspace_request_with_resources};

#[test]
fn content_paste_returns_switchable_parser_backed_candidates() {
    let source = "Before ";
    let response = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "prepareContentPaste",
            "filePath": MAIN_FILE,
            "startOffset": source.len(),
            "endOffset": source.len(),
            "text": "# Heading\n\nText with **bold** and [link](https://typst.app)."
        }),
    ));

    let plan = &response["contentPastePlan"];
    assert_eq!(plan["detectedFormat"], "markdown");
    assert!(
        plan["plainSource"]
            .as_str()
            .unwrap()
            .starts_with("\\# Heading")
    );
    assert!(plan["markdownSource"].as_str().unwrap().contains("Heading"));
    assert_eq!(
        plan["typstSource"],
        "# Heading\n\nText with **bold** and [link](https://typst.app)."
    );
}

#[test]
fn content_paste_uses_native_typst_markup_for_markdown_styles_and_raw() {
    let markdown = concat!(
        "包含 **粗体文字**、*斜体文字*、***粗斜体文字*** 和 `行内代码`。\n\n",
        "```typst\n#let value = 1\n```"
    );
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareContentPaste",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "text": markdown
        }),
    ));

    let plan = &response["contentPastePlan"];
    assert_eq!(plan["detectedFormat"], "markdown");
    let converted = plan["markdownSource"]
        .as_str()
        .expect("sidecar should return converted Markdown source");
    assert!(
        converted.contains("*粗体文字*"),
        "converted source: {converted}"
    );
    assert!(
        converted.contains("_斜体文字_"),
        "converted source: {converted}"
    );
    assert!(converted.contains("粗斜体文字"));
    assert!(
        converted.contains("`行内代码`"),
        "converted source: {converted}"
    );
    assert!(converted.contains("```typst\n#let value = 1\n```"));
    assert!(!converted.contains("#strong["));
    assert!(!converted.contains("#emph["));
    assert!(!converted.contains("#raw(block:false"));
    assert!(!converted.contains("#raw(block:true"));
}

#[test]
fn content_paste_uses_self_contained_native_typst_lists() {
    let markdown = concat!(
        "\\*保留字面星号\\*\n\n",
        "- 苹果\n",
        "- 橙子\n",
        "  - 砂糖橘\n",
        "  - 脐橙\n\n",
        "1. 前端开发\n",
        "   - HTML\n",
        "   - CSS\n",
        "2. 后端开发\n\n",
        "- [x] 创建项目\n",
        "- [ ] 发布正式版本\n\n",
        "\\# 保留字面井号"
    );
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareContentPaste",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "text": markdown
        }),
    ));

    let converted = response["contentPastePlan"]["markdownSource"]
        .as_str()
        .expect("sidecar should return converted Markdown source");
    assert!(
        !converted.contains("#list("),
        "converted source: {converted}"
    );
    assert!(
        !converted.contains("#enum("),
        "converted source: {converted}"
    );
    assert!(
        !converted.contains("list-helper"),
        "converted source: {converted}"
    );
    assert!(
        !converted.contains("enum-helper"),
        "converted source: {converted}"
    );
    assert!(converted.contains("- [x] 创建项目"), "{converted}");
    assert!(converted.contains("- [ ] 发布正式版本"), "{converted}");
    assert!(!converted.contains(r"\["), "{converted}");
    assert!(!converted.contains(r"\]"), "{converted}");
    assert!(converted.contains(r"\*保留字面星号\*"), "{converted}");
    assert!(converted.contains(r"\# 保留字面井号"), "{converted}");

    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{ "path": MAIN_FILE, "contents": converted }]
        },
        "query": { "kind": "compileToSvgPages" }
    }));
    assert_eq!(
        compiled["pages"].as_array().map(Vec::len),
        Some(1),
        "native Markdown list output should compile through the real Typst sidecar: {compiled}"
    );
}

#[test]
fn content_paste_compiles_mixed_markdown_block_structures() {
    let markdown = concat!(
        "---\n\n",
        "## 列表\n\n",
        "- 苹果\n",
        "- 橙子\n",
        "  - 砂糖橘\n",
        "  - 脐橙\n\n",
        "1. 安装依赖\n",
        "2. 启动程序\n\n",
        "- [x] 创建项目\n",
        "- [ ] 发布正式版本\n\n",
        "> **提示：** 这是一段引用。\n\n",
        "````text\n",
        "internal ``` fence\n",
        "````\n\n",
        "| 姓名 | 状态 |\n",
        "| :--- | ---: |\n",
        "| Alice | 正常 |\n\n",
        "Markdown 脚注。[^note]\n\n",
        "[^note]: 脚注内容。\n\n",
        "---"
    );
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareContentPaste",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "text": markdown
        }),
    ));
    let converted = response["contentPastePlan"]["markdownSource"]
        .as_str()
        .expect("sidecar should return converted Markdown source");

    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{ "path": MAIN_FILE, "contents": converted }]
        },
        "query": { "kind": "compileToSvgPages" }
    }));
    assert_eq!(
        compiled["pages"].as_array().map(Vec::len),
        Some(1),
        "mixed Markdown output should compile through the real Typst sidecar: {compiled}\n{converted}"
    );
}

#[test]
fn content_paste_keeps_markdown_as_the_container_for_latex_math_delimiters() {
    let markdown = concat!(
        "# 数学公式 Markdown 示例\n\n",
        "## 1. 行内公式\n\n",
        "爱因斯坦的质能方程为 \\(E=mc^2\\)。\n\n",
        "## 2. 独立公式\n\n",
        "\\[\nx=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}\n\\]\n\n",
        "$$S=\\pi r^2$$"
    );
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareContentPaste",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "text": markdown,
            "mathConversionMode": "mitex"
        }),
    ));

    let plan = &response["contentPastePlan"];
    assert_eq!(plan["detectedFormat"], "markdown");
    let converted = plan["markdownSource"]
        .as_str()
        .expect("sidecar should return a Markdown conversion");
    assert!(converted.contains("#mi(`E=mc^2`)"));
    assert!(converted.contains("#mitex("));
    assert!(converted.contains("x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}"));
    assert!(converted.contains("#mitex(`S=\\pi r^2`)"));
}

#[test]
fn content_paste_uses_the_selected_native_math_conversion() {
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareContentPaste",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "text": "Formula $x^2$.",
            "mathConversionMode": "native-typst"
        }),
    ));

    let plan = &response["contentPastePlan"];
    let markdown = plan["markdownSource"].as_str().unwrap();
    assert!(!markdown.contains("@preview/mitex"));
    assert!(!markdown.contains("#mi("));
    assert!(markdown.contains("$x^"), "native source: {markdown}");
    assert_eq!(plan["importedMath"]["inline"], false);
    assert_eq!(plan["importedMath"]["display"], false);
}

#[test]
fn content_paste_recognizes_valid_typst_without_filename_heuristics() {
    let source = "Before ";
    let response = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "prepareContentPaste",
            "filePath": MAIN_FILE,
            "startOffset": source.len(),
            "endOffset": source.len(),
            "text": "#let answer = 42\n\n= Result"
        }),
    ));

    assert_eq!(response["contentPastePlan"]["detectedFormat"], "typst");
}

#[test]
fn content_paste_converts_latex_with_tylax_and_real_typst() {
    let source = "Before ";
    let latex = concat!(
        "\\documentclass{article}\n",
        "\\begin{document}\n",
        "\\section{Introduction}\n",
        "Energy is $E = mc^2$.\n",
        "\\end{document}"
    );
    let response = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "prepareContentPaste",
            "filePath": MAIN_FILE,
            "startOffset": source.len(),
            "endOffset": source.len(),
            "text": latex
        }),
    ));

    let plan = &response["contentPastePlan"];
    assert_eq!(plan["detectedFormat"], "tex");
    let converted = plan["texSource"]
        .as_str()
        .expect("Tylax should return converted Typst source");
    assert!(converted.contains("= Introduction"));
    assert!(
        converted.contains("$E = m c^(2)$"),
        "converted source: {converted}"
    );

    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{ "path": MAIN_FILE, "contents": converted }]
        },
        "query": { "kind": "compileToSvgPages" }
    }));
    assert_eq!(
        compiled["pages"].as_array().map(Vec::len),
        Some(1),
        "Tylax output should compile through the real Typst sidecar"
    );
}

#[test]
fn markdown_paste_imports_missing_math_bindings_once() {
    let source = "Document text.";
    let response = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "prepareMarkdownPaste",
            "filePath": MAIN_FILE,
            "startOffset": source.len(),
            "endOffset": source.len(),
            "markdown": "Inline $x$.\n\n$$y$$\n\nMore $z$.",
            "mathConversionMode": "mitex"
        }),
    ));

    let plan = response["markdownPastePlan"]["source"]
        .as_str()
        .expect("sidecar should return converted source");
    assert!(plan.starts_with("#import \"@preview/mitex:0.2.7\": mi, mitex\n\n"));
    assert_eq!(plan.matches("#import").count(), 1);
    assert_eq!(plan.matches("#mi(").count(), 2);
    assert_eq!(plan.matches("#mitex(").count(), 1);
}

#[test]
fn markdown_paste_reuses_math_bindings_available_at_the_insertion_point() {
    let source = concat!(
        "#let mi(body) = raw(body)\n",
        "#let mitex(body) = raw(block: true, body)\n",
        "Document text."
    );
    let response = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "prepareMarkdownPaste",
            "filePath": MAIN_FILE,
            "startOffset": source.len(),
            "endOffset": source.len(),
            "markdown": "$x$\n\n$$y$$",
            "mathConversionMode": "mitex"
        }),
    ));

    let plan = response["markdownPastePlan"]["source"]
        .as_str()
        .expect("sidecar should return converted source");
    assert!(!plan.contains("#import"));
    assert!(plan.contains("#mi(`x`)"));
    assert!(plan.contains("#mitex(`y`)"));
    assert!(!plan.contains("#mi(`x`);"));
    assert!(!plan.contains("#mitex(`y`);"));
}

#[test]
fn markdown_paste_imports_only_the_missing_binding() {
    let source = "#let mi(body) = raw(body)\nDocument text.";
    let response = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "prepareMarkdownPaste",
            "filePath": MAIN_FILE,
            "startOffset": source.len(),
            "endOffset": source.len(),
            "markdown": "$x$\n\n$$y$$",
            "mathConversionMode": "mitex"
        }),
    ));

    let plan = response["markdownPastePlan"]["source"]
        .as_str()
        .expect("sidecar should return converted source");
    assert!(plan.starts_with("#import \"@preview/mitex:0.2.7\": mitex\n\n"));
}

#[test]
fn markdown_math_paste_plan_compiles_with_real_mitex() {
    let source = "Document text.";
    let response = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "prepareMarkdownPaste",
            "filePath": MAIN_FILE,
            "startOffset": source.len(),
            "endOffset": source.len(),
            "markdown": "Energy $E = mc^2$.\n\n$$x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}$$",
            "mathConversionMode": "mitex"
        }),
    ));
    let plan = response["markdownPastePlan"]["source"]
        .as_str()
        .expect("sidecar should return converted source");
    assert!(plan.contains("#mitex(`x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}`)"));
    assert!(!plan.contains("#mitex(`x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}`);"));
    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{ "path": MAIN_FILE, "contents": plan }]
        },
        "query": { "kind": "compileToSvgPages" }
    }));

    assert_eq!(
        compiled["pages"].as_array().map(Vec::len),
        Some(1),
        "generated Markdown paste source should compile through real Typst and MiTeX"
    );
}

#[test]
fn markdown_math_paste_plan_compiles_as_native_typst_with_tylax() {
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareMarkdownPaste",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "markdown": "Energy $E = mc^2$.\n\n$$x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}$$",
            "mathConversionMode": "native-typst"
        }),
    ));
    let plan = response["markdownPastePlan"]["source"]
        .as_str()
        .expect("sidecar should return native Typst math source");
    assert!(!plan.contains("@preview/mitex"));
    assert!(!plan.contains("#mi("));
    assert!(!plan.contains("#mitex("));
    assert!(plan.contains("sqrt"));

    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{ "path": MAIN_FILE, "contents": plan }]
        },
        "query": { "kind": "compileToSvgPages" }
    }));

    assert_eq!(
        compiled["pages"].as_array().map(Vec::len),
        Some(1),
        "Tylax-generated native math should compile through real Typst"
    );
}

#[test]
fn normalized_markdown_headings_without_automatic_labels_compile_with_real_typst() {
    let markdown = concat!(
        "## 1. 行内公式\n\n",
        "爱因斯坦质能方程为 $E = mc^2$。\n\n",
        "Markdown 源码：\n\n",
        "```\n爱因斯坦质能方程为 \\(E = mc^2\\)。\n```\n\n",
        "脚注引用[^note]。\n\n",
        "[^note]: 脚注正文。"
    );
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareMarkdownPaste",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "markdown": markdown,
            "mathConversionMode": "mitex"
        }),
    ));
    let plan = response["markdownPastePlan"]["source"]
        .as_str()
        .expect("sidecar should return normalized Markdown source");
    assert!(plan.contains("== 1. 行内公式"));
    assert!(!plan.contains("<1-行内公式>"));
    assert!(!plan.contains("1\\."));
    assert!(!plan.contains("#label("));
    assert!(!plan.contains("#raw(block:true"));
    assert!(plan.contains("#mi(`E = mc^2`)"));
    assert!(!plan.contains("#mi(`E = mc^2`);"));
    assert!(plan.contains("```\n爱因斯坦质能方程为 \\(E = mc^2\\)。\n```"));
    assert!(plan.contains("#footnote[脚注正文。"));
    assert!(plan.contains("<note>"));

    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{ "path": MAIN_FILE, "contents": plan }]
        },
        "query": { "kind": "compileToSvgPages" }
    }));

    assert_eq!(
        compiled["pages"].as_array().map(Vec::len),
        Some(1),
        "normalized headings, labels, raw blocks, and MiTeX calls should compile"
    );
}

#[test]
fn markdown_paste_checks_math_bindings_in_the_exact_insertion_scope() {
    let source = concat!(
        "#let mitex(body) = raw(block: true, body)\n",
        "#box[\n",
        "#let mi(body) = raw(body)\n",
        "Inside\n",
        "]\n",
        "Outside"
    );
    let inside_offset = source
        .find("Inside")
        .expect("fixture should contain inside text");
    let outside_offset = source
        .find("Outside")
        .expect("fixture should contain outside text");

    let inside = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "prepareMarkdownPaste",
            "filePath": MAIN_FILE,
            "startOffset": inside_offset,
            "endOffset": inside_offset,
            "markdown": "$x$\n\n$$y$$",
            "mathConversionMode": "mitex"
        }),
    ));
    let outside = run_sidecar(serve_request(
        2,
        source,
        json!({
            "kind": "prepareMarkdownPaste",
            "filePath": MAIN_FILE,
            "startOffset": outside_offset,
            "endOffset": outside_offset,
            "markdown": "$x$\n\n$$y$$",
            "mathConversionMode": "mitex"
        }),
    ));

    let inside_plan = inside["markdownPastePlan"]["source"]
        .as_str()
        .expect("inside paste plan should exist");
    let outside_plan = outside["markdownPastePlan"]["source"]
        .as_str()
        .expect("outside paste plan should exist");
    assert!(!inside_plan.contains("#import"));
    assert!(outside_plan.starts_with("#import \"@preview/mitex:0.2.7\": mi\n\n"));
}

#[test]
fn markdown_gfm_table_paste_plan_compiles_with_real_typst() {
    let markdown = concat!(
        "| Name | Value |\n",
        "| :--- | ---: |\n",
        "| **Alpha** | [1](https://example.com/a) |\n",
        "| Beta | 2 |"
    );
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareMarkdownPaste",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "markdown": markdown
        }),
    ));
    let plan = response["markdownPastePlan"]["source"]
        .as_str()
        .expect("sidecar should return converted table source");
    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{ "path": MAIN_FILE, "contents": plan }]
        },
        "query": { "kind": "compileToSvgPages" }
    }));

    assert_eq!(
        compiled["pages"].as_array().map(Vec::len),
        Some(1),
        "cmarker GFM table output should compile through real Typst"
    );
}

#[test]
fn markdown_image_paste_plan_compiles_with_a_real_workspace_resource() {
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareMarkdownPaste",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "markdown": "![Diagram](assets/diagram.svg)"
        }),
    ));
    let plan = response["markdownPastePlan"]["source"]
        .as_str()
        .expect("sidecar should return converted image source");
    assert!(plan.contains("#image(\"assets/diagram.svg\""));

    let compiled = run_sidecar(serve_workspace_request_with_resources(
        2,
        vec![(MAIN_FILE, plan)],
        vec![(
            "/workspace/assets/diagram.svg",
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="green"/></svg>"#,
        )],
        json!({ "kind": "compileToSvgPages" }),
    ));

    assert_eq!(
        compiled["pages"].as_array().map(Vec::len),
        Some(1),
        "cmarker image output should compile against the committed workspace resource"
    );
}
