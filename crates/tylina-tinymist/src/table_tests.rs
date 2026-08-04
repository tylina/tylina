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
        cell_modes: vec![vec![TableCellContentMode::Markup; 2]; 3],
        column_track_origins: Vec::new(),
        cell_source_origins: Vec::new(),
        spans: vec![],
        header_rows: 1,
        preset,
        figure: false,
        caption: "Table caption".into(),
    }
}

fn assert_model_without_source_origins_eq(
    mut actual: TableEditorModel,
    mut expected: TableEditorModel,
) {
    actual.cell_source_origins.clear();
    expected.cell_source_origins.clear();
    assert_eq!(actual, expected);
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
        assert_model_without_source_origins_eq(inspection.model, expected);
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
        cell_modes: vec![vec![TableCellContentMode::Markup; 3]; 2],
        column_track_origins: Vec::new(),
        cell_source_origins: Vec::new(),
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
    assert_model_without_source_origins_eq(inspection.model, expected);
}

#[test]
fn exposes_table_cell_body_without_structural_wrapper_source() {
    let source = r#"#let qty(value, unit) = [#value #unit]
#table(
  columns: 4,
  [Frequency], table.cell(qty(1234567.89, "Hz"), colspan: 3, align: center),
  [Voltage], qty(1, "kV"), qty(3, "kV"), qty(3, "kV"),
  "literal", $x + y$, { [Block] }, [Markup],
)"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, source.find("Frequency").unwrap(), source.len())
        .expect("table inspection should run");

    assert!(inspection.editable, "{:?}", inspection.issue);
    assert_eq!(inspection.model.rows[0][1], "qty(1234567.89, \"Hz\")");
    assert_eq!(inspection.model.rows[1][1], "qty(1, \"kV\")");
    assert_eq!(
        inspection.model.cell_modes[0][1],
        TableCellContentMode::Script
    );
    assert_eq!(
        inspection.model.cell_modes[1][1],
        TableCellContentMode::Script
    );
    assert_eq!(
        inspection.model.rows[2],
        vec!["\"literal\"", "$x + y$", "{ [Block] }", "Markup",]
    );
    assert_eq!(
        inspection.model.cell_modes[2],
        vec![
            TableCellContentMode::Script,
            TableCellContentMode::Math,
            TableCellContentMode::Script,
            TableCellContentMode::Markup,
        ]
    );
    assert_eq!(
        inspection.model.spans,
        vec![TableEditorSpan {
            row: 0,
            column: 1,
            rowspan: 1,
            colspan: 3,
        }]
    );

    let mut edited = inspection.model;
    edited.rows[1][1] = "#(qty(1, \"kV\")) \\\n#(qty(3, \"kV\"))".into();
    edited.rows[1][2].clear();
    edited.cell_modes[1][1] = TableCellContentMode::Markup;
    edited.cell_modes[1][2] = TableCellContentMode::Markup;
    edited.cell_source_origins[1][1] = None;
    edited.cell_source_origins[1][2] = None;
    edited.spans.push(TableEditorSpan {
        row: 1,
        column: 1,
        rowspan: 1,
        colspan: 2,
    });
    let plan = snapshot
        .prepare_table_edit(
            MAIN_FILE,
            source.find("Frequency").unwrap(),
            source.len(),
            &edited,
        )
        .expect("merged code cells should produce a source edit");
    assert!(plan.replacement.contains("table.cell(colspan: 2)["));
    assert!(plan.replacement.contains(r#"#(qty(1, "kV")) \"#));
    assert!(plan.replacement.contains("#(qty(3, \"kV\"))"));
    assert!(!plan.replacement.contains("\"\"kV\"\""));
    let start = plan.replace_start_offset.expect("replacement start");
    let end = plan.replace_end_offset.expect("replacement end");
    let next = format!("{}{}{}", &source[..start], plan.replacement, &source[end..]);
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next);
    TinymistSourceMapper::compile(workspace)
        .unwrap_or_else(|error| panic!("merged code cells should compile: {error}\n{next}"));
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
        assert_model_without_source_origins_eq(inspection.model, expected);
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
    assert_model_without_source_origins_eq(inspection.model, expected);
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
fn opens_source_backed_custom_styles_without_normalizing_them() {
    for source in [
        "#table(columns: 2, fill: red, [A], [B])",
        "#table(columns: 2, stroke: 2pt + blue, [A], [B])",
        "#table(columns: 2, gutter: 4pt, [A], [B])",
        "#table(columns: (2fr, 1fr), align: (left, center), inset: 7pt, [A], [B])",
    ] {
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
        let inspection = snapshot
            .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
            .expect("table inspection should run");
        assert!(inspection.existing);
        assert!(inspection.editable, "unexpectedly read-only: {source}");
        assert_eq!(
            inspection.model.preset,
            TablePreset::Custom,
            "wrong preset: {source}"
        );
        assert_eq!(inspection.issue, None, "unexpected issue: {source}");
    }
}

#[test]
fn edits_custom_figure_cells_while_preserving_every_table_option() {
    let source = r##"#figure(
  table(
    columns: (2fr, 1fr, 1fr, 1.5fr),
    align: (left, center, center, left),
    inset: 7pt,
    stroke: rgb("#e5e7eb"),
    fill: (x, y) => if y == 0 { rgb("#eef2ff") },
    [*阶段*], [*任务数*], [*完成率*], [*状态*],
    [需求整理], [8], [100%], [已完成],
    [内容编写], [12], [75%], [进行中],
    [视觉优化], [6], [50%], [持续调整],
    [最终检查], [4], [25%], [尚未完成],
  ),
  caption: [项目各阶段的示例进度],
)"##;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let selected_offset = source.find("75%").expect("selected cell");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, selected_offset, selected_offset)
        .expect("custom table inspection should run");

    assert!(inspection.editable, "{:?}", inspection.issue);
    assert_eq!(inspection.model.preset, TablePreset::Custom);
    let mut edited = inspection.model;
    edited.rows[2][2] = "80%".into();
    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, selected_offset, selected_offset, &edited)
        .expect("custom table cell edit should be planned");
    let start = plan.replace_start_offset.expect("replacement start");
    let end = plan.replace_end_offset.expect("replacement end");
    let next = format!("{}{}{}", &source[..start], plan.replacement, &source[end..]);

    assert_eq!(next, source.replacen("[75%]", "[80%]", 1));
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next);
    TinymistSourceMapper::compile(workspace)
        .unwrap_or_else(|error| panic!("edited custom table should compile: {error}\n{next}"));
}

