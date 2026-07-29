use serde_json::json;

use super::*;

#[test]
fn sidecar_returns_page_metadata_without_svg_payloads() {
    let response = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{
                "path": MAIN_FILE,
                "contents":
                    "#set page(width: 144pt, height: 72pt, margin: 8pt)\n\
                     First page.\n#pagebreak()\nSecond page.\n"
            }],
            "resources": []
        },
        "query": { "kind": "renderPageSummary" }
    }));

    assert_eq!(
        response["pageSummary"],
        json!({
            "pages": [
                {
                    "pageIndex": 0,
                    "pageSize": { "width": 144.0, "height": 72.0 }
                },
                {
                    "pageIndex": 1,
                    "pageSize": { "width": 144.0, "height": 72.0 }
                }
            ]
        })
    );
    assert!(
        !response.to_string().contains("<svg"),
        "page summary must not serialize rendered SVG payloads"
    );
}
