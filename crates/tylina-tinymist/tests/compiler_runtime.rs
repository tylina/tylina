use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::{json, Value};
use tylina_tinymist::{CompilerEnvironment, CompilerRuntime};

fn environment() -> CompilerEnvironment {
    let mut environment = CompilerEnvironment::default();
    for font in typst_assets::fonts() {
        environment.add_font(font.to_vec()).unwrap();
    }
    environment
}

fn request(runtime: &mut CompilerRuntime, revision: usize, source: &str, query: Value) -> Value {
    request_with_features(runtime, revision, source, None, query)
}

fn fallback_svg(page: &Value) -> String {
    page["fallbackLayers"]
        .as_array()
        .expect("presentation page should contain fallback layers")
        .iter()
        .filter_map(|layer| layer["svg"].as_str())
        .collect()
}

fn request_with_features(
    runtime: &mut CompilerRuntime,
    revision: usize,
    source: &str,
    experimental_features: Option<&[&str]>,
    query: Value,
) -> Value {
    let mut request = json!({
        "id": revision,
        "workspace": {
            "rootPath": "/project", "mainFilePath": "/project/main.typ", "sourceRevision": revision,
            "files": [{ "path": "/project/main.typ", "contents": source }],
        },
        "query": query,
    });
    if let Some(features) = experimental_features {
        request["workspace"]["experimentalFeatures"] = json!(features);
    }
    runtime.serve(&request.to_string())
}

#[test]
fn evaluates_typst_code_against_the_current_compiled_document() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = "= First\n\n#pagebreak()\n\n= Second\n";
    let response = request(
        &mut runtime,
        1,
        source,
        json!({
            "kind": "evaluateExpression",
            "expression": "query(heading).map(it => it.body)"
        }),
    );

    assert_eq!(
        response["result"]["documentEvaluation"]["value"],
        json!([
            { "func": "text", "text": "First" },
            { "func": "text", "text": "Second" }
        ])
    );

    let arithmetic = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "evaluateExpression", "expression": "(2 + 3) * 4" }),
    );
    assert_eq!(
        arithmetic["result"]["documentEvaluation"],
        json!({ "value": 20 })
    );

    let workspace_read = runtime.serve(
        &json!({
            "id": 2,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": 2,
                "files": [{ "path": "/project/main.typ", "contents": source }],
                "resources": [{
                    "path": "/project/data.txt",
                    "contentsBase64": "d29ya3NwYWNlIGRhdGE="
                }]
            },
            "query": {
                "kind": "evaluateExpression",
                "expression": "read(\"data.txt\")"
            }
        })
        .to_string(),
    );
    assert_eq!(
        workspace_read["result"]["documentEvaluation"],
        json!({ "value": "workspace data" }),
        "{workspace_read}"
    );
}

#[test]
fn rejects_invalid_or_oversized_typst_evaluation_requests() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let invalid = request(
        &mut runtime,
        1,
        "Document",
        json!({ "kind": "evaluateExpression", "expression": "1 +" }),
    );
    assert!(
        invalid["error"]
            .as_str()
            .is_some_and(|message| message.contains("failed to evaluate Typst expression")),
        "{invalid}"
    );

    let oversized = request(
        &mut runtime,
        1,
        "Document",
        json!({ "kind": "evaluateExpression", "expression": "x".repeat(64 * 1024 + 1) }),
    );
    assert!(
        oversized["error"]
            .as_str()
            .is_some_and(|message| message.contains("65536-byte limit")),
        "{oversized}"
    );

    let oversized_result = request(
        &mut runtime,
        1,
        "Document",
        json!({ "kind": "evaluateExpression", "expression": "\"x\" * 600000" }),
    );
    assert!(
        oversized_result["error"]
            .as_str()
            .is_some_and(|message| message.contains("524288-byte JSON limit")),
        "{oversized_result}"
    );
}

#[test]
fn extracts_only_safe_editable_text_from_the_real_typst_frame() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r##"
#set page(width: 240pt, height: 135pt, margin: 12pt)
#set text(font: "Libertinus Serif", size: 18pt, fill: rgb("#123456"), weight: "bold")
#link("https://example.com/evidence")[Editable evidence]

