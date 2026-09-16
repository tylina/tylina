use flate2::{Compression, write::GzEncoder};
use serde_json::json;
use std::io::Write;
use tylina_tinymist::{
    CompilerEnvironment, CompilerRuntime, PackageArchiveInspectionSelection,
    prepare_package_inspection,
};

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

#[test]
fn inspection_validates_exact_manifest_and_keeps_portable_files() {
    let bytes = archive(&[
        (
            "typst.toml",
            b"[package]\nname = 'archive-test'\nversion = '1.0.0'\nentrypoint = 'src/lib.typ'",
        ),
        ("README.md", b"# Exact package"),
        ("src/lib.typ", b"#let answer = 42"),
    ]);
    let selection = || PackageArchiveInspectionSelection {
        selected_paths: vec!["README.md".into()],
        include_entrypoint: true,
        include_files: true,
    };
    let package =
        prepare_package_inspection("@preview/archive-test:1.0.0", bytes.clone(), selection())
            .unwrap();
    assert_eq!(package.entrypoint, "src/lib.typ");
    assert_eq!(
        package.files.unwrap().paths,
        ["README.md", "src/lib.typ", "typst.toml"]
    );
    assert_eq!(
        package
            .texts
            .iter()
            .map(|file| file.path.as_str())
            .collect::<Vec<_>>(),
        ["README.md", "src/lib.typ"]
    );
    assert!(
        prepare_package_inspection("@preview/wrong:1.0.0", bytes.clone(), selection(),).is_err()
    );
    assert!(
        prepare_package_inspection("@preview/archive-test:2.0.0", bytes, selection(),).is_err()
    );
}

#[test]
fn inspection_rejects_missing_or_escaping_entrypoints() {
    for entrypoint in ["missing.typ", "../lib.typ", "/lib.typ"] {
        let manifest = format!(
            "[package]\nname = 'archive-test'\nversion = '1.0.0'\nentrypoint = '{entrypoint}'"
        );
        let bytes = archive(&[("typst.toml", manifest.as_bytes()), ("lib.typ", b"body")]);
        assert!(
            prepare_package_inspection(
                "@preview/archive-test:1.0.0",
                bytes,
                PackageArchiveInspectionSelection::default(),
            )
            .is_err()
        );
    }
}

#[test]
fn inspection_only_copies_bounded_selected_text() {
    let large = vec![b'x'; 64 * 1024 + 17];
    let ignored = vec![b'y'; 32 * 1024];
    let bytes = archive(&[
        (
            "typst.toml",
            b"[package]\nname = 'archive-test'\nversion = '1.0.0'\nentrypoint = 'lib.typ'",
        ),
        ("lib.typ", b"body"),
        ("README.md", large.as_slice()),
        ("ignored.bin", ignored.as_slice()),
    ]);
    let package = prepare_package_inspection(
        "@preview/archive-test:1.0.0",
        bytes,
        PackageArchiveInspectionSelection {
            selected_paths: vec!["README.md".into(), "README.md".into()],
            include_entrypoint: false,
            include_files: false,
        },
    )
    .unwrap();
    assert!(package.files.is_none());
    assert_eq!(package.texts.len(), 1);
    assert_eq!(package.texts[0].path, "README.md");
    assert_eq!(package.texts[0].bytes, large.len());
    assert_eq!(package.texts[0].prefix.len(), 64 * 1024);
}
