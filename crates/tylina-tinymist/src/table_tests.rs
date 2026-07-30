use super::*;
use crate::{MemoryWorkspace, TinymistSourceMapper};

const MAIN_FILE: &str = "/workspace/main.typ";

fn model(preset: TablePreset) -> TableEditorModel {
    TableEditorModel {
        columns: 2,
        rows: vec![
            vec!["Name".into(), "Value".into()],
            vec!["Alpha".into(), "*One*".into()],
            vec!["Beta".into(), "$2$".into()],
        ],
        spans: vec![],
        header_rows: 1,
        preset,
        figure: false,
        caption: "Table caption".into(),
    }
}

#[test]
fn generates_valid_source_for_each_table_preset() {
    for preset in [
        TablePreset::Plain,
        TablePreset::Header,
        TablePreset::ThreeLine,
        TablePreset::Striped,
    ] {
        let source = create_table_source(&model(preset)).expect("table source should generate");
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source);
        TinymistSourceMapper::compile(workspace)
            .unwrap_or_else(|error| panic!("{preset:?} table should compile: {error}\n{source}"));
    }
}

#[test]
fn serializes_table_clipboard_text_as_a_quoted_tsv_rectangle() {
    let mut table = model(TablePreset::Plain);
    table.rows = vec![
        vec!["Name".into(), "Notes".into()],
        vec!["Alpha".into(), "line 1\nline 2".into()],
        vec!["Beta".into(), "He said \"yes\"".into()],
    ];

    assert_eq!(
        table_clipboard_text(&table),
        "Name\tNotes\nAlpha\t\"line 1\nline 2\"\nBeta\t\"He said \"\"yes\"\"\"",
    );
}

#[test]
fn reopens_generated_tables_from_compiled_semantics() {
    for preset in [
        TablePreset::Plain,
        TablePreset::Header,
        TablePreset::ThreeLine,
        TablePreset::Striped,
    ] {
        let expected = model(preset);
        let source = create_table_source(&expected).expect("table source should generate");
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source);
        let snapshot = TinymistSourceMapper::compile(workspace)
            .unwrap_or_else(|error| panic!("{preset:?} table should compile: {error}"));
        let inspection = snapshot
            .inspect_table_for_source_range(MAIN_FILE, source.find("table").unwrap(), source.len())
            .expect("table inspection should run");
        assert!(inspection.existing);
        assert!(inspection.editable, "{preset:?}: {:?}", inspection.issue);
        assert_eq!(inspection.model, expected);
        assert_eq!(inspection.range.unwrap().start.offset, 0);
    }
}

#[test]
fn generates_and_reopens_merged_cells_from_compiled_semantics() {
    let expected = TableEditorModel {
        columns: 3,
        rows: vec![
            vec!["Combined".into(), String::new(), "Right".into()],
            vec![String::new(), String::new(), "Below".into()],
        ],
        spans: vec![TableEditorSpan {
            row: 0,
            column: 0,
            rowspan: 2,
            colspan: 2,
        }],
        header_rows: 0,
        preset: TablePreset::Plain,
        figure: false,
        caption: "Table caption".into(),
    };
    let source = create_table_source(&expected).expect("merged table source should generate");
    assert!(source.contains("table.cell(colspan: 2, rowspan: 2)[Combined]"));
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source);
    let snapshot = TinymistSourceMapper::compile(workspace)
        .unwrap_or_else(|error| panic!("merged table should compile: {error}\n{source}"));
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
        .expect("merged table inspection should run");
    assert!(inspection.editable, "{:?}", inspection.issue);
    assert_eq!(inspection.model, expected);
}

#[test]
fn reopens_a_merged_header_cell_for_each_table_preset() {
    for preset in [
        TablePreset::Plain,
        TablePreset::Header,
        TablePreset::ThreeLine,
        TablePreset::Striped,
    ] {
        let mut expected = model(preset);
        expected.rows[0] = vec!["Combined heading".into(), String::new()];
        expected.spans.push(TableEditorSpan {
            row: 0,
            column: 0,
            rowspan: 1,
            colspan: 2,
        });
        let source = create_table_source(&expected).expect("merged header should generate");
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source);
        let snapshot = TinymistSourceMapper::compile(workspace)
            .unwrap_or_else(|error| panic!("merged {preset:?} table should compile: {error}"));
        let inspection = snapshot
            .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
            .expect("merged header inspection should run");
        assert!(inspection.editable, "{preset:?}: {:?}", inspection.issue);
        assert_eq!(inspection.model, expected);
    }
}