#[test]
fn converts_a_table_preset_without_inserting_a_markup_marker_in_code() {
    let source = r#"#let qty(value, unit) = [#value #unit]

#block(
  table(columns: 2, fill: red, qty(1, "kV"), [Ready]),
)"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let selected_offset = source.find("qty(1").expect("script cell");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, selected_offset, selected_offset)
        .expect("nested table inspection should run");
    assert!(inspection.editable, "{:?}", inspection.issue);
    assert_eq!(inspection.model.preset, TablePreset::Custom);
    assert_eq!(
        inspection.model.cell_modes[0][0],
        TableCellContentMode::Script
    );

    let mut edited = inspection.model;
    edited.preset = TablePreset::ThreeLine;
    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, selected_offset, selected_offset, &edited)
        .expect("nested table preset conversion should be planned");
    let start = plan.replace_start_offset.expect("replacement start");
    let end = plan.replace_end_offset.expect("replacement end");
    let next = format!("{}{}{}", &source[..start], plan.replacement, &source[end..]);

    assert!(next.contains("#block(\n  table("), "{next}");
    assert!(!next.contains("#block(\n  #table("), "{next}");
    TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next),
    )
    .unwrap_or_else(|error| panic!("code-context table preset should compile: {error}\n{next}"));
}

#[test]
fn adds_rows_to_custom_tables_without_rewriting_their_options() {
    let source = "#table(columns: (2fr, 1fr), fill: red, [A], [B])";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
        .expect("custom table inspection should run");
    assert!(inspection.structure_editable, "{inspection:?}");
    let mut edited = inspection.model;
    edited.rows.push(vec!["C".into(), "D".into()]);
    edited
        .cell_modes
        .push(vec![TableCellContentMode::Markup; 2]);
    edited.cell_source_origins.push(vec![None; 2]);

    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, 1, source.len(), &edited)
        .expect("custom table row insertion should be planned");
    let next = plan.replacement;

    assert!(next.contains("columns: (2fr, 1fr)"), "{next}");
    assert!(next.contains("fill: red"), "{next}");
    assert!(next.contains("[C]"), "{next}");
    assert!(next.contains("[D]"), "{next}");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next);
    TinymistSourceMapper::compile(workspace).unwrap_or_else(|error| {
        panic!("row-expanded custom table should compile: {error}\n{next}")
    });
}

#[test]
fn keeps_noncanonical_plain_table_structure_editable_after_source_classification() {
    let source = "#table(columns: 2, [A], [B])";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
        .expect("plain source table inspection should run");

    assert_eq!(inspection.model.preset, TablePreset::Custom);
    assert_eq!(
        inspection.model.column_track_origins,
        vec![Some(0), Some(1)]
    );
    assert!(inspection.structure_editable);
}

