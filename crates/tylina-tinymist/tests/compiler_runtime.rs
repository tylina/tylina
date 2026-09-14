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
    request_with_features(runtime, revision, source, None, query)
}

fn request_with_features(
    runtime: &mut CompilerRuntime,
    revision: usize,
    source: &str,
    experimental_features: Option<&[&str]>,
    query: Value,
) -> Value {
    let mut request = json!({
        "id": revision,
        "workspace": {
            "rootPath": "/project", "mainFilePath": "/project/main.typ", "sourceRevision": revision,
            "files": [{ "path": "/project/main.typ", "contents": source }],
        },
        "query": query,
    });
    if let Some(features) = experimental_features {
        request["workspace"]["experimentalFeatures"] = json!(features);
    }
    runtime.serve(&request.to_string())
}

#[test]
fn evaluates_typst_code_against_the_current_compiled_document() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = "= First\n\n#pagebreak()\n\n= Second\n";
    let response = request(
        &mut runtime,
        1,
        source,
        json!({
            "kind": "evaluateExpression",
            "expression": "query(heading).map(it => it.body)"
        }),
    );

    assert_eq!(
        response["result"]["documentEvaluation"]["value"],
        json!([
            { "func": "text", "text": "First" },
            { "func": "text", "text": "Second" }
        ])
    );

    let arithmetic = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "evaluateExpression", "expression": "(2 + 3) * 4" }),
    );
    assert_eq!(
        arithmetic["result"]["documentEvaluation"],
        json!({ "value": 20 })
    );

    let workspace_read = runtime.serve(
        &json!({
            "id": 2,
            "workspace": {
                "rootPath": "/project",
                "mainFilePath": "/project/main.typ",
                "sourceRevision": 2,
                "files": [{ "path": "/project/main.typ", "contents": source }],
                "resources": [{
                    "path": "/project/data.txt",
                    "contentsBase64": "d29ya3NwYWNlIGRhdGE="
                }]
            },
            "query": {
                "kind": "evaluateExpression",
                "expression": "read(\"data.txt\")"
            }
        })
        .to_string(),
    );
    assert_eq!(
        workspace_read["result"]["documentEvaluation"],
        json!({ "value": "workspace data" }),
        "{workspace_read}"
    );
}

#[test]
fn rejects_invalid_or_oversized_typst_evaluation_requests() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let invalid = request(
        &mut runtime,
        1,
        "Document",
        json!({ "kind": "evaluateExpression", "expression": "1 +" }),
    );
    assert!(
        invalid["error"]
            .as_str()
            .is_some_and(|message| message.contains("failed to evaluate Typst expression")),
        "{invalid}"
    );

    let oversized = request(
        &mut runtime,
        1,
        "Document",
        json!({ "kind": "evaluateExpression", "expression": "x".repeat(64 * 1024 + 1) }),
    );
    assert!(
        oversized["error"]
            .as_str()
            .is_some_and(|message| message.contains("65536-byte limit")),
        "{oversized}"
    );

    let oversized_result = request(
        &mut runtime,
        1,
        "Document",
        json!({ "kind": "evaluateExpression", "expression": "\"x\" * 600000" }),
    );
    assert!(
        oversized_result["error"]
            .as_str()
            .is_some_and(|message| message.contains("524288-byte JSON limit")),
        "{oversized_result}"
    );
}

#[test]
fn extracts_only_safe_editable_text_from_the_real_typst_frame() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r##"
#set page(width: 240pt, height: 135pt, margin: 12pt)
#set text(font: "Libertinus Serif", size: 18pt, fill: rgb("#123456"), weight: "bold")
#link("https://example.com/evidence")[Editable evidence]

#rotate(20deg)[Rotated stays vector]

