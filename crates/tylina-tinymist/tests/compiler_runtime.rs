use serde_json::{Value, json};
use tylina_tinymist::{CompilerEnvironment, CompilerRuntime};

fn environment() -> CompilerEnvironment {
    let mut environment = CompilerEnvironment::default();
    for font in typst_assets::fonts() {
        environment.add_font(font.to_vec()).unwrap();
    }
    environment
}

fn request(runtime: &mut CompilerRuntime, revision: usize, source: &str, query: Value) -> Value {
    runtime.serve(&json!({
        "id": revision,
        "workspace": {
            "rootPath": "/project", "mainFilePath": "/project/main.typ", "sourceRevision": revision,
            "files": [{ "path": "/project/main.typ", "contents": source }],
        },
        "query": query,
    }).to_string())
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
        assert!(
            environment
                .install_package(
                    "@preview/invalid:1.0.0",
                    vec![("typst.toml".into(), vec![]), (path.into(), vec![]),]
                )
                .is_err()
        );
    }
    assert!(
        environment
            .install_package("@preview/invalid:1.0.0", vec![])
            .is_err()
    );
    assert!(environment.clone().add_font(vec![0; 10]).is_err());
}
