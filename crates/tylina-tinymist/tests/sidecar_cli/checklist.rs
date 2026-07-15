use serde_json::json;

use super::{MAIN_FILE, run_sidecar, serve_request};

#[test]
fn checklist_editor_inserts_source_that_compiles_with_real_cheq() {
    let response = run_sidecar(serve_request(
        1,
        "Before\n",
        json!({
            "kind": "prepareChecklistInsertion",
            "filePath": MAIN_FILE,
            "startOffset": 7,
            "endOffset": 7,
            "model": {
                "items": [
                    { "status": "unchecked", "text": "Plan" },
                    { "status": "inProgress", "text": "Build" },
                    { "status": "checked", "text": "Verify" },
                    { "status": "canceled", "text": "Discard" }
                ],
                "light": true
            }
        }),
    ));
    let replacement = response["sourceEditPlan"]["replacement"]
        .as_str()
        .expect("checklist insertion should return source");
    assert!(replacement.contains("@preview/cheq:0.3.0"));
    assert!(replacement.contains("checklist.with(light: true)"));
    assert!(replacement.contains("- [/] #text(\"Build\")"));

    let source = format!("Before\n{replacement}");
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
