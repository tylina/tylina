use std::{
    io::{BufRead, BufReader, Write},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::Duration,
};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

const MAIN_FILE: &str = "/workspace/main.typ";
const SIDECAR_RESPONSE_TIMEOUT: Duration = Duration::from_secs(10);
const GREEN_SVG_BASE64: &str = "PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCI+PHJlY3Qgd2lkdGg9IjEwIiBoZWlnaHQ9IjEwIiBmaWxsPSIjMDBmZjAwIi8+PC9zdmc+";

fn assert_caret_height(response: &Value, expected: f64) {
    let height = response["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .and_then(|position| position["height"].as_f64())
        .expect("sidecar should return a numeric caret height");

    assert!(
        (height - expected).abs() < 0.01,
        "expected sidecar caret height {height}pt to match text size {expected}pt",
    );
}

fn serve_request(id: u64, source: &str, query: Value) -> Value {
    serve_workspace_request(id, vec![(MAIN_FILE, source)], query)
}

fn serve_request_with_revision(
    id: u64,
    source: &str,
    source_revision: usize,
    query: Value,
) -> Value {
    serve_workspace_request_with_revision(id, vec![(MAIN_FILE, source)], source_revision, query)
}

fn serve_workspace_request(id: u64, files: Vec<(&str, &str)>, query: Value) -> Value {
    serve_workspace_request_with_resources(id, files, Vec::new(), query)
}

fn serve_workspace_request_with_revision(
    id: u64,
    files: Vec<(&str, &str)>,
    source_revision: usize,
    query: Value,
) -> Value {
    json!({
        "id": id,
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "sourceRevision": source_revision,
            "files": files
                .into_iter()
                .map(|(path, contents)| json!({ "path": path, "contents": contents }))
                .collect::<Vec<_>>(),
            "resources": []
        },
        "query": query
    })
}

fn serve_workspace_request_with_resources(
    id: u64,
    files: Vec<(&str, &str)>,
    resources: Vec<(&str, &str)>,
    query: Value,
) -> Value {
    json!({
        "id": id,
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": files
                .into_iter()
                .map(|(path, contents)| json!({ "path": path, "contents": contents }))
                .collect::<Vec<_>>(),
            "resources": resources
                .into_iter()
                .map(|(path, contents)| json!({
                    "path": path,
                    "contentsBase64": encode_resource(contents)
                }))
                .collect::<Vec<_>>()
        },
        "query": query
    })
}

fn encode_resource(contents: &str) -> String {
    STANDARD.encode(contents.as_bytes())
}

fn run_sidecar_server(requests: Vec<Value>) -> Vec<Value> {
    let binary = option_env!("CARGO_BIN_EXE_tylina-tinymist")
        .expect("cargo should build the tylina-tinymist sidecar binary for integration tests");
    let mut child = Command::new(binary)
        .arg("--serve")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("sidecar server should start");
    let mut stdin = child
        .stdin
        .take()
        .expect("sidecar stdin should be available");
    let stdout = child
        .stdout
        .take()
        .expect("sidecar stdout should be available");
    let (line_sender, line_receiver) = mpsc::channel();
    thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        loop {
            let mut line = String::new();
            match reader.read_line(&mut line) {
                Ok(0) => break,
                Ok(_) => {
                    if line_sender.send(line).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });
    let mut responses = Vec::new();

    for request in requests {
        writeln!(stdin, "{request}").expect("request line should be written");
        stdin.flush().expect("request line should be flushed");

        let line = match line_receiver.recv_timeout(SIDECAR_RESPONSE_TIMEOUT) {
            Ok(line) => line,
            Err(err) => {
                let _ = child.kill();
                panic!("sidecar server did not respond in time: {err}");
            }
        };
        responses.push(serde_json::from_str(&line).expect("response line should be JSON"));
    }

    drop(stdin);
    let output = child
        .wait_with_output()
        .expect("sidecar server should exit");
    assert!(
        output.status.success(),
        "sidecar server failed\nstderr:\n{}",
        String::from_utf8_lossy(&output.stderr),
    );

    responses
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

#[path = "sidecar_cli/compile_resources.rs"]
mod compile_resources;
#[path = "sidecar_cli/document_setup.rs"]
mod document_setup;
#[path = "sidecar_cli/markdown.rs"]
mod markdown;
#[path = "sidecar_cli/math.rs"]
mod math;
#[path = "sidecar_cli/mermaid.rs"]
mod mermaid;
#[path = "sidecar_cli/package_fixtures.rs"]
mod package_fixtures;
#[path = "sidecar_cli/page_summary.rs"]
mod page_summary;
#[path = "sidecar_cli/rendered_mapping.rs"]
mod rendered_mapping;
#[path = "sidecar_cli/serve.rs"]
mod serve;
#[path = "sidecar_cli/table.rs"]
mod table;