#rotate(20deg)[Rotated stays vector]

$ alpha + beta $
"##;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let model = &response["result"]["presentationExportModel"];

    assert_eq!(
        model["pages"].as_array().map(Vec::len),
        Some(1),
        "{response}"
    );
    assert_eq!(model["editableTextCount"], json!(1), "{response}");
    assert!(
        model["fallbackTextCount"]
            .as_u64()
            .is_some_and(|count| count >= 2),
        "{response}"
    );
    let elements = model["pages"][0]["elements"].as_array().unwrap();
    let linked_text = elements
        .iter()
        .find(|element| element["kind"] == "text" && element["text"] == "Editable evidence")
        .expect("linked text should remain independently editable");
    assert!(linked_text.get("textBox").is_some(), "{response}");
    assert!(
        elements.iter().any(|element| {
            element["kind"] == "text"
                && element["text"] == "Editable evidence"
                && element["fontFamily"] == "Libertinus Serif"
                && element["fontSize"] == 18.0
                && element["color"] == "#123456"
                && element["bold"] == true
        }),
        "{response}"
    );
    assert!(elements.iter().any(|element| {
        element["kind"] == "link" && element["url"] == "https://example.com/evidence"
    }));
    let fallback = fallback_svg(&model["pages"][0]);
    assert!(!fallback.contains("Editable evidence"));
    assert!(fallback.contains("<svg"), "{response}");
    assert!(model["warnings"]
        .as_array()
        .is_some_and(|warnings| !warnings.is_empty()));

    let plain = request(
        &mut runtime,
        2,
        "#set page(width: 240pt, height: 135pt, margin: 12pt)\nPlain editable text",
        json!({ "kind": "compilePresentationModel" }),
    );
    let plain_model = &plain["result"]["presentationExportModel"];
    assert_eq!(plain_model["editableTextCount"], json!(1), "{plain}");
    assert_eq!(plain_model["fallbackTextCount"], json!(0), "{plain}");
    assert!(!fallback_svg(&plain_model["pages"][0]).contains("<use"));
}

#[test]
fn marks_table_cell_text_as_compiler_isolated_instead_of_geometry_merging_it() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
#table(
  columns: 2,
  inset: 4pt,
  [Alpha cell], [Beta cell],
  [Gamma cell], [Delta cell],
)
"#;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let text = response["result"]["presentationExportModel"]["pages"][0]["elements"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|element| element["kind"] == "text")
        .collect::<Vec<_>>();

    assert_eq!(text.len(), 4, "{response}");
    assert!(
        text.iter()
            .all(|element| element.get("textBox") == Some(&Value::Null)),
        "table cells without a retained compiler line frame must stay isolated: {response}"
    );

    let spaced = request(
        &mut runtime,
        2,
        "#set page(width: 240pt, height: 135pt, margin: 12pt)\nLeft#h(12pt)Right",
        json!({ "kind": "compilePresentationModel" }),
    );
    let spaced_text = spaced["result"]["presentationExportModel"]["pages"][0]["elements"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|element| element["kind"] == "text")
        .collect::<Vec<_>>();
    assert_eq!(spaced_text.len(), 2, "{spaced}");
    assert!(
        spaced_text
            .iter()
            .all(|element| element.get("textBox") == Some(&Value::Null)),
        "explicit horizontal spacing cannot be replaced by a guessed text space: {spaced}"
    );
}

