use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Value, json};
use tylina_tinymist::{CompilerEnvironment, CompilerRuntime};

fn environment() -> CompilerEnvironment {
    let mut environment = CompilerEnvironment::default();
    for font in typst_assets::fonts() {
        environment.add_font(font.to_vec()).unwrap();
    }
    environment
}

#[test]
fn keeps_an_equation_with_non_text_content_in_one_vector_group() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let response = runtime.serve(
        &json!({
            "id": 1,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": 1,
                "files": [{
                    "path": "/project/main.typ",
                    "contents": concat!(
                        "#set page(width: 240pt, height: 135pt, margin: 12pt)\n",
                        "Before $a #circle(radius: 2pt) b$ after.\n"
                    )
                }]
            },
            "query": { "kind": "compilePresentationModel" }
        })
        .to_string(),
    );
    let page = &response["result"]["presentationExportModel"]["pages"][0];
    let layers = ordered_text_box_layers(page);
    assert!(layers.iter().any(|layer| layer == "fallback"), "{response}");
    assert!(
        layers.iter().all(|layer| !layer.starts_with("equation-")),
        "one equation must not mix editable text with vector paint: {response}"
    );
    assert_eq!(
        page["vectorGroups"].as_array().map(Vec::len),
        Some(1),
        "the compiler-owned equation must be one selectable vector object: {response}"
    );
}

#[test]
fn keeps_a_complex_recurrence_entirely_out_of_editable_text() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let response = runtime.serve(
        &json!({
            "id": 1,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": 1,
                "files": [{
                    "path": "/project/main.typ",
                    "contents": concat!(
                        "#set page(width: 240pt, height: 135pt, margin: 12pt)\n",
                        "$ T(n) = T(n / 2) + O(1) => T(n) = O(op(\"log\") n) $\n"
                    )
                }]
            },
            "query": { "kind": "compilePresentationModel" }
        })
        .to_string(),
    );
    let model = &response["result"]["presentationExportModel"];
    let page = &model["pages"][0];

    assert_eq!(model["editableTextCount"], json!(0), "{response}");
    assert_eq!(
        page["vectorGroups"].as_array().map(Vec::len),
        Some(1),
        "a complex formula must be one vector object: {response}"
    );
}

#[test]
fn gives_reused_complex_equations_distinct_vector_groups() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let response = runtime.serve(
        &json!({
            "id": 1,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": 1,
                "files": [{
                    "path": "/project/main.typ",
                    "contents": concat!(
                        "#set page(width: 240pt, height: 135pt, margin: 12pt)\n",
                        "#let formula = $ sqrt(2) $\n",
                        "#align(center, formula)\n",
                        "#v(18pt)\n",
                        "#align(center, formula)\n"
                    )
                }]
            },
            "query": { "kind": "compilePresentationModel" }
        })
        .to_string(),
    );
    let model = &response["result"]["presentationExportModel"];
    let Some(groups) = model["pages"][0]["vectorGroups"].as_array() else {
        panic!("missing vector groups: {response}");
    };

    assert_eq!(model["editableTextCount"], json!(0), "{response}");
    assert_eq!(
        groups.len(),
        2,
        "each rendered equation instance needs its own selectable object: {response}"
    );
    assert_ne!(groups[0]["y"], groups[1]["y"], "{response}");
}

#[test]
fn gives_reused_inline_equations_distinct_text_containers() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let response = runtime.serve(
        &json!({
            "id": 1,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": 1,
                "files": [{
                    "path": "/project/main.typ",
                    "contents": concat!(
                        "#set page(width: 240pt, height: 135pt, margin: 12pt)\n",
                        "#let formula = $a_1 + (n - 1) d$\n",
                        "#grid(columns: (1fr, 1fr), formula, formula)\n"
                    )
                }]
            },
            "query": { "kind": "compilePresentationModel" }
        })
        .to_string(),
    );
    let page = &response["result"]["presentationExportModel"]["pages"][0];
    let equation_containers = page["elements"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|element| element["textBox"]["paragraphId"].as_str())
        .filter(|id| id.starts_with("equation-"))
        .collect::<BTreeSet<_>>();

    assert_eq!(
        equation_containers.len(),
        2,
        "each rendered instance needs its own PowerPoint text container: {response}"
    );
}

