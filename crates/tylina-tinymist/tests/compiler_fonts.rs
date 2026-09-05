use serde_json::json;
use tylina_tinymist::{CompilerEnvironment, CompilerRuntime, FontAssetMetadata, inspect_font};

#[test]
fn discovers_fonts_from_compiled_content_and_retries_after_loading_bytes() {
    let assets: Vec<_> = typst_assets::fonts().map(|bytes| bytes.to_vec()).collect();
    let catalog: Vec<_> = assets
        .iter()
        .enumerate()
        .map(|(index, bytes)| FontAssetMetadata {
            id: index.to_string(),
            faces: inspect_font(bytes.clone()).unwrap(),
        })
        .collect();
    let mut environment = CompilerEnvironment::default();
    environment.register_font_catalog(catalog).unwrap();
    let mut runtime = CompilerRuntime::with_environment(environment.clone());
    let request = json!({
        "workspace": {
            "rootPath": "/drafts/fonts", "mainFilePath": "/drafts/fonts/main.typ", "sourceRevision": 1,
            "files": [{ "path": "/drafts/fonts/main.typ", "contents": "#let body = [Hello *world*. $x^2$]\n#body" }]
        },
        "query": { "kind": "compileToSvgPages" }
    }).to_string();
    let mut loaded = std::collections::BTreeSet::new();
    let mut complete = false;
    for _ in 0..8 {
        let response = runtime.request(&request);
        let missing = environment.take_missing_fonts();
        if missing.is_empty() {
            assert_eq!(response.unwrap()["pages"].as_array().unwrap().len(), 1);
            complete = true;
            break;
        }
        for id in missing {
            assert!(
                loaded.insert(id.clone()),
                "downloaded font was requested twice"
            );
            environment
                .install_font(&id, assets[id.parse::<usize>().unwrap()].clone())
                .unwrap();
        }
        runtime.set_environment(environment.clone());
    }
    assert!(complete);
    assert!(!loaded.is_empty());
    assert!(
        loaded.len() < assets.len(),
        "unused font faces must stay unloaded"
    );
}

#[test]
fn rejects_font_bytes_that_do_not_match_declared_metadata() {
    let mut fonts = typst_assets::fonts();
    let first = fonts.next().unwrap().to_vec();
    let second = fonts.next().unwrap().to_vec();
    let mut environment = CompilerEnvironment::default();
    environment
        .register_font_catalog(vec![FontAssetMetadata {
            id: "font".into(),
            faces: inspect_font(first.clone()).unwrap(),
        }])
        .unwrap();
    assert!(environment.install_font("font", second).is_err());
    assert!(environment.install_font("unknown", first.clone()).is_err());
    environment.install_font("font", first).unwrap();
}