#[test]
fn keeps_compiler_paragraph_identity_and_owned_line_order_across_pages() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r#"
#set page(width: 180pt, height: 72pt, margin: 6pt)
#set text(size: 10pt)
#set par(justify: true)
One semantic paragraph continues over several physical pages. Its compiler location stays stable
while retained compiler line frames receive increasing owned-line indexes after page boundaries.
The export model must not restart or guess paragraph ownership from geometry.
"#;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let pages = response["result"]["presentationExportModel"]["pages"]
        .as_array()
        .unwrap();
    assert!(pages.len() >= 2, "{response}");

    let lines_by_page = pages
        .iter()
        .map(|page| {
            let mut lines = page["elements"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|element| element["kind"] == "text" && !element["textBox"].is_null())
                .map(|element| {
                    (
                        element["textBox"]["paragraphId"].as_str().unwrap(),
                        element["textBox"]["lineIndex"].as_u64().unwrap(),
                    )
                })
                .collect::<Vec<_>>();
            lines.dedup();
            lines
        })
        .collect::<Vec<_>>();
    assert!(
        lines_by_page.iter().take(2).all(|lines| !lines.is_empty()),
        "{response}"
    );
    let paragraph_id = lines_by_page[0][0].0;
    assert!(
        lines_by_page
            .iter()
            .flatten()
            .all(|(candidate, _)| *candidate == paragraph_id),
        "{response}"
    );
    assert!(
        lines_by_page
            .windows(2)
            .all(|pages| pages[0].last().unwrap().1 < pages[1].first().unwrap().1),
        "{response}"
    );
}

#[test]
fn exports_compiler_owned_text_lines_with_exact_paragraph_alignment() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
#set text(size: 11pt)
#set align(center)
Centered *evidence* stays owned by its compiled line.

#pagebreak()
#set align(right)
Right aligned text stays attached to its available line width.

#pagebreak()
#set align(left)
#set par(justify: true)
This justified paragraph is long enough to wrap across multiple lines while preserving the
compiler's paragraph owner and exact line boxes.
"#;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let pages = response["result"]["presentationExportModel"]["pages"]
        .as_array()
        .unwrap();

    let centered = pages[0]["elements"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|element| element["kind"] == "text")
        .collect::<Vec<_>>();
    assert!(centered.len() >= 3, "{response}");
    let centered_box = &centered[0]["textBox"];
    assert_eq!(centered_box["alignment"], json!("center"), "{response}");
    assert_eq!(centered_box["reflow"], json!(false), "{response}");
    assert_eq!(centered_box["x"], json!(12.0), "{response}");
    assert_eq!(centered_box["width"], json!(216.0), "{response}");
    assert!(centered
        .iter()
        .all(|element| { element["textBox"]["paragraphId"] == centered_box["paragraphId"] }));
    assert!(centered.iter().take(3).all(|element| {
        element["textBox"]["id"] == centered_box["id"] && element["textBox"]["lineIndex"] == 0
    }));
    assert!(centered.iter().any(|element| {
        element["textBox"]["id"] != centered_box["id"] && element["textBox"]["lineIndex"] == 1
    }));

    let right = pages[1]["elements"]
        .as_array()
        .unwrap()
        .iter()
        .find(|element| element["kind"] == "text" && element["textBox"]["alignment"] == "right")
        .unwrap();
    assert_eq!(right["textBox"]["alignment"], json!("right"), "{response}");
    assert_eq!(right["textBox"]["x"], json!(12.0), "{response}");
    assert_eq!(right["textBox"]["width"], json!(216.0), "{response}");

    let justified = pages[2]["elements"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|element| element["kind"] == "text")
        .collect::<Vec<_>>();
    assert_eq!(justified.len(), 1, "{response}");
    assert_eq!(justified[0]["textBox"]["alignment"], json!("justify"));
    assert_eq!(justified[0]["textBox"]["reflow"], json!(true));
    assert!(justified[0]["textBox"]["lineSpacing"].as_f64().is_some());
    assert_eq!(
        justified[0]["text"],
        json!(
            "This justified paragraph is long enough to wrap across multiple lines while preserving the compiler's paragraph owner and exact line boxes."
        )
    );
    assert!(!justified[0]["textBox"]["id"]
        .as_str()
        .unwrap()
        .contains("fragment"));
}

#[test]
fn keeps_simple_inline_math_editable_and_complex_display_math_as_curves() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
Identity: $alpha + beta = gamma$, area $r^2$, water $H_2 O$, operator $integral$.