#[test]
fn refuses_invalid_merged_cell_models_without_hiding_source() {
    let mut hidden = model(TablePreset::Plain);
    hidden.spans.push(TableEditorSpan {
        row: 1,
        column: 0,
        rowspan: 1,
        colspan: 2,
    });
    assert!(create_table_source(&hidden).is_err());

    let mut crossing = model(TablePreset::Header);
    crossing.spans.push(TableEditorSpan {
        row: 0,
        column: 0,
        rowspan: 2,
        colspan: 1,
    });
    crossing.rows[1][0].clear();
    assert!(create_table_source(&crossing).is_err());
}

#[test]
fn generates_and_reopens_a_source_backed_table_figure_with_caption() {
    let mut expected = model(TablePreset::ThreeLine);
    expected.figure = true;
    expected.caption = "Results for *Tylina*".into();
    let source = create_table_source(&expected).expect("table figure source should generate");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source);
    let snapshot = TinymistSourceMapper::compile(workspace)
        .unwrap_or_else(|error| panic!("table figure should compile: {error}\n{source}"));
    let caption_offset = source.find("Results").unwrap();
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, caption_offset, caption_offset)
        .expect("table figure inspection should run");

    assert!(inspection.existing);
    assert!(inspection.editable, "{:?}", inspection.issue);
    assert!(inspection.caption_editable);
    assert_eq!(inspection.model, expected);
    let range = inspection.range.unwrap();
    assert_eq!(range.start.offset, 0);
    assert_eq!(range.end.offset, source.len());
}

#[test]
fn edits_table_and_caption_without_normalizing_the_surrounding_figure() {
    let source = "#figure(\n  table(columns: 2, [A], [B]),\n  placement: top,\n  caption: [Original caption],\n) <results>";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let caption_offset = source.find("Original caption").unwrap();
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, caption_offset, caption_offset)
        .expect("table figure inspection should run");
    assert!(inspection.editable, "{:?}", inspection.issue);
    let mut edited = inspection.model;
    edited.rows[0][0] = "Changed".into();
    edited.caption = "Updated caption".into();

    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, caption_offset, caption_offset, &edited)
        .expect("table figure edit should be planned");
    let start = plan.replace_start_offset.unwrap();
    let end = plan.replace_end_offset.unwrap();
    let next = format!("{}{}{}", &source[..start], plan.replacement, &source[end..]);

    assert!(next.contains("placement: top"));
    assert!(next.contains("caption: [Updated caption]"));
    assert!(next.contains("[Changed]"));
    assert!(next.ends_with(" <results>"));
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next);
    TinymistSourceMapper::compile(workspace)
        .unwrap_or_else(|error| panic!("edited table figure should compile: {error}\n{next}"));
}

#[test]
fn refuses_dynamically_generated_cells_instead_of_rewriting_them() {
    let source = "#table(columns: 2, ..range(4).map(value => [#value]))";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
        .expect("table inspection should run");
    assert!(inspection.existing);
    assert!(!inspection.editable);
    assert_eq!(inspection.issue, Some(TableEditorIssueCode::RepeatedCells));
}

#[test]
fn refuses_custom_styles_instead_of_normalizing_them_to_a_preset() {
    for (source, expected) in [
        (
            "#table(columns: 2, fill: red, [A], [B])",
            TableEditorIssueCode::CustomFills,
        ),
        (
            "#table(columns: 2, stroke: 2pt + blue, [A], [B])",
            TableEditorIssueCode::CustomStrokes,
        ),
        (
            "#table(columns: 2, gutter: 4pt, [A], [B])",
            TableEditorIssueCode::Gutters,
        ),
    ] {
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
        let inspection = snapshot
            .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
            .expect("table inspection should run");
        assert!(inspection.existing);
        assert!(!inspection.editable, "unexpectedly editable: {source}");
        assert_eq!(inspection.issue, Some(expected), "wrong issue: {source}");
    }
}
