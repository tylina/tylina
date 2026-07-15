use serde_json::json;

use super::{MAIN_FILE, run_sidecar, serve_request};

#[test]
fn mermaid_editor_inserts_source_that_compiles_with_real_merman() {
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareMermaidEdit",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "model": { "source": "flowchart TD\n  A --> B" }
        }),
    ));
    let replacement = response["sourceEditPlan"]["replacement"]
        .as_str()
        .expect("Mermaid edit should return source");
    assert!(replacement.contains("@preview/merman:0.1.0"));
    assert!(replacement.contains("```mermaid"));

    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{ "path": MAIN_FILE, "contents": replacement }]
        },
        "query": { "kind": "compileToSvgPages" }
    }));
    assert_eq!(compiled["pages"].as_array().map(Vec::len), Some(1));
}

#[test]
fn mermaid_editor_reopens_and_replaces_the_raw_node_only() {
    let source = "#show raw.where(lang: \"mermaid\"): it => rect[Diagram]\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\nAfter";
    let raw_start = source.find("```mermaid").unwrap();
    let raw_end = source.find("\n\nAfter").unwrap();
    let inspection = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "inspectMermaid",
            "filePath": MAIN_FILE,
            "startOffset": raw_start + 5,
            "endOffset": raw_start + 5
        }),
    ));
    assert_eq!(inspection["mermaidEditorInspection"]["existing"], true);
    assert_eq!(
        inspection["mermaidEditorInspection"]["model"]["source"],
        "flowchart TD\n  A --> B"
    );
    assert_eq!(
        inspection["mermaidEditorInspection"]["range"]["start"]["offset"],
        raw_start
    );

    let edit = run_sidecar(serve_request(
        2,
        source,
        json!({
            "kind": "prepareMermaidEdit",
            "filePath": MAIN_FILE,
            "startOffset": raw_start + 5,
            "endOffset": raw_start + 5,
            "model": { "source": "sequenceDiagram\n  A->>B: Hello" }
        }),
    ));
    assert_eq!(edit["sourceEditPlan"]["replaceStartOffset"], raw_start);
    assert_eq!(edit["sourceEditPlan"]["replaceEndOffset"], raw_end);
    assert_eq!(
        edit["sourceEditPlan"]["replacement"],
        "```mermaid\nsequenceDiagram\n  A->>B: Hello\n```"
    );
}
