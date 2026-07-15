use serde_json::json;

use super::{MAIN_FILE, run_sidecar, serve_workspace_request};

#[test]
fn document_setup_inserts_at_the_compiled_prefix_boundary_and_compiles() {
    let source = "// Project setup\n#import \"lib.typ\": helper\n\n= Existing heading\n#helper";
    let response = run_sidecar(serve_workspace_request(
        1,
        vec![
            (MAIN_FILE, source),
            ("/workspace/lib.typ", "#let helper = [Ready]"),
        ],
        json!({
            "kind": "prepareDocumentSetup",
            "filePath": MAIN_FILE,
            "model": {
                "includePage": true,
                "includeText": true,
                "includeParagraph": true,
                "paper": "presentation16x9",
                "landscape": true,
                "marginHorizontalMm": 12,
                "marginVerticalMm": 10,
                "columns": 2,
                "pageNumbering": true,
                "fontFamily": "Libertinus Serif",
                "fontSizePt": 20,
                "justify": true,
                "leadingEm": 0.7,
                "paragraphSpacingEm": 1.1,
                "firstLineIndentEm": 0
            }
        }),
    ));
    let plan = &response["sourceEditPlan"];
    let start = plan["replaceStartOffset"]
        .as_u64()
        .expect("setup should have an insertion offset") as usize;
    assert_eq!(plan["replaceEndOffset"].as_u64(), Some(start as u64));
    assert!(start > source.find("#import").unwrap());
    assert!(start <= source.find("= Existing heading").unwrap());

    let replacement = plan["replacement"]
        .as_str()
        .expect("setup should return source");
    assert!(replacement.contains("#set page("));
    assert!(replacement.contains("paper: \"presentation-16-9\""));
    assert!(replacement.contains("#set text("));
    assert!(replacement.contains("#set par("));

    let edited = format!("{}{}{}", &source[..start], replacement, &source[start..]);
    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": edited },
                { "path": "/workspace/lib.typ", "contents": "#let helper = [Ready]" }
            ]
        },
        "query": { "kind": "compileToSvgPages" }
    }));
    assert_eq!(compiled["pages"].as_array().map(Vec::len), Some(1));
}