#[test]
fn inserts_a_custom_table_column_without_rewriting_existing_tracks() {
    let source = "#table(columns: (2fr, 1fr), fill: red, [A], [B], [C], [D])";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
        .expect("custom table inspection should run");
    assert!(inspection.structure_editable);
    let mut edited = inspection.model;
    edited.columns = 3;
    edited.rows[0].insert(1, String::new());
    edited.rows[1].insert(1, String::new());
    edited.cell_modes[0].insert(1, TableCellContentMode::Markup);
    edited.cell_modes[1].insert(1, TableCellContentMode::Markup);
    edited.cell_source_origins[0].insert(1, None);
    edited.cell_source_origins[1].insert(1, None);
    edited.column_track_origins.insert(1, None);

    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, 1, source.len(), &edited)
        .expect("custom table column insertion should be planned");
    let next = plan.replacement;

    assert!(next.contains("columns: (2fr, auto, 1fr)"), "{next}");
    assert!(next.contains("fill: red"), "{next}");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next);
    let snapshot = TinymistSourceMapper::compile(workspace).unwrap_or_else(|error| {
        panic!("column-expanded custom table should compile: {error}\n{next}")
    });
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, next.len())
        .expect("column-expanded custom table inspection should run");
    assert!(inspection.editable, "{:?}", inspection.issue);
    assert!(inspection.structure_editable);
}

#[test]
fn expands_multiple_custom_table_columns_while_editing_existing_cells() {
    let source = "#table(columns: (2fr, 1fr), fill: red, [A], [B], [C], [D])";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
        .expect("custom table inspection should run");
    let mut edited = inspection.model;
    edited.columns = 4;
    edited.rows = vec![
        vec!["A".into(), "Replaced B".into(), "E".into(), "F".into()],
        vec!["C".into(), "Replaced D".into(), "G".into(), "H".into()],
    ];
    edited.cell_modes = vec![vec![TableCellContentMode::Markup; 4]; 2];
    edited.cell_source_origins = vec![
        vec![Some(0), None, None, None],
        vec![Some(2), None, None, None],
    ];
    edited.column_track_origins = vec![Some(0), Some(1), None, None];

    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, 1, source.len(), &edited)
        .expect("multi-column custom table expansion should be planned");
    let next = plan.replacement;

    assert!(next.contains("columns: (2fr, 1fr, auto, auto)"), "{next}");
    assert!(next.contains("[Replaced B]"), "{next}");
    assert!(next.contains("fill: red"), "{next}");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next);
    TinymistSourceMapper::compile(workspace).unwrap_or_else(|error| {
        panic!("multi-column custom table should compile: {error}\n{next}")
    });
}

#[test]
fn removes_multiple_custom_table_columns_without_reassigning_tracks() {
    let source = "#table(columns: (2fr, 1fr, 3fr, 4fr), fill: red, [A], [B], [C], [D])";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
        .expect("custom table inspection should run");
    let mut edited = inspection.model;
    edited.columns = 2;
    edited.rows = vec![vec!["A".into(), "D".into()]];
    edited.cell_modes = vec![vec![TableCellContentMode::Markup; 2]];
    edited.cell_source_origins = vec![vec![Some(0), Some(3)]];
    edited.column_track_origins = vec![Some(0), Some(3)];

    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, 1, source.len(), &edited)
        .expect("multi-column custom table removal should be planned");
    let next = plan.replacement;

    assert!(next.contains("columns: (2fr, 4fr)"), "{next}");
    assert!(next.contains("fill: red"), "{next}");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next);
    TinymistSourceMapper::compile(workspace)
        .unwrap_or_else(|error| panic!("reduced custom table should compile: {error}\n{next}"));
}

