use std::{
    io::Write,
    process::{Command, Stdio},
};

use serde_json::{Value, json};

const MAIN_FILE: &str = "/workspace/main.typ";

#[test]
fn sidecar_maps_source_offset_and_rendered_hit_without_visible_text() {
    let source = "#set page(margin: 20pt)\nAlpha repeat repeat omega.\n";
    let first_repeat_offset = source.find("repeat").expect("fixture has first repeat");
    let second_repeat_offset = source.rfind("repeat").expect("fixture has second repeat");

    let positions = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "sourceOffsetToRenderedPositions",
            "filePath": MAIN_FILE,
            "offset": first_repeat_offset + 2
        }
    }));

    let first_position = positions["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .expect("sidecar should return at least one rendered position");
    assert_eq!(first_position["pageIndex"], 0);
    assert!(first_position["x"].is_number());
    assert!(first_position["y"].is_number());

    let resolved = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "resolveSourceRangeForHit",
            "hit": {
                "pageIndex": first_position["pageIndex"],
                "pagePoint": {
                    "x": first_position["x"],
                    "y": first_position["y"]
                },
                "renderGeneration": 1,
                "sourceRevision": 1,
                "pageSize": { "width": 0, "height": 0 },
                "pageOffset": { "x": 0, "y": 0 }
            }
        }
    }));

    let range = &resolved["range"];
    assert_eq!(range["filePath"], MAIN_FILE);
    assert_eq!(range["start"]["path"], MAIN_FILE);
    assert_eq!(range["end"]["path"], MAIN_FILE);
    assert_eq!(range["start"]["line"], 1);
    assert_eq!(range["end"]["line"], 1);

    let start_offset = range["start"]["offset"]
        .as_u64()
        .expect("start offset should be numeric") as usize;
    let end_offset = range["end"]["offset"]
        .as_u64()
        .expect("end offset should be numeric") as usize;

    assert!(
        start_offset >= first_repeat_offset,
        "sidecar resolved start should stay on the first repeated word: {resolved:?}",
    );
    assert!(
        end_offset < second_repeat_offset,
        "sidecar resolved end must not drift to the second repeated word: {resolved:?}",
    );
}

#[test]
fn sidecar_renders_real_svg_pages_with_page_metadata() {
    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": "#set page(margin: 20pt)\n= Tylina\n\nHello real Typst render.\n" }
            ]
        },
        "query": {
            "kind": "compileToSvgPages"
        }
    }));

    let first_page = rendered["pages"]
        .as_array()
        .and_then(|pages| pages.first())
        .expect("sidecar should return at least one rendered SVG page");

    assert_eq!(first_page["pageIndex"], 0);
    assert!(
        first_page["pageSize"]["width"]
            .as_f64()
            .expect("page width should be numeric")
            > 0.0
    );
    assert!(
        first_page["pageSize"]["height"]
            .as_f64()
            .expect("page height should be numeric")
            > 0.0
    );
    assert!(
        first_page["svg"]
            .as_str()
            .expect("page SVG should be a string")
            .contains("<svg"),
        "sidecar should return real SVG markup: {rendered:?}"
    );
}

fn run_sidecar(request: Value) -> Value {
    let binary = option_env!("CARGO_BIN_EXE_tylina-tinymist")
        .expect("cargo should build the tylina-tinymist sidecar binary for integration tests");
    let mut child = Command::new(binary)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("sidecar should start");

    child
        .stdin
        .as_mut()
        .expect("sidecar stdin should be available")
        .write_all(request.to_string().as_bytes())
        .expect("request should be written");

    let output = child.wait_with_output().expect("sidecar should exit");
    assert!(
        output.status.success(),
        "sidecar failed\nstdout:\n{}\nstderr:\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr),
    );

    serde_json::from_slice(&output.stdout).expect("sidecar stdout should be JSON")
}
