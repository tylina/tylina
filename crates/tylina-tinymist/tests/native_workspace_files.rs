use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use tylina_tinymist::CompilerRuntime;

fn workspace(root: &std::path::Path, source: &str) -> Value {
    json!({
        "rootPath": root, "mainFilePath": root.join("main.typ"),
        "resolveWorkspaceFiles": true, "allowWorkspaceDisk": false,
        "sourceRevision": 1,
        "files": [{ "path": root.join("main.typ"), "contents": source }],
        "resources": [],
    })
}

fn query(runtime: &mut CompilerRuntime, workspace: &Value) -> Value {
    runtime.serve(
        &json!({
            "id": 7, "workspace": workspace, "query": { "kind": "validateWorkspace" },
        })
        .to_string(),
    )
}

#[test]
fn native_runtime_discovers_computed_dependencies_and_retries_without_host_disk_access() {
    let root = std::env::temp_dir().join(format!("tylina-fs-protocol-{}", std::process::id()));
    std::fs::create_dir_all(root.join("parts")).unwrap();
    std::fs::write(
        root.join("parts/body.typ"),
        "This disk file must not be read",
    )
    .unwrap();
    let mut runtime = CompilerRuntime::default();
    let mut input = workspace(&root, "#include (\"parts/\" + \"body.typ\")");
    let first = query(&mut runtime, &input);
    assert_eq!(
        first["result"]["workspaceFilesRequired"],
        json!([root.join("parts/body.typ")])
    );
    assert_eq!(
        first["result"]["response"]["result"]["workspaceValidation"]["valid"],
        false
    );
    // Repeating a missing dependency must not lose its notification to an errored cache.
    assert_eq!(
        query(&mut runtime, &input)["result"]["workspaceFilesRequired"],
        first["result"]["workspaceFilesRequired"]
    );
    input["resources"] = json!([{
        "path": root.join("parts/body.typ"),
        "contentsBase64": STANDARD.encode(b"#read(\"../notes.txt\")"),
    }]);
    assert_eq!(
        query(&mut runtime, &input)["result"]["workspaceFilesRequired"],
        json!([root.join("notes.txt")])
    );
    input["resources"].as_array_mut().unwrap().push(json!({
        "path": root.join("notes.txt"), "contentsBase64": STANDARD.encode("\u{feff}Hello 世界\r\n"),
    }));
    let complete = query(&mut runtime, &input);
    assert_eq!(
        complete["result"]["workspaceValidation"]["valid"], true,
        "{complete}"
    );
    assert!(complete["result"].get("workspaceFilesRequired").is_none());
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn missing_file_reporting_is_opt_in_and_does_not_leak_between_workspaces() {
    let root = std::env::temp_dir().join("tylina-fs-protocol-isolation");
    let mut runtime = CompilerRuntime::default();
    let mut input = workspace(&root, "#read(\"missing.txt\")");
    assert!(query(&mut runtime, &input)["result"]["workspaceFilesRequired"].is_array());
    input["resolveWorkspaceFiles"] = json!(false);
    let regular = query(&mut runtime, &input);
    assert_eq!(regular["result"]["workspaceValidation"]["valid"], false);
    assert!(regular["result"].get("workspaceFilesRequired").is_none());
    let clean = workspace(&root.join("other"), "No dependencies");
    assert_eq!(
        query(&mut runtime, &clean)["result"]["workspaceValidation"]["valid"],
        true
    );
    input["resolveWorkspaceFiles"] = json!(true);
    assert_eq!(
        query(&mut runtime, &input)["result"]["workspaceFilesRequired"],
        json!([root.join("missing.txt")])
    );
}

#[test]
fn one_shot_export_queries_report_dependencies_and_preserve_real_compilation_errors() {
    let root = std::env::temp_dir().join("tylina-fs-protocol-export");
    let mut runtime = CompilerRuntime::default();
    let mut input = workspace(&root, "#image(\"figure.svg\")");
    let run = |runtime: &mut CompilerRuntime, input: &Value| {
        runtime.request(
            &json!({
                "workspace": input, "query": { "kind": "compileToSvgPages" },
            })
            .to_string(),
        )
    };
    let missing = run(&mut runtime, &input).unwrap();
    assert_eq!(
        missing["workspaceFilesRequired"],
        json!([root.join("figure.svg")])
    );
    assert!(missing["response"]["error"].is_string(), "{missing}");
    input["resources"] = json!([{
        "path": root.join("figure.svg"),
        "contentsBase64": STANDARD.encode(br#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>"#),
    }]);
    assert_eq!(
        run(&mut runtime, &input).unwrap()["pages"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    input["files"][0]["contents"] = json!("#let x =");
    assert!(run(&mut runtime, &input).is_err());
    input["allowWorkspaceDisk"] = json!(true);
    assert!(run(&mut runtime, &input).is_err());
}
