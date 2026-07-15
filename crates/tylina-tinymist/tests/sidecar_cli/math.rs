use serde_json::json;

use super::{MAIN_FILE, run_sidecar, serve_request};

#[test]
fn math_insertion_scopes_a_missing_inline_mitex_binding_and_compiles() {
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareMathInsertion",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "latex": "E = mc^2",
            "placement": "inline",
            "mathConversionMode": "mitex"
        }),
    ));
    let replacement = response["sourceEditPlan"]["replacement"]
        .as_str()
        .expect("math insertion should return source");
    assert!(replacement.contains("import \"@preview/mitex:0.2.7\": mi"));
    assert!(replacement.contains("mi(`E = mc^2`)"));

    assert_source_compiles(replacement);
}

#[test]
fn math_insertion_scopes_a_missing_display_mitex_binding_and_compiles() {
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareMathInsertion",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "latex": "\\frac{a}{b}",
            "placement": "display",
            "mathConversionMode": "mitex"
        }),
    ));
    let replacement = response["sourceEditPlan"]["replacement"]
        .as_str()
        .expect("display math insertion should return source");
    assert!(replacement.contains("import \"@preview/mitex:0.2.7\": mitex"));
    assert!(replacement.contains("mitex(`\\frac{a}{b}`)"));
    assert_source_compiles(replacement);
}

fn assert_source_compiles(source: &str) {
    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{ "path": MAIN_FILE, "contents": source }]
        },
        "query": { "kind": "compileToSvgPages" }
    }));
    assert_eq!(compiled["pages"].as_array().map(Vec::len), Some(1));
}

#[test]
fn math_insertion_reuses_an_available_mitex_binding() {
    let source = "#import \"@preview/mitex:0.2.7\": mi\n\nText ";
    let response = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "prepareMathInsertion",
            "filePath": MAIN_FILE,
            "startOffset": source.len(),
            "endOffset": source.len(),
            "latex": "x^2",
            "placement": "inline",
            "mathConversionMode": "mitex"
        }),
    ));
    let replacement = response["sourceEditPlan"]["replacement"]
        .as_str()
        .expect("math insertion should return source");
    assert_eq!(replacement, "#mi(`x^2`)");
}

#[test]
fn math_insertion_uses_tylax_for_native_display_math() {
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareMathInsertion",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "latex": "\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}",
            "placement": "display",
            "mathConversionMode": "native-typst"
        }),
    ));
    let replacement = response["sourceEditPlan"]["replacement"]
        .as_str()
        .expect("math insertion should return source");
    assert!(replacement.starts_with("$ "));
    assert!(replacement.ends_with(" $"));
    assert!(replacement.contains("sqrt"));
    assert!(!replacement.contains("mitex"));
    assert_source_compiles(replacement);
}
