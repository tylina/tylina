use serde_json::{Value, json};
use tylina_tinymist::{CompilerEnvironment, CompilerRuntime};

fn environment() -> CompilerEnvironment {
    let mut environment = CompilerEnvironment::default();
    for font in typst_assets::fonts() {
        environment.add_font(font.to_vec()).unwrap();
    }
    environment
}

fn presentation_model(source: &str) -> Value {
    let mut runtime = CompilerRuntime::with_environment(environment());
    runtime.serve(
        &json!({
            "id": 1,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": 1,
                "files": [{ "path": "/project/main.typ", "contents": source }],
            },
            "query": { "kind": "compilePresentationModel" },
        })
        .to_string(),
    )["result"]["presentationExportModel"]
        .clone()
}

fn text_elements(model: &Value, page_index: usize) -> Vec<&Value> {
    model["pages"][page_index]["elements"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|element| element["kind"] == "text")
        .collect()
}

#[test]
fn exports_a_proven_uniform_paragraph_as_one_native_reflow_text_box() {
    let model = presentation_model(
        r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
#set text(font: "Libertinus Serif", size: 11pt)
#set par(justify: true, leading: 3pt)
Reliable scientific communication needs coherent editable paragraphs that PowerPoint can reflow
without turning every word into a separate object.
"#,
    );
    let text = text_elements(&model, 0);

    assert_eq!(text.len(), 1, "{model}");
    assert_eq!(text[0]["textBox"]["reflow"], json!(true), "{model}");
    assert_eq!(text[0]["textBox"]["alignment"], json!("justify"), "{model}");
    assert!(
        text[0]["textBox"]["lineSpacing"]
            .as_f64()
            .is_some_and(|spacing| spacing > 0.0),
        "{model}"
    );
    assert!(
        text[0]["text"]
            .as_str()
            .is_some_and(|value| value.contains("without turning every word")),
        "{model}"
    );
    assert_eq!(model["fallbackTextCount"], json!(0), "{model}");
}

#[test]
fn treats_math_capable_fonts_as_ordinary_text_outside_equations() {
    let model = presentation_model(
        r#"
#set page(width: 360pt, height: 200pt, margin: 20pt)
#set text(font: "New Computer Modern", size: 12pt)
This ordinary paragraph uses a font with an OpenType MATH table, but it is not an equation.
"#,
    );
    let text = text_elements(&model, 0);

    assert_eq!(text.len(), 1, "{model}");
    assert_eq!(text[0]["textBox"]["reflow"], json!(true), "{model}");
    assert_eq!(
        text[0]["fontFamily"],
        json!("New Computer Modern"),
        "{model}"
    );
    assert_eq!(model["fallbackTextCount"], json!(0), "{model}");
}

#[test]
fn keeps_wrapped_mixed_style_math_capable_prose_in_one_compiler_paragraph() {
    let model = presentation_model(
        r##"
#set page(width: 360pt, height: 200pt, margin: 20pt)
#set text(font: "New Computer Modern", size: 20pt, fill: rgb("#3e2723"))
This is the #text(fill: rgb("#c62828"), weight: "bold")[Cherry] theme — a Touying
presentation theme inspired by Japanese cherry blossoms.
"##,
    );
    let text = text_elements(&model, 0);
    let paragraph_ids = text
        .iter()
        .filter_map(|element| element["textBox"]["paragraphId"].as_str())
        .collect::<std::collections::BTreeSet<_>>();
    let line_indexes = text
        .iter()
        .filter_map(|element| element["textBox"]["lineIndex"].as_u64())
        .collect::<std::collections::BTreeSet<_>>();
    let contents = text
        .iter()
        .filter_map(|element| element["text"].as_str())
        .collect::<String>();

    assert_eq!(model["fallbackTextCount"], json!(0), "{model}");
    assert_eq!(paragraph_ids.len(), 1, "{model}");
    assert!(line_indexes.len() >= 2, "{model}");
    assert_eq!(
        contents,
        "This is the Cherry theme — a Touying presentation theme inspired by Japanese cherry blossoms."
    );
    assert!(text.iter().any(|element| {
        element["text"] == "Cherry" && element["bold"] == true && element["color"] == "#c62828"
    }));
}