$ integral_0^infinity e^(-x^2) dif x $
"#;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let model = &response["result"]["presentationExportModel"];
    let elements = model["pages"][0]["elements"].as_array().unwrap();
    let math_text = elements
        .iter()
        .filter(|element| element["kind"] == "text" && element["fontFamily"] == "Cambria Math")
        .collect::<Vec<_>>();

    assert!(math_text.len() >= 9, "{response}");
    assert!(
        math_text.iter().any(|element| element["text"] == "𝛼"),
        "{response}"
    );
    assert!(
        math_text.iter().any(|element| element["text"] == "∫"),
        "inline symbols must be classified by equation syntax, not visible glyph text: {response}"
    );
    let anchor_baseline = math_text
        .iter()
        .find(|element| {
            element["fontSize"]
                .as_f64()
                .is_some_and(|size| size >= 10.0)
        })
        .and_then(|element| element["baseline"].as_f64())
        .expect("inline math should expose its exact baseline");
    let script_baselines = math_text
        .iter()
        .filter(|element| element["fontSize"].as_f64().is_some_and(|size| size < 10.0))
        .filter_map(|element| element["baseline"].as_f64())
        .collect::<Vec<_>>();
    assert!(
        script_baselines
            .iter()
            .any(|baseline| *baseline < anchor_baseline)
            && script_baselines
                .iter()
                .any(|baseline| *baseline > anchor_baseline),
        "{response}"
    );
    assert!(model["fallbackTextCount"]
        .as_u64()
        .is_some_and(|count| count > 0));
    assert!(
        fallback_svg(&model["pages"][0]).contains("<use"),
        "{response}"
    );
    assert!(
        model["pages"][0]["vectorGroups"]
            .as_array()
            .is_some_and(|groups| groups.len() == 1 && groups[0]["kind"] == "math"),
        "{response}"
    );
}

#[test]
fn extracts_only_safe_filled_rectangles_from_the_real_typst_frame() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r##"
#set page(width: 240pt, height: 135pt, margin: 0pt)
#place(top + left, dx: 24pt, dy: 20pt, rect(width: 48pt, height: 24pt, fill: rgb("#abcdef")))
#place(top + left, dx: 96pt, dy: 20pt, rect(width: 48pt, height: 24pt, fill: blue, stroke: 1pt + black))
"##;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let model = &response["result"]["presentationExportModel"];

    assert_eq!(model["editableShapeCount"], json!(1), "{response}");
    assert_eq!(model["fallbackShapeCount"], json!(1), "{response}");
    assert_eq!(
        model["pages"][0]["fallbackShapeCount"],
        json!(1),
        "{response}"
    );
    assert!(
        model["pages"][0]["elements"]
            .as_array()
            .is_some_and(|elements| elements.iter().any(|element| {
                element["kind"] == "rectangle"
                    && element["fillColor"] == "#abcdef"
                    && element["x"] == 24.0
                    && element["y"] == 20.0
                    && element["width"] == 48.0
                    && element["height"] == 24.0
            })),
        "{response}"
    );
    assert!(
        !fallback_svg(&model["pages"][0])
            .to_ascii_lowercase()
            .contains("abcdef"),
        "{response}"
    );
    assert!(
        model["warnings"]
            .as_array()
            .is_some_and(|warnings| warnings.iter().any(|warning| warning
                .as_str()
                .is_some_and(|message| message.contains("stroke")))),
        "{response}"
    );
}

#[test]
fn preserves_compiled_frame_paint_order_across_fallback_and_editable_layers() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r##"
#set page(width: 240pt, height: 135pt, margin: 0pt)
#place(top + left, dx: 20pt, dy: 20pt,
  rect(width: 100pt, height: 50pt, fill: rgb("#cc0000"), stroke: 1pt + black))
#place(top + left, dx: 30pt, dy: 35pt, text(18pt)[Middle layer])
#place(top + left, dx: 40pt, dy: 30pt,
  rect(width: 100pt, height: 50pt, fill: rgb("#0000cc"), stroke: 1pt + black))
