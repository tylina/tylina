use serde_json::json;

use super::{MAIN_FILE, run_sidecar, serve_request};

#[test]
fn table_editor_inserts_a_compilable_three_line_table() {
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareTableEdit",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "model": {
                "columns": 2,
                "rows": [["Name", "Value"], ["Alpha", "1"]],
                "headerRows": 1,
                "preset": "threeLine"
            }
        }),
    ));
    let replacement = response["sourceEditPlan"]["replacement"]
        .as_str()
        .expect("table edit should return source");
    assert!(replacement.contains("stroke: none"));
    assert!(replacement.contains("table.header("));
    assert_eq!(replacement.matches("table.hline").count(), 3);

    let compiled = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{ "path": MAIN_FILE, "contents": replacement }]
        },
        "query": { "kind": "compileToSvgPages" }
    }));
    assert_eq!(compiled["pages"].as_array().map(Vec::len), Some(1));
}

#[test]
fn table_editor_reopens_and_replaces_a_compiled_native_table() {
    let source = "Before\n\n#table(columns: 2, table.header([A], [B]), [1], [2])\n\nAfter";
    let table_start = source.find("#table").unwrap();
    let table_end = source.find("\n\nAfter").unwrap();
    let inspection = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "inspectTable",
            "filePath": MAIN_FILE,
            "startOffset": table_start + 3,
            "endOffset": table_start + 3
        }),
    ));
    assert_eq!(inspection["tableEditorInspection"]["existing"], true);
    assert_eq!(inspection["tableEditorInspection"]["editable"], true);
    assert_eq!(inspection["tableEditorInspection"]["model"]["columns"], 2);
    assert_eq!(
        inspection["tableEditorInspection"]["model"]["headerRows"],
        1
    );
    assert_eq!(
        inspection["tableEditorInspection"]["range"]["start"]["offset"],
        table_start
    );

    let edit = run_sidecar(serve_request(
        2,
        source,
        json!({
            "kind": "prepareTableEdit",
            "filePath": MAIN_FILE,
            "startOffset": table_start + 3,
            "endOffset": table_start + 3,
            "model": {
                "columns": 2,
                "rows": [["A", "B"], ["changed", "2"]],
                "headerRows": 1,
                "preset": "plain"
            }
        }),
    ));
    assert_eq!(edit["sourceEditPlan"]["replaceStartOffset"], table_start);
    assert_eq!(edit["sourceEditPlan"]["replaceEndOffset"], table_end);
    assert!(
        edit["sourceEditPlan"]["replacement"]
            .as_str()
            .unwrap()
            .contains("[changed]")
    );
}

#[test]
fn table_editor_round_trips_merged_cells() {
    let response = run_sidecar(serve_request(
        1,
        "",
        json!({
            "kind": "prepareTableEdit",
            "filePath": MAIN_FILE,
            "startOffset": 0,
            "endOffset": 0,
            "model": {
                "columns": 3,
                "rows": [["Wide", "", "Right"], ["A", "B", "C"]],
                "spans": [{
                    "row": 0,
                    "column": 0,
                    "rowspan": 1,
                    "colspan": 2
                }],
                "headerRows": 0,
                "preset": "plain"
            }
        }),
    ));
    let replacement = response["sourceEditPlan"]["replacement"]
        .as_str()
        .expect("merged table edit should return source");
    assert!(replacement.contains("table.cell(colspan: 2)[Wide]"));

    let inspection = run_sidecar(serve_request(
        2,
        replacement,
        json!({
            "kind": "inspectTable",
            "filePath": MAIN_FILE,
            "startOffset": 2,
            "endOffset": 2
        }),
    ));
    assert_eq!(inspection["tableEditorInspection"]["editable"], true);
    assert_eq!(
        inspection["tableEditorInspection"]["model"]["spans"],
        json!([{"row": 0, "column": 0, "rowspan": 1, "colspan": 2}])
    );
    assert_eq!(
        inspection["tableEditorInspection"]["model"]["rows"],
        json!([["Wide", "", "Right"], ["A", "B", "C"]])
    );
}

#[test]
fn table_editor_refuses_to_rewrite_generated_cells() {
    let source = "#table(columns: 2, ..range(4).map(value => [#value]))";
    let response = run_sidecar(serve_request(
        1,
        source,
        json!({
            "kind": "inspectTable",
            "filePath": MAIN_FILE,
            "startOffset": 2,
            "endOffset": 2
        }),
    ));
    assert_eq!(response["tableEditorInspection"]["existing"], true);
    assert_eq!(response["tableEditorInspection"]["editable"], false);
    assert_eq!(response["tableEditorInspection"]["issue"], "repeatedCells");
}