$ alpha + beta $
"##;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let model = &response["result"]["presentationExportModel"];

    assert_eq!(
        model["pages"].as_array().map(Vec::len),
        Some(1),
        "{response}"
    );
    assert_eq!(model["editableTextCount"], json!(1), "{response}");
    assert!(
        model["fallbackTextCount"]
            .as_u64()
            .is_some_and(|count| count >= 2),
        "{response}"
    );
    let elements = model["pages"][0]["elements"].as_array().unwrap();
    assert!(
        elements.iter().any(|element| {
            element["kind"] == "text"
                && element["text"] == "Editable evidence"
                && element["fontFamily"] == "Libertinus Serif"
                && element["fontSize"] == 18.0
                && element["color"] == "#123456"
                && element["bold"] == true
        }),
        "{response}"
    );
    assert!(elements.iter().any(|element| {
        element["kind"] == "link" && element["url"] == "https://example.com/evidence"
    }));
    assert!(
        !model["pages"][0]["nonTextSvg"]
            .as_str()
            .unwrap()
            .contains("Editable evidence")
    );
    assert!(
        model["pages"][0]["nonTextPngBase64"]
            .as_str()
            .is_some_and(|value| value.starts_with("iVBOR")),
        "{response}"
    );
    assert!(
        model["warnings"]
            .as_array()
            .is_some_and(|warnings| !warnings.is_empty())
    );

    let plain = request(
        &mut runtime,
        2,
        "#set page(width: 240pt, height: 135pt, margin: 12pt)\nPlain editable text",
        json!({ "kind": "compilePresentationModel" }),
    );
    let plain_model = &plain["result"]["presentationExportModel"];
    assert_eq!(plain_model["editableTextCount"], json!(1), "{plain}");
    assert_eq!(plain_model["fallbackTextCount"], json!(0), "{plain}");
    assert!(
        !plain_model["pages"][0]["nonTextSvg"]
            .as_str()
            .unwrap()
            .contains("<use")
    );
}

#[test]
fn extracts_only_safe_filled_rectangles_from_the_real_typst_frame() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r##"
#set page(width: 240pt, height: 135pt, margin: 0pt)
#place(top + left, dx: 24pt, dy: 20pt, rect(width: 48pt, height: 24pt, fill: rgb("#abcdef")))
#place(top + left, dx: 96pt, dy: 20pt, rect(width: 48pt, height: 24pt, fill: blue, stroke: 1pt + black))
"##;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let model = &response["result"]["presentationExportModel"];

    assert_eq!(model["editableShapeCount"], json!(1), "{response}");
    assert_eq!(model["fallbackShapeCount"], json!(1), "{response}");
    assert_eq!(
        model["pages"][0]["fallbackShapeCount"],
        json!(1),
        "{response}"
    );
    assert!(
        model["pages"][0]["elements"]
            .as_array()
            .is_some_and(|elements| elements.iter().any(|element| {
                element["kind"] == "rectangle"
                    && element["fillColor"] == "#abcdef"
                    && element["x"] == 24.0
                    && element["y"] == 20.0
                    && element["width"] == 48.0
                    && element["height"] == 24.0
            })),
        "{response}"
    );
    assert!(
        !model["pages"][0]["nonTextSvg"]
            .as_str()
            .unwrap()
            .to_ascii_lowercase()
            .contains("abcdef"),
        "{response}"
    );
    assert!(
        model["warnings"]
            .as_array()
            .is_some_and(|warnings| warnings.iter().any(|warning| warning
                .as_str()
                .is_some_and(|message| message.contains("stroke")))),
        "{response}"
    );
}

#[test]
fn resolves_real_typst_internal_links_to_presentation_pages() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source = r#"
#set page(width: 240pt, height: 135pt, margin: 12pt)
= First <first>
#link(<second>)[Next by label]
#link((page: 2, x: 0pt, y: 0pt))[Next by position]
#pagebreak()
= Second <second>
#link(<first>)[Back]
"#;
    let response = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "compilePresentationModel" }),
    );
    let model = &response["result"]["presentationExportModel"];

    assert_eq!(
        model["pages"].as_array().map(Vec::len),
        Some(2),
        "{response}"
    );
    let first = model["pages"][0]["elements"].as_array().unwrap();
    let second = model["pages"][1]["elements"].as_array().unwrap();
    assert!(
        first
            .iter()
            .filter(|element| { element["kind"] == "slideLink" && element["pageIndex"] == 1 })
            .count()
            >= 2,
        "{response}"
    );
    assert!(
        second
            .iter()
            .any(|element| { element["kind"] == "slideLink" && element["pageIndex"] == 0 }),
        "{response}"
    );
}

