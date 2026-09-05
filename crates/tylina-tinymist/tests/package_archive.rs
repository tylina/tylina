use flate2::{Compression, write::GzEncoder};
use serde_json::json;
use std::io::Write;
use tylina_tinymist::{CompilerEnvironment, CompilerRuntime};

fn archive(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut tar = tar::Builder::new(Vec::new());
    for (name, bytes) in files {
        let mut header = tar::Header::new_gnu();
        header.set_size(bytes.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        tar.append_data(&mut header, name, *bytes).unwrap();
    }
    let mut gzip = GzEncoder::new(Vec::new(), Compression::default());
    gzip.write_all(&tar.into_inner().unwrap()).unwrap();
    gzip.finish().unwrap()
}

#[test]
fn registry_archive_compiles_from_memory_and_rejects_truncation() {
    let environment = CompilerEnvironment::default();
    let bytes = archive(&[
        (
            "typst.toml",
            b"[package]\nname = 'archive-test'\nversion = '1.0.0'\nentrypoint = 'lib.typ'",
        ),
        ("lib.typ", b"#let add(a, b) = a + b"),
    ]);
    assert!(
        environment
            .install_package_archive(
                "@preview/archive-test:1.0.0",
                bytes[..bytes.len() - 5].to_vec()
            )
            .is_err()
    );
    environment
        .install_package_archive("@preview/archive-test:1.0.0", bytes)
        .unwrap();
    let mut runtime = CompilerRuntime::with_environment(environment);
    let result = runtime.request(&json!({
        "workspace": { "rootPath": "/untitled", "mainFilePath": "/untitled/main.typ",
            "files": [{ "path": "/untitled/main.typ", "contents": "#import \"@preview/archive-test:1.0.0\": add\n#assert.eq(add(2, 3), 5)" }] },
        "query": { "kind": "validateWorkspace" }
    }).to_string()).unwrap();
    assert_eq!(result["workspaceValidation"]["valid"], true);
}

#[test]
fn rejects_archives_without_a_complete_manifest() {
    let environment = CompilerEnvironment::default();
    assert!(
        environment
            .install_package_archive("@preview/missing:1.0.0", archive(&[("lib.typ", b"body")]))
            .is_err()
    );
    assert!(
        environment
            .install_package_archive("@preview/missing:1.0.0", b"not gzip".to_vec())
            .is_err()
    );
}