#[test]
fn groups_source_owned_font_fallback_runs_without_a_paragraph_tag() {
    let model = presentation_model(
        r#"
#set page(width: 360pt, height: 200pt, margin: 20pt)
#set text(font: ("New Computer Modern", "DejaVu Sans Mono"), size: 18pt)
#let card(title) = block[#text(weight: "bold", title)]
#card([Sakura Blossom / ກ])
"#,
    );
    let title = text_elements(&model, 0)
        .into_iter()
        .filter(|element| {
            element["text"]
                .as_str()
                .is_some_and(|text| text.contains("Sakura") || text.contains('ກ'))
        })
        .collect::<Vec<_>>();
    let text_box_ids = title
        .iter()
        .filter_map(|element| element["textBox"]["id"].as_str())
        .collect::<std::collections::BTreeSet<_>>();

    assert!(
        title.len() >= 2,
        "the fixture must exercise font fallback: {model}"
    );
    assert_eq!(text_box_ids.len(), 1, "{model}");
    assert!(
        text_box_ids
            .first()
            .is_some_and(|id| id.starts_with("source-text-")),
        "the shared source Markup node must own the text box: {model}"
    );
}

#[test]
fn keeps_complex_styled_paragraphs_line_owned_without_word_fragmentation() {
    let model = presentation_model(
        r#"
#set page(width: 360pt, height: 200pt, margin: 20pt)
#set text(font: "Libertinus Serif", size: 12pt)
#set par(justify: true, leading: 4pt)
Reliable communication keeps *styled evidence* and
#link("https://example.com")[linked evidence] editable without guessing paragraph structure.
"#,
    );
    let text = text_elements(&model, 0);

    assert!(text.len() >= 3, "{model}");
    assert!(text.iter().all(|element| {
        element["textBox"]["id"]
            .as_str()
            .is_none_or(|id| !id.contains("fragment"))
    }));
    assert!(
        model["pages"][0]["elements"]
            .as_array()
            .unwrap()
            .iter()
            .any(|element| {
                element["kind"] == "link" && element["url"] == "https://example.com"
            }),
        "{model}"
    );
}

#[test]
fn preserves_author_intended_linebreaks_as_separate_compiler_lines() {
    let model = presentation_model(
        r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
#set text(font: "Libertinus Serif", size: 11pt)
First semantic line \
Second semantic line
"#,
    );
    let text = text_elements(&model, 0);

    assert!(text.len() >= 2, "{model}");
    assert!(
        text.iter()
            .all(|element| element["textBox"]["reflow"] != true),
        "an explicit Typst linebreak must not be erased by paragraph reflow: {model}"
    );
    assert!(
        text.iter()
            .filter_map(|element| element["textBox"]["lineIndex"].as_u64())
            .collect::<std::collections::BTreeSet<_>>()
            .len()
            >= 2,
        "{model}"
    );
}

#[test]
fn keeps_first_line_indents_as_independent_compiler_positioned_lines() {
    let model = presentation_model(
        r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
#set text(font: "Libertinus Serif", size: 11pt)
#set par(first-line-indent: (amount: 18pt, all: true), justify: true)
An indented paragraph should preserve every physical line without fragmenting each ordinary word
into a separate PowerPoint object.
"#,
    );
    let text = text_elements(&model, 0);

    assert!(text.len() >= 2, "{model}");
    assert!(
        text.iter()
            .all(|element| element["textBox"]["reflow"] != true),
        "PowerPoint must not reflow away a compiler-owned first-line indent: {model}"
    );
    let first_x = text[0]["x"].as_f64().unwrap();
    let following_x = text[1]["x"].as_f64().unwrap();
    assert!(first_x > following_x, "{model}");
    assert!(
        text.iter().all(|element| {
            element["text"]
                .as_str()
                .is_some_and(|line| line.split_whitespace().count() > 1)
        }),
        "an indented line must not become per-word fragments: {model}"
    );
}

#[test]
fn keeps_hanging_indents_as_independent_compiler_positioned_lines() {
    let model = presentation_model(
        r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
#set text(font: "Libertinus Serif", size: 11pt)
#set par(hanging-indent: 18pt, justify: true)
A hanging paragraph keeps its first physical line at the outer edge while every following line
retains the compiler-positioned inset instead of being reflowed by PowerPoint.
"#,
    );
    let text = text_elements(&model, 0);

    assert!(text.len() >= 2, "{model}");
    assert!(
        text.iter().all(|element| element["textBox"].is_null()),
        "an indented paragraph must keep its compiler-positioned physical runs: {model}"
    );
    let first_x = text[0]["x"].as_f64().unwrap();
    let following_x = text[1]["x"].as_f64().unwrap();
    assert!(first_x < following_x, "{model}");
    assert!(
        text.iter().all(|element| {
            element["text"]
                .as_str()
                .is_some_and(|line| line.split_whitespace().count() > 1)
        }),
        "a hanging line must not become per-word fragments: {model}"
    );
}