#[test]
fn bibliography_file_inspection_uses_the_biblatex_parser_without_compiling_typst() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let response = request(
        &mut runtime,
        1,
        "#let broken =",
        json!({
            "kind": "inspectBibliographyFile",
            "source": "@article{smith2024, title={A {Nested} Title}, DOI={10.1/ABC}, year=2024}"
        }),
    );
    assert_eq!(
        response["result"]["bibliographyFileInspection"]["entries"][0],
        json!({
            "key": "smith2024",
            "kind": "article",
            "citationSource": "@smith2024",
            "fields": {
                "doi": "10.1/ABC",
                "title": "A Nested Title",
                "year": "2024"
            }
        })
    );

    let duplicate = request(
        &mut runtime,
        2,
        "Still valid Typst",
        json!({
            "kind": "inspectBibliographyFile",
            "source": "@misc{same, title={A}}\n@misc{same, title={B}}"
        }),
    );
    assert!(
        duplicate["error"]
            .as_str()
            .is_some_and(|error| error.contains("duplicate key"))
    );

    let abbreviation = request(
        &mut runtime,
        3,
        "Still valid Typst",
        json!({
            "kind": "inspectBibliographyFile",
            "source": "@string{paperdoi = {10.48550/arXiv.1706.03762}}\n\
                @article{macro-doi, doi=paperdoi, title={A {Stable} Title}}"
        }),
    );
    assert_eq!(
        abbreviation["result"]["bibliographyFileInspection"]["entries"][0]["fields"],
        json!({
            "doi": "10.48550/arXiv.1706.03762",
            "title": "A Stable Title"
        })
    );

    let generated = request(
        &mut runtime,
        4,
        "Still valid Typst",
        json!({
            "kind": "inspectBibliographyFile",
            "source": r"@article{generated, title={Attention \{Is\} All You Need}}"
        }),
    );
    assert_eq!(
        generated["result"]["bibliographyFileInspection"]["entries"][0]["fields"]["title"],
        "Attention {Is} All You Need"
    );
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
fn experimental_typst_features_can_change_within_a_live_workspace_session() {
    let mut runtime = CompilerRuntime::with_environment(environment());
    let source =
        "#let html_api = html\n#table(columns: 1, table.header(pdf.header-cell[Header]), [Value])";

    let default_off = request(
        &mut runtime,
        1,
        source,
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(default_off["result"]["workspaceValidation"]["valid"], false);

    let html_only = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&["html"]),
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(html_only["result"]["workspaceValidation"]["valid"], false);

    let a11y_only = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&["a11y-extras"]),
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(a11y_only["result"]["workspaceValidation"]["valid"], false);

    let both_on = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&["html", "a11y-extras"]),
        json!({ "kind": "compileToIncrementalSvgFrame", "full": true }),
    );
    assert!(both_on.get("error").is_none(), "{both_on}");
    assert_eq!(both_on["result"]["incrementalSvgFrame"]["frameKind"], "new");

    let both_on_delta = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&["html", "a11y-extras"]),
        json!({ "kind": "compileToIncrementalSvgFrame", "full": false }),
    );
    assert_eq!(
        both_on_delta["result"]["incrementalSvgFrame"]["frameKind"],
        "diff-v1"
    );

    let both_off = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&[]),
        json!({ "kind": "validateWorkspace" }),
    );
    assert_eq!(both_off["result"]["workspaceValidation"]["valid"], false);

    let enabled_again = request_with_features(
        &mut runtime,
        1,
        source,
        Some(&["html", "a11y-extras"]),
        json!({ "kind": "compileToIncrementalSvgFrame", "full": false }),
    );
    assert!(enabled_again.get("error").is_none(), "{enabled_again}");
    assert_eq!(
        enabled_again["result"]["incrementalSvgFrame"]["frameKind"],
        "new"
    );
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