#[test]
fn gives_reused_source_owned_text_distinct_containers() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let response = runtime.serve(
        &json!({
            "id": 1,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": 1,
                "files": [{
                    "path": "/project/main.typ",
                    "contents": concat!(
                        "#set page(width: 240pt, height: 135pt, margin: 12pt)\n",
                        "#set text(font: (\"New Computer Modern\", ",
                        "\"DejaVu Sans Mono\"), size: 14pt)\n",
                        "#let title = [Sakura / ກ]\n",
                        "#grid(columns: (1fr, 1fr), block[#title], block[#title])\n"
                    )
                }]
            },
            "query": { "kind": "compilePresentationModel" }
        })
        .to_string(),
    );
    let containers = response["result"]["presentationExportModel"]["pages"][0]["elements"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|element| element["textBox"]["paragraphId"].as_str())
        .filter(|id| id.starts_with("source-text-"))
        .collect::<BTreeSet<_>>();

    assert_eq!(
        containers.len(),
        2,
        "each rendered instance needs its own PowerPoint text container: {response}"
    );
}

#[test]
fn keeps_wrapped_inline_equation_text_box_definitions_stable() {
    let mut runtime = CompilerRuntime::default();
    let response = runtime.serve(
        &json!({
            "id": 1,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": 1,
                "files": [{
                    "path": "/project/main.typ",
                    "contents": concat!(
                        "#set page(paper: \"a4\", margin: (x: 26mm, y: 24mm))\n",
                        "#set text(font: (\"Libertinus Serif\", ",
                        "\"New Computer Modern\"), size: 11pt)\n",
                        "#set par(justify: true, leading: 0.7em)\n",
                        "#block(width: 100%, inset: (left: 10pt, top: 5pt, bottom: 5pt))[\n",
                        "  By the definition, $a_k = a_1 + (k-1)d$ and ",
                        "$a_(n+1-k) = a_1 + (n-k)d$. Their sum is ",
                        "$2a_1 + (n-1)d = a_1 + a_n$.\n",
                        "]\n"
                    )
                }]
            },
            "query": { "kind": "compilePresentationModel" }
        })
        .to_string(),
    );
    let page = &response["result"]["presentationExportModel"]["pages"][0];
    let mut definitions = BTreeMap::<&str, (f64, f64)>::new();
    let mut equation_runs = 0;
    for element in page["elements"].as_array().unwrap() {
        let Some(text_box) = element.get("textBox").filter(|value| !value.is_null()) else {
            continue;
        };
        let id = text_box["id"].as_str().unwrap();
        if !id.starts_with("equation-") {
            continue;
        }
        equation_runs += 1;
        let definition = (
            text_box["x"].as_f64().unwrap(),
            text_box["width"].as_f64().unwrap(),
        );
        if let Some(existing) = definitions.insert(id, definition) {
            assert_eq!(
                existing, definition,
                "one PowerPoint text box id must have one geometry definition: {response}"
            );
        }
    }

    assert!(
        equation_runs > 1,
        "the fixture must contain editable math: {response}"
    );
}

fn ordered_text_box_layers(page: &Value) -> Vec<String> {
    let mut layers = page["fallbackLayers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|layer| (layer["paintOrder"].as_u64().unwrap(), "fallback".to_owned()))
        .collect::<Vec<_>>();
    layers.extend(
        page["elements"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|element| {
                let order = element["paintOrder"].as_u64()?;
                let id = element["textBox"]["id"].as_str()?.to_owned();
                Some((order, id))
            }),
    );
    layers.sort_by_key(|(order, _)| *order);
    layers.into_iter().map(|(_, kind)| kind).collect()
}