#[test]
fn keeps_a_highlighted_raw_block_in_one_copyable_text_container() {
    let model = presentation_model(
        r#"
#set page(width: 360pt, height: 200pt, margin: 20pt)
#set text(font: "Libertinus Serif", size: 12pt)
#show raw: set text(font: "DejaVu Sans Mono")
```typ
#let greeting = "hello"
greeting + ", world"
// Keep this comment with the code.
```
"#,
    );
    let code = text_elements(&model, 0)
        .into_iter()
        .filter(|element| element["fontFamily"] == "DejaVu Sans Mono")
        .collect::<Vec<_>>();

    assert!(!code.is_empty(), "{model}");
    assert!(
        code.iter().all(|element| !element["textBox"].is_null()),
        "each syntax-highlighted run must retain its compiler-owned raw line: {model}"
    );
    let container_ids = code
        .iter()
        .filter_map(|element| element["textBox"]["paragraphId"].as_str())
        .collect::<std::collections::BTreeSet<_>>();
    assert_eq!(
        container_ids.len(),
        1,
        "one raw block must become one copyable PowerPoint text container: {model}"
    );
    let mut lines = std::collections::BTreeMap::<u64, String>::new();
    for element in code {
        let line = element["textBox"]["lineIndex"].as_u64().unwrap();
        lines
            .entry(line)
            .or_default()
            .push_str(element["text"].as_str().unwrap());
    }
    assert_eq!(
        lines.into_values().collect::<Vec<_>>(),
        vec![
            "#let greeting = \"hello\"",
            "greeting + \", world\"",
            "// Keep this comment with the code.",
        ],
        "copy order and author whitespace must come from Typst's raw lines: {model}"
    );
}

#[test]
fn keeps_inline_raw_inside_its_compiler_paragraph_instead_of_a_block_container() {
    let model = presentation_model(
        r#"
#set page(width: 360pt, height: 200pt, margin: 20pt)
#set text(font: "Libertinus Serif", size: 12pt)
Text before `inline code` and text after it stay in one copyable line.
"#,
    );
    let text = text_elements(&model, 0);

    assert!(text.len() >= 3, "{model}");
    let container_ids = text
        .iter()
        .filter_map(|element| element["textBox"]["paragraphId"].as_str())
        .collect::<std::collections::BTreeSet<_>>();
    assert_eq!(container_ids.len(), 1, "{model}");
    assert!(
        container_ids
            .iter()
            .all(|container| container.starts_with("paragraph-")),
        "inline raw belongs to the surrounding Typst paragraph: {model}"
    );
}

#[test]
fn keeps_simple_inline_math_inside_its_compiler_paragraph() {
    let model = presentation_model(
        r#"
#set page(width: 240pt, height: 160pt, margin: 12pt)
#set text(font: "Libertinus Serif", size: 12pt)
Suppose to the contrary that $p_1, p_2, dots, p_n$ is a finite enumeration of all primes.
Set $P = p_1 p_2 dots p_n$. Since $P + 1$ is not in our list, it cannot be prime.
"#,
    );
    let text = text_elements(&model, 0);

    assert!(text.len() > 10, "{model}");
    assert!(
        text.iter().all(|element| !element["textBox"].is_null()),
        "ordinary text and simple inline math must keep the compiler-owned line: {model}"
    );
    let paragraph_ids = text
        .iter()
        .filter_map(|element| element["textBox"]["paragraphId"].as_str())
        .collect::<std::collections::BTreeSet<_>>();
    assert_eq!(paragraph_ids.len(), 1, "{model}");
    assert!(
        paragraph_ids
            .iter()
            .all(|paragraph| paragraph.starts_with("paragraph-")),
        "inline equations must prefer the surrounding paragraph over equation-only boxes: {model}"
    );
    assert!(
        text.iter()
            .any(|element| element["fontFamily"] == "Cambria Math"),
        "the shared paragraph must preserve editable math runs: {model}"
    );
    assert!(
        text.iter()
            .filter_map(|element| element["textBox"]["lineIndex"].as_u64())
            .collect::<std::collections::BTreeSet<_>>()
            .len()
            > 1,
        "the paragraph fixture must exercise multiple compiler-owned lines: {model}"
    );
}

#[test]
fn keeps_even_tiny_explicit_spacing_out_of_plain_text_boxes() {
    let model = presentation_model(
        r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
Left#h(0.1pt)Right
"#,
    );
    let text = text_elements(&model, 0);

    assert_eq!(text.len(), 2, "{model}");
    assert!(
        text.iter().all(|element| element["textBox"].is_null()),
        "an explicit Typst layout node must win even when its visual gap is below a tolerance: {model}"
    );
}