"##;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let page = &response["result"]["presentationExportModel"]["pages"][0];
    let text_order = page["elements"]
        .as_array()
        .and_then(|elements| {
            elements
                .iter()
                .find(|element| element["kind"] == "text" && element["text"] == "Middle layer")
        })
        .and_then(|element| element["paintOrder"].as_u64())
        .expect("middle text should be an ordered editable layer");
    let fallback_layers = page["fallbackLayers"].as_array().unwrap();
    let red_order = fallback_layers
        .iter()
        .find(|layer| {
            layer["svg"]
                .as_str()
                .is_some_and(|svg| svg.contains("#cc0000"))
        })
        .and_then(|layer| layer["paintOrder"].as_u64())
        .expect("red fallback should remain below the text");
    let blue_order = fallback_layers
        .iter()
        .find(|layer| {
            layer["svg"]
                .as_str()
                .is_some_and(|svg| svg.contains("#0000cc"))
        })
        .and_then(|layer| layer["paintOrder"].as_u64())
        .expect("blue fallback should remain above the text");

    assert!(
        red_order < text_order && text_order < blue_order,
        "{response}"
    );
}

#[test]
fn extracts_images_as_independently_editable_presentation_objects() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r#"
#set page(width: 240pt, height: 135pt, margin: 0pt)
#let pixel = bytes((
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
  0, 0, 0, 1, 0, 0, 0, 1, 8, 4, 0, 0, 0, 181, 28, 12, 2,
  0, 0, 0, 11, 73, 68, 65, 84, 120, 218, 99, 100, 248, 15, 0, 1,
  5, 1, 1, 39, 24, 227, 102, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66,
  96, 130,
))
#place(top + left, dx: 24pt, dy: 20pt,
  image(pixel, format: "png", width: 48pt, height: 24pt, alt: "A measured result"))
"#;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let model = &response["result"]["presentationExportModel"];

    assert_eq!(model["editableShapeCount"], json!(1), "{response}");
    assert_eq!(model["fallbackShapeCount"], json!(0), "{response}");
    assert!(
        model["pages"][0]["elements"]
            .as_array()
            .is_some_and(|elements| elements.iter().any(|element| {
                element["kind"] == "image"
                    && element["mediaType"] == "image/png"
                    && element["dataBase64"]
                        .as_str()
                        .is_some_and(|png| png.starts_with("iVBOR"))
                    && element["altText"] == "A measured result"
                    && element["x"] == 24.0
                    && element["y"] == 20.0
                    && element["width"] == 48.0
                    && element["height"] == 24.0
            })),
        "{response}"
    );
    assert!(
        !fallback_svg(&model["pages"][0]).contains("<image"),
        "{response}"
    );
}

#[test]
fn preserves_original_jpeg_bytes_for_an_unclipped_presentation_image() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let jpeg = include_bytes!(
        "../../../integrations/tylina-skill/skills/_shared/scenarios/social-cover/guizang-field-journal/assets/alpine-ridge.jpg"
    );
    let jpeg_base64 = STANDARD.encode(jpeg);
    let response = runtime.serve(
        &json!({
            "id": 1,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": 1,
                "files": [{
                    "path": "/project/main.typ",
                    "contents": "#set page(width: 240pt, height: 135pt, margin: 0pt)\n#place(top + left, dx: 24pt, dy: 20pt, image(\"photo.jpg\", width: 48pt, alt: \"Field sample\"))\n"
                }],
                "resources": [{
                    "path": "/project/photo.jpg",
                    "contentsBase64": jpeg_base64
                }]
            },
            "query": { "kind": "compilePresentationModel" }
        })
        .to_string(),
    );
    let images = response["result"]["presentationExportModel"]["pages"][0]["elements"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|element| element["kind"] == "image")
        .collect::<Vec<_>>();

    assert_eq!(images.len(), 1);
    assert_eq!(images[0]["mediaType"], "image/jpeg");
    assert_eq!(images[0]["dataBase64"], jpeg_base64);
}