#[test]
fn merges_and_splits_custom_table_cells_without_rewriting_options() {
    let source = "#table(columns: 2, fill: red, [A], [B], [C], [D])";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
        .expect("custom table inspection should run");
    assert!(inspection.structure_editable);
    let mut merged = inspection.model;
    merged.rows[0][0] = "A / B".into();
    merged.rows[0][1].clear();
    merged.spans.push(TableEditorSpan {
        row: 0,
        column: 0,
        rowspan: 1,
        colspan: 2,
    });

    let merged_plan = snapshot
        .prepare_table_edit(MAIN_FILE, 1, source.len(), &merged)
        .expect("custom table merge should be planned");
    let merged_source = merged_plan.replacement;
    assert!(merged_source.contains("fill: red"), "{merged_source}");
    assert!(
        merged_source.contains("table.cell(colspan: 2)[A / B]"),
        "{merged_source}"
    );
    let workspace =
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &merged_source);
    let merged_snapshot = TinymistSourceMapper::compile(workspace).unwrap_or_else(|error| {
        panic!("merged custom table should compile: {error}\n{merged_source}")
    });
    let merged_inspection = merged_snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, merged_source.len())
        .expect("merged custom table inspection should run");
    assert!(merged_inspection.structure_editable);
    let mut split = merged_inspection.model;
    split.spans.clear();

    let split_plan = merged_snapshot
        .prepare_table_edit(MAIN_FILE, 1, merged_source.len(), &split)
        .expect("custom table split should be planned");
    let split_source = split_plan.replacement;
    assert!(split_source.contains("fill: red"), "{split_source}");
    assert!(!split_source.contains("table.cell("), "{split_source}");
    let workspace =
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &split_source);
    let split_snapshot = TinymistSourceMapper::compile(workspace).unwrap_or_else(|error| {
        panic!("split custom table should compile: {error}\n{split_source}")
    });
    let inspection = split_snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, split_source.len())
        .expect("split custom table inspection should run");
    assert!(inspection.editable, "{:?}", inspection.issue);
    assert!(inspection.structure_editable);
}

#[test]
fn treats_the_explicit_std_table_path_as_the_native_table_constructor() {
    let source = "#std.table(columns: 2, [A], [B], [C], [D])";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
        .expect("std.table inspection should run");

    assert!(inspection.existing);
    assert!(inspection.editable, "{:?}", inspection.issue);
    assert!(inspection.structure_editable);
    assert_eq!(inspection.model.columns, 2);
    assert_eq!(inspection.model.rows[1][1], "D");
}

#[test]
fn edits_a_semantically_compiled_custom_table_call_without_rewriting_its_wrapper() {
    let source = r#"#let project-table(..args) = table(fill: red, ..args)

#project-table(columns: 2, [A], [B], [C], [D])"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let selected_offset = source.rfind("project-table").expect("custom table call");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, selected_offset, source.len())
        .expect("custom table inspection should run");

    assert!(inspection.existing);
    assert!(inspection.editable, "{:?}", inspection.issue);
    assert!(inspection.structure_editable);
    assert_eq!(inspection.model.preset, TablePreset::Custom);
    assert_eq!(inspection.model.rows[1][1], "D");

    let mut edited = inspection.model;
    edited.rows[1][1] = "Changed".into();
    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, selected_offset, source.len(), &edited)
        .expect("custom table cell edit should be planned");
    let start = plan.replace_start_offset.expect("replacement start");
    let end = plan.replace_end_offset.expect("replacement end");
    let next = format!("{}{}{}", &source[..start], plan.replacement, &source[end..]);

    assert!(next.contains("#project-table(columns: 2"), "{next}");
    assert!(next.contains("[Changed]"), "{next}");
    assert_eq!(next.matches("fill: red").count(), 1, "{next}");
    assert_eq!(
        snapshot
            .semantic_table_fingerprints
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .len(),
        1,
        "inspection and preview planning must reuse one semantic table trace",
    );
    TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next),
    )
    .unwrap_or_else(|error| panic!("edited custom table should compile: {error}\n{next}"));
}

#[test]
fn structurally_edits_a_semantically_compiled_custom_table_call() {
    let source = r#"#let project-table(..args) = table(fill: red, ..args)

#project-table(columns: 2, [A], [B], [C], [D])"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let selected_offset = source.rfind("project-table").expect("custom table call");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, selected_offset, source.len())
        .expect("custom table inspection should run");
    assert!(inspection.structure_editable);

    let mut edited = inspection.model;
    edited.columns = 3;
    edited.column_track_origins.push(None);
    edited.rows[0].push("E".into());
    edited.rows[1].push("F".into());
    edited.cell_modes[0].push(TableCellContentMode::Markup);
    edited.cell_modes[1].push(TableCellContentMode::Markup);
    edited.cell_source_origins[0].push(None);
    edited.cell_source_origins[1].push(None);
    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, selected_offset, source.len(), &edited)
        .expect("custom table structure edit should be planned");
    let start = plan.replace_start_offset.expect("replacement start");
    let end = plan.replace_end_offset.expect("replacement end");
    let next = format!("{}{}{}", &source[..start], plan.replacement, &source[end..]);

    assert!(next.contains("#project-table(columns: 3"), "{next}");
    assert!(next.contains("[E]"), "{next}");
    assert!(next.contains("[F]"), "{next}");
    assert_eq!(next.matches("fill: red").count(), 1, "{next}");
    let next_snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next),
    )
    .unwrap_or_else(|error| panic!("edited custom table should compile: {error}\n{next}"));
    let next_offset = next.rfind("project-table").expect("custom table call");
    let next_inspection = next_snapshot
        .inspect_table_for_source_range(MAIN_FILE, next_offset, next.len())
        .expect("edited custom table inspection should run");
    assert_eq!(next_inspection.model.columns, 3);
    assert_eq!(next_inspection.model.rows[1][2], "F");
}

