use flate2::{Compression, write::GzEncoder};
use std::io::Write;
use tylina_tinymist::{CompilerEnvironment, CompilerRuntime, prepare_template_archive};

fn archive(path: &str, entrypoint: &str) -> Vec<u8> {
    archive_with_docs(path, entrypoint, &[])
}

fn archive_with_docs(path: &str, entrypoint: &str, docs: &[(&str, &[u8])]) -> Vec<u8> {
    let manifest = format!(
        "[package]\nname = 'archive-test'\nversion = '1.0.0'\nentrypoint = 'lib.typ'\n[template]\npath = '{path}'\nentrypoint = '{entrypoint}'"
    );
    let mut archive = tar::Builder::new(Vec::new());
    for (path, bytes) in [
        ("typst.toml", manifest.as_bytes()),
        ("lib.typ", b"#let library = 1"),
        ("starter/main.typ", b"#read(\"data/words.txt\")"),
        ("starter/data/words.txt", b"Complete template."),
        ("starter/image.png", &[0, 255, 10, 128]),
    ]
    .into_iter()
    .chain(docs.iter().copied())
    {
        let mut header = tar::Header::new_gnu();
        header.set_size(bytes.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        archive.append_data(&mut header, path, bytes).unwrap();
    }
    let mut gzip = GzEncoder::new(Vec::new(), Compression::default());
    gzip.write_all(&archive.into_inner().unwrap()).unwrap();
    gzip.finish().unwrap()
}

#[test]
fn versioned_manifest_selects_complete_template_and_compiles_real_resource_imports() {
    let template = prepare_template_archive(
        "@preview/archive-test:1.0.0",
        archive("starter", "main.typ"),
    )
    .unwrap();
    assert_eq!(template.entrypoint, "main.typ");
    assert_eq!(template.files.len(), 3);
    assert_eq!(template.manifest.path, "typst.toml");
    assert!(
        String::from_utf8(template.manifest.bytes)
            .unwrap()
            .contains("path = 'starter'")
    );
    assert!(template.documentation.is_none());
    assert_eq!(
        template
            .files
            .iter()
            .find(|file| file.path == "image.png")
            .unwrap()
            .bytes,
        [0, 255, 10, 128]
    );
    let mut environment = CompilerEnvironment::default();
    for font in typst_assets::fonts() {
        environment.add_font(font.to_vec()).unwrap();
    }
    let mut runtime = CompilerRuntime::with_environment(environment);
    let files: Vec<_> = template.files.iter().filter(|file| file.path != "image.png").map(|file| serde_json::json!({
        "path": format!("/project/{}", file.path), "contents": String::from_utf8(file.bytes.clone()).unwrap()
    })).collect();
    let output = runtime.serve(&serde_json::json!({
        "id": 1, "workspace": { "rootPath": "/project", "mainFilePath": "/project/main.typ", "files": files },
        "query": { "kind": "compileToSvgPages" }
    }).to_string());
    assert_eq!(
        output["result"]["pages"].as_array().unwrap().len(),
        1,
        "{output}"
    );
}

#[test]
fn inspection_reads_versioned_docs_without_copying_the_package_root() {
    let prepare = |docs: &[(&str, &[u8])]| {
        prepare_template_archive(
            "@preview/archive-test:1.0.0",
            archive_with_docs("starter", "main.typ", docs),
        )
        .unwrap()
    };
    let template = prepare(&[("README.md", b"# Package documentation")]);
    assert_eq!(template.files.len(), 3);
    let documentation = template.documentation.unwrap();
    assert_eq!(documentation.path, "README.md");
    assert_eq!(documentation.bytes, b"# Package documentation");
    assert_eq!(template.manifest.path, "typst.toml");
    let template = prepare(&[
        ("README.md", b"# Package documentation"),
        ("starter/theme.md", b"# Template instructions"),
    ]);
    assert_eq!(template.documentation.unwrap().path, "starter/theme.md");
    assert_eq!(template.files.len(), 4);
    assert!(
        !template
            .files
            .iter()
            .any(|file| file.path == "README.md" || file.path == "typst.toml")
    );
}

#[test]
fn rejects_wrong_packages_missing_entrypoints_and_escaping_manifest_paths() {
    assert!(
        prepare_template_archive("@preview/wrong:1.0.0", archive("starter", "main.typ")).is_err()
    );
    assert!(
        prepare_template_archive(
            "@preview/archive-test:2.0.0",
            archive("starter", "main.typ")
        )
        .is_err()
    );
    for (path, entry) in [
        ("../starter", "main.typ"),
        ("/starter", "main.typ"),
        ("starter", "../lib.typ"),
        ("starter", "missing.typ"),
    ] {
        assert!(
            prepare_template_archive("@preview/archive-test:1.0.0", archive(path, entry)).is_err()
        );
    }
    let root = prepare_template_archive(
        "@preview/archive-test:1.0.0",
        archive(".", "starter/main.typ"),
    )
    .unwrap();
    assert_eq!(root.entrypoint, "starter/main.typ");
    assert_eq!(root.files.len(), 5);
}