#[test]
fn resolves_real_typst_internal_links_to_presentation_pages() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
= First <first>
#link(<second>)[Next by label]
#link((page: 2, x: 0pt, y: 0pt))[Next by position]
#pagebreak()
= Second <second>
#link(<first>)[Back]
"#;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let model = &response["result"]["presentationExportModel"];

    assert_eq!(
        model["pages"].as_array().map(Vec::len),
        Some(2),
        "{response}"
    );
    let first = model["pages"][0]["elements"].as_array().unwrap();
    let second = model["pages"][1]["elements"].as_array().unwrap();
    assert!(
        first
            .iter()
            .filter(|element| { element["kind"] == "slideLink" && element["pageIndex"] == 1 })
            .count()
            >= 2,
        "{response}"
    );
    assert!(
        second
            .iter()
            .any(|element| { element["kind"] == "slideLink" && element["pageIndex"] == 0 }),
        "{response}"
    );
}

#[test]
fn bibliography_file_inspection_uses_the_biblatex_parser_without_compiling_typst() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let response = request(
        &mut runtime,
        1,
        "#let broken =",
        json!({
            "kind": "inspectBibliographyFile",
            "source": "@article{smith2024, title={A {Nested} Title}, DOI={10.1/ABC}, year=2024}"
        }),
    );
    assert_eq!(
        response["result"]["bibliographyFileInspection"]["entries"][0],
        json!({
            "key": "smith2024",
            "kind": "article",
            "citationSource": "@smith2024",
            "fields": {
                "doi": "10.1/ABC",
                "title": "A Nested Title",
                "year": "2024"
            }
        })
    );

    let duplicate = request(
        &mut runtime,
        2,
        "Still valid Typst",
        json!({
            "kind": "inspectBibliographyFile",
            "source": "@misc{same, title={A}}\n@misc{same, title={B}}"
        }),
    );
    assert!(duplicate["error"]
        .as_str()
        .is_some_and(|error| error.contains("duplicate key")));

    let abbreviation = request(
        &mut runtime,
        3,
        "Still valid Typst",
        json!({
            "kind": "inspectBibliographyFile",
            "source": "@string{paperdoi = {10.48550/arXiv.1706.03762}}\n\
                @article{macro-doi, doi=paperdoi, title={A {Stable} Title}}"
        }),
    );
    assert_eq!(
        abbreviation["result"]["bibliographyFileInspection"]["entries"][0]["fields"],
        json!({
            "doi": "10.48550/arXiv.1706.03762",
            "title": "A Stable Title"
        })
    );

    let generated = request(
        &mut runtime,
        4,
        "Still valid Typst",
        json!({
            "kind": "inspectBibliographyFile",
            "source": r"@article{generated, title={Attention \{Is\} All You Need}}"
        }),
    );
    assert_eq!(
        generated["result"]["bibliographyFileInspection"]["entries"][0]["fields"]["title"],
        "Attention {Is} All You Need"
    );
}

#[test]
fn memory_runtime_compiles_maps_and_recovers_after_an_invalid_revision() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let frame = request(
        &mut runtime,
        1,
        "Hello 世界",
        json!({ "kind": "compileToIncrementalSvgFrame", "full": true }),
    );
    assert_eq!(frame["result"]["incrementalSvgFrame"]["pageCount"], 1);
    assert_eq!(frame["result"]["incrementalSvgFrame"]["frameKind"], "new");
    let target = request(
        &mut runtime,
        1,
        "Hello 世界",
        json!({
            "kind": "documentTargetForSourceOffset", "filePath": "/project/main.typ", "offset": 5,
        }),
    );
    assert_eq!(target["result"]["target"]["kind"], "text");
    let invalid = request(
        &mut runtime,
        2,
        "#let x =",
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(invalid["result"]["workspaceValidation"]["valid"], false);
    let valid = request(
        &mut runtime,
        3,
        "Recovered",
        json!({ "kind": "compileToIncrementalSvgFrame", "full": false }),
    );
    assert_eq!(valid["result"]["incrementalSvgFrame"]["sourceRevision"], 3);
    assert_eq!(valid["result"]["incrementalSvgFrame"]["pageCount"], 1);
}