#[test]
fn preserves_compiler_owned_raw_alignment_in_the_shared_text_container() {
    let model = presentation_model(
        r#"
#set page(width: 360pt, height: 200pt, margin: 20pt)
#set raw(align: center)
```typ
short
a much longer raw line
```
"#,
    );
    let code = text_elements(&model, 0);

    assert!(!code.is_empty(), "{model}");
    assert!(
        code.iter()
            .all(|element| element["textBox"]["alignment"] == "center"),
        "raw alignment must come from RawElem rather than rendered token positions: {model}"
    );
    assert_eq!(
        code.iter()
            .filter_map(|element| element["textBox"]["paragraphId"].as_str())
            .collect::<std::collections::BTreeSet<_>>()
            .len(),
        1,
        "{model}"
    );
}

#[test]
fn keeps_raw_line_numbers_across_author_owned_blank_lines() {
    let model = presentation_model(
        r#"
#set page(width: 360pt, height: 200pt, margin: 20pt)
```typ
#let x = 1

x + 1
```
"#,
    );
    let code = text_elements(&model, 0);
    let line_indexes = code
        .iter()
        .filter_map(|element| element["textBox"]["lineIndex"].as_u64())
        .collect::<std::collections::BTreeSet<_>>();

    assert_eq!(
        line_indexes,
        [0_u64, 2]
            .into_iter()
            .collect::<std::collections::BTreeSet<_>>(),
        "{model}"
    );
    assert_eq!(
        code.iter()
            .filter_map(|element| element["textBox"]["paragraphId"].as_str())
            .collect::<std::collections::BTreeSet<_>>()
            .len(),
        1,
        "a blank source line must not split the raw block container: {model}"
    );
}

#[test]
fn uses_the_visible_raw_content_bounds_inside_a_custom_block_wrapper() {
    let model = presentation_model(
        r#"
#set page(width: 360pt, height: 200pt, margin: 20pt)
#show raw.where(block: true): it => block(fill: luma(230), inset: 8pt, it)
```typ
short
a much longer raw line
```
"#,
    );
    let code = text_elements(&model, 0);

    assert!(!code.is_empty(), "{model}");
    let left = code
        .iter()
        .map(|element| element["x"].as_f64().unwrap())
        .fold(f64::INFINITY, f64::min);
    let right = code
        .iter()
        .map(|element| element["x"].as_f64().unwrap() + element["width"].as_f64().unwrap())
        .fold(f64::NEG_INFINITY, f64::max);
    assert!(
        code.iter().all(|element| {
            let text_box = &element["textBox"];
            (text_box["x"].as_f64().unwrap() - left).abs() < 0.05
                && (text_box["width"].as_f64().unwrap() - (right - left)).abs() < 0.05
        }),
        "a decorative wrapper must not become the editable code bounds: {model}"
    );
}

#[test]
fn groups_a_simple_equation_by_its_compiler_tag_when_no_paragraph_box_survives() {
    let model = presentation_model(
        r#"
#set page(width: 360pt, height: 200pt, margin: 20pt)
#table(columns: 1, inset: 8pt, [$pi r^2$])
"#,
    );
    let math = text_elements(&model, 0)
        .into_iter()
        .filter(|element| element["fontFamily"] == "Cambria Math")
        .collect::<Vec<_>>();

    assert!(math.len() >= 3, "{model}");
    assert!(
        math.iter().all(|element| !element["textBox"].is_null()),
        "simple math runs should keep their compiler-owned equation: {model}"
    );
    let container_ids = math
        .iter()
        .filter_map(|element| element["textBox"]["paragraphId"].as_str())
        .collect::<std::collections::BTreeSet<_>>();
    assert_eq!(container_ids.len(), 1, "{model}");
    assert!(
        container_ids
            .iter()
            .all(|container| container.starts_with("equation-")),
        "{model}"
    );
}

#[test]
fn marks_rtl_runs_and_keeps_them_out_of_ltr_paragraph_reflow() {
    let model = presentation_model(
        r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
#set text(font: "DejaVu Sans Mono", size: 11pt, dir: rtl, lang: "ar")
مرحبا بالعالم هذا سطر عربي طويل يلتف مع الحفاظ على اتجاه الكتابة الصحيح في العرض التقديمي.
"#,
    );
    let text = text_elements(&model, 0);

    assert!(!text.is_empty(), "{model}");
    assert!(
        text.iter().all(|element| element["rtl"] == true),
        "each compiler-isolated RTL run must carry its writing direction: {model}"
    );
    assert!(
        text.iter().all(|element| element["textBox"].is_null()),
        "RTL runs must not enter the LTR native paragraph merge: {model}"
    );
    assert_eq!(model["fallbackTextCount"], json!(0), "{model}");
}
