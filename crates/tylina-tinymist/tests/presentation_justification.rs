use serde_json::{json, Value};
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