#[test]
fn experimental_typst_features_can_change_within_a_live_workspace_session() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source =
        "#let html_api = html\n#table(columns: 1, table.header(pdf.header-cell[Header]), [Value])";

    let default_off = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(default_off["result"]["workspaceValidation"]["valid"], false);

    let html_only = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&["html"]),
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(html_only["result"]["workspaceValidation"]["valid"], false);

    let a11y_only = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&["a11y-extras"]),
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(a11y_only["result"]["workspaceValidation"]["valid"], false);

    let both_on = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&["html", "a11y-extras"]),
        json!({ "kind": "compileToIncrementalSvgFrame", "full": true }),
    );
    assert!(both_on.get("error").is_none(), "{both_on}");
    assert_eq!(both_on["result"]["incrementalSvgFrame"]["frameKind"], "new");

    let both_on_delta = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&["html", "a11y-extras"]),
        json!({ "kind": "compileToIncrementalSvgFrame", "full": false }),
    );
    assert_eq!(
        both_on_delta["result"]["incrementalSvgFrame"]["frameKind"],
        "diff-v1"
    );

    let both_off = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&[]),
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(both_off["result"]["workspaceValidation"]["valid"], false);

    let enabled_again = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&["html", "a11y-extras"]),
        json!({ "kind": "compileToIncrementalSvgFrame", "full": false }),
    );
    assert!(enabled_again.get("error").is_none(), "{enabled_again}");
    assert_eq!(
        enabled_again["result"]["incrementalSvgFrame"]["frameKind"],
        "new"
    );
}

#[test]
fn memory_package_dependencies_are_discovered_by_the_compiler_and_scoped_to_the_environment() {
    let environment = environment();
    let mut runtime = CompilerRuntime::with_environment(environment.clone());
    let source = "#import \"@preview/tylina-test:1.0.0\": greeting\n#greeting";
    let missing = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(missing["result"]["workspaceValidation"]["valid"], false);
    let packages = environment.take_missing_packages();
    assert_eq!(packages.len(), 1);
    assert_eq!(packages[0].to_string(), "@preview/tylina-test:1.0.0");
    environment.install_package("@preview/tylina-test:1.0.0", vec![
        ("typst.toml".into(), b"[package]\nname = \"tylina-test\"\nversion = \"1.0.0\"\nentrypoint = \"lib.typ\"".to_vec()),
        ("lib.typ".into(), b"#let greeting = [Package loaded]".to_vec()),
    ]).unwrap();
    runtime.set_environment(environment.clone());
    let compiled = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compileToSvgPages" }),
    );
    assert!(compiled.get("error").is_none(), "{compiled}");
    assert_eq!(compiled["result"]["pages"].as_array().unwrap().len(), 1);
    assert!(environment.take_missing_packages().is_empty());
    let mut isolated = CompilerRuntime::with_environment(CompilerEnvironment::default());
    let isolated = request(
        &mut isolated,
        1,
        source,
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(isolated["result"]["workspaceValidation"]["valid"], false);
}

#[test]
fn memory_environment_rejects_host_access_and_partial_or_escaping_packages() {
    let environment = environment();
    let mut runtime = CompilerRuntime::with_environment(environment.clone());
    let result = runtime.serve(&json!({
        "id": 1,
        "workspace": {
            "rootPath": "/project", "mainFilePath": "/project/main.typ", "allowWorkspaceDisk": true,
            "files": [{ "path": "/project/main.typ", "contents": "Hello" }],
        },
        "query": { "kind": "validateWorkspace" },
    }).to_string());
    assert_eq!(result["result"]["workspaceValidation"]["valid"], false);
    for path in ["../escape.typ", "/absolute.typ", "nested/../../escape.typ"] {
        assert!(environment
            .install_package(
                "@preview/invalid:1.0.0",
                vec![("typst.toml".into(), vec![]), (path.into(), vec![]),]
            )
            .is_err());
    }
    assert!(environment
        .install_package("@preview/invalid:1.0.0", vec![])
        .is_err());
    assert!(environment.clone().add_font(vec![0; 10]).is_err());
}