#[test]
fn edits_the_selected_custom_table_figure_without_capturing_a_sibling() {
    let source = r#"#let project-table(..args) = table(fill: red, ..args)

#figure(
  project-table(columns: 2, [First A], [First B]),
  caption: [First caption],
)

#figure(
  project-table(columns: 2, [Second A], [Second B]),
  caption: [Second caption],
)"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let selected_offset = source.find("Second B").expect("second table cell");
    let second_figure_start = source.rfind("#figure(").expect("second figure");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, selected_offset, selected_offset)
        .expect("custom table figure inspection should run");

    assert!(inspection.existing);
    assert!(inspection.editable, "{:?}", inspection.issue);
    assert!(inspection.structure_editable, "{inspection:?}");
    assert!(inspection.caption_editable);
    assert!(inspection.model.figure);
    assert_eq!(inspection.model.rows[0], ["Second A", "Second B"]);
    assert_eq!(inspection.model.caption, "Second caption");
    assert_eq!(
        inspection.range.as_ref().map(|range| range.start.offset),
        Some(second_figure_start),
    );
    let figure_inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, second_figure_start, source.len())
        .expect("whole custom table figure inspection should run");
    assert!(
        figure_inspection.structure_editable,
        "the complete figure selection must resolve its inner source-backed table call",
    );
    assert_eq!(figure_inspection.model.rows[0], ["Second A", "Second B"],);

    let mut edited = inspection.model;
    edited.rows[0][1] = "Changed".into();
    edited.caption = "Updated caption".into();
    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, selected_offset, selected_offset, &edited)
        .expect("custom table figure edit should be planned");
    let start = plan.replace_start_offset.expect("replacement start");
    let end = plan.replace_end_offset.expect("replacement end");
    let next = format!("{}{}{}", &source[..start], plan.replacement, &source[end..]);

    assert!(next.contains("[First B]"), "{next}");
    assert!(next.contains("caption: [First caption]"), "{next}");
    assert!(next.contains("[Changed]"), "{next}");
    assert!(next.contains("caption: [Updated caption]"), "{next}");
    TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &next),
    )
    .unwrap_or_else(|error| panic!("edited custom table figure should compile: {error}\n{next}"));
}

#[test]
fn keeps_cell_edits_available_when_a_custom_wrapper_owns_the_column_tracks() {
    let source = r#"#let fixed-table(..cells) = table(columns: 2, fill: red, ..cells)

#fixed-table([A], [B], [C], [D])"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let selected_offset = source.rfind("fixed-table").expect("custom table call");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, selected_offset, source.len())
        .expect("custom table inspection should run");

    assert!(inspection.existing);
    assert!(inspection.editable, "{:?}", inspection.issue);
    assert!(!inspection.structure_editable);
    let mut edited = inspection.model;
    edited.rows[1][1] = "Changed".into();
    let plan = snapshot
        .prepare_table_edit(MAIN_FILE, selected_offset, source.len(), &edited)
        .expect("custom table cell edit should be planned");
    assert!(plan.replacement.contains("#fixed-table("));
    assert!(plan.replacement.contains("[Changed]"));
}

#[test]
fn does_not_treat_a_table_suffixed_text_function_as_a_table() {
    let source = "#let fake-table(body) = emph(body)\n\n#fake-table[Not a table]";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let selected_offset = source.rfind("fake-table").expect("text call");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, selected_offset, source.len())
        .expect("table inspection should run");

    assert!(!inspection.existing);
}

#[test]
fn rejects_a_custom_call_that_produces_multiple_tables() {
    let source = r#"#let dashboard-table(..cells) = [
  #table(columns: 2, ..cells)
  #table(columns: 2, ..cells)
]

#dashboard-table([A], [B], [C], [D])"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let selected_offset = source.rfind("dashboard-table").expect("multi-table call");
    let inspection = snapshot
        .inspect_table_for_source_range(MAIN_FILE, selected_offset, source.len())
        .expect("table inspection should run");

    assert!(!inspection.existing);
}
