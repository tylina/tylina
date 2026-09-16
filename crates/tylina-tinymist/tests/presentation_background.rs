use serde_json::{Value, json};
use tylina_tinymist::{CompilerEnvironment, CompilerRuntime};

fn environment() -> CompilerEnvironment {
    let mut environment = CompilerEnvironment::default();
    for font in typst_assets::fonts() {
        environment.add_font(font.to_vec()).unwrap();
    }
    environment
}

fn presentation_model(runtime: &mut CompilerRuntime, revision: usize, source: &str) -> Value {
    runtime.serve(
        &json!({
            "id": revision,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": revision,
                "files": [{ "path": "/project/main.typ", "contents": source }],
            },
            "query": { "kind": "compilePresentationModel" },
        })
        .to_string(),
    )["result"]["presentationExportModel"]
        .clone()
}

fn fallback_svg(page: &Value) -> String {
    page["fallbackLayers"]
        .as_array()
        .expect("presentation page should contain fallback layers")
        .iter()
        .filter_map(|layer| layer["svg"].as_str())
        .collect()
}

#[test]
fn separates_compiler_page_paint_from_selectable_content_layers() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let solid = presentation_model(
        &mut runtime,
        1,
        r##"
#set page(width: 240pt, height: 135pt, margin: 12pt, fill: rgb("#123456"))
$ integral_0^infinity e^(-x^2) dif x $
"##,
    );
    let solid_page = &solid["pages"][0];

    assert_eq!(
        solid_page["background"],
        json!({ "kind": "solid", "color": "#123456" }),
        "{solid}"
    );
    assert!(
        !fallback_svg(solid_page).contains("#123456"),
        "page paint must not remain a selectable fallback shape: {solid}"
    );

    let gradient = presentation_model(
        &mut runtime,
        2,
        r#"
#set page(
  width: 240pt,
  height: 135pt,
  margin: 12pt,
  fill: gradient.linear(red, blue),
)
Gradient background
"#,
    );
    let gradient_page = &gradient["pages"][0];

    assert_eq!(gradient_page["background"]["kind"], "svg", "{gradient}");
    assert!(
        gradient_page["background"]["svg"]
            .as_str()
            .is_some_and(|svg| svg.contains("linearGradient")),
        "{gradient}"
    );
    assert!(
        fallback_svg(gradient_page).is_empty(),
        "the compiler page fill should not be duplicated in content layers: {gradient}"
    );
}
