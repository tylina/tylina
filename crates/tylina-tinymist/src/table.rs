use std::{collections::BTreeSet, path::Path};

use serde::{Deserialize, Serialize};
use typst::{
    foundations::{Content, NativeElement, Smart},
    layout::Abs,
    model::TableElem,
    syntax::SyntaxKind,
    visualize::{Color, Luma, Paint, ProcessColor, Stroke},
};

use crate::{
    CompiledMappingSnapshot, SourceEditPlan, SourceMappingError, SourceRange, path_for_id,
    position_for_offset, source_range_with_leading_code_marker,
};

const DEFAULT_COLUMNS: usize = 3;
const DEFAULT_ROWS: usize = 3;
const MAX_COLUMNS: usize = 24;
const MAX_ROWS: usize = 200;

#[derive(Debug, Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TablePreset {
    Plain,
    Header,
    ThreeLine,
    Striped,
}

#[derive(Debug, Clone, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableEditorModel {
    pub columns: usize,
    pub rows: Vec<Vec<String>>,
    pub header_rows: usize,
    pub preset: TablePreset,
}

#[derive(Debug, Clone, Copy, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TableEditorIssueCode {
    Unsynthesized,
    Footer,
    SizeLimit,
    MergedCells,
    GeneratedCell,
    RepeatedCells,
    PerCellFills,
    CustomFills,
    CustomStrokes,
}

impl TableEditorIssueCode {
    fn message(self) -> &'static str {
        match self {
            Self::Unsynthesized => "the selected table has not been synthesized",
            Self::Footer => "tables with footers remain editable in Lens or Split view",
            Self::SizeLimit => "the selected table is outside the visual editor's size limits",
            Self::MergedCells => "tables with merged cells remain editable in Lens or Split view",
            Self::GeneratedCell => "a table cell was generated dynamically",
            Self::RepeatedCells => {
                "repeated or generated cells remain editable in Lens or Split view"
            }
            Self::PerCellFills => "per-cell table fills remain editable in Lens or Split view",
            Self::CustomFills => "custom table fills remain editable in Lens or Split view",
            Self::CustomStrokes => "custom table strokes remain editable in Lens or Split view",
        }
    }
}

impl Default for TableEditorModel {
    fn default() -> Self {
        Self {
            columns: DEFAULT_COLUMNS,
            rows: (0..DEFAULT_ROWS)
                .map(|row| {
                    (0..DEFAULT_COLUMNS)
                        .map(|column| {
                            if row == 0 {
                                format!("Column {}", column + 1)
                            } else {
                                String::new()
                            }
                        })
                        .collect()
                })
                .collect(),
            header_rows: 1,
            preset: TablePreset::Header,
        }
    }
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableEditorInspection {
    pub model: TableEditorModel,
    pub existing: bool,
    pub editable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issue: Option<TableEditorIssueCode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub range: Option<SourceRange>,
}

impl CompiledMappingSnapshot {
    pub fn inspect_table_for_source_range(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<TableEditorInspection, SourceMappingError> {
        let file_path = file_path.as_ref();
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path)
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        validate_range(source.text(), start_offset, end_offset)?;
        let resolved_path = path_for_id(world, source.id())?;
        let document = self.success_document()?;

        let table_contents = document.introspector().query(&TableElem::ELEM.select());
        let mut candidates = table_contents
            .iter()
            .filter_map(Content::to_packed::<TableElem>)
            .filter_map(|table| {
                let span = table.span();
                if span.id() != Some(source.id()) {
                    return None;
                }
                let node = source.find(span)?;
                let range = source_range_with_leading_code_marker(source.text(), node.range());
                if range_matches_selection(&range, start_offset, end_offset) {
                    Some((range, table))
                } else {
                    None
                }
            })
            .collect::<Vec<_>>();
        candidates.sort_by_key(|(range, _)| range.end - range.start);

        let Some((range, table)) = candidates.first() else {
            return Ok(TableEditorInspection {
                model: TableEditorModel::default(),
                existing: false,
                editable: true,
                issue: None,
                range: None,
            });
        };
        let source_range = SourceRange {
            file_path: resolved_path.clone(),
            start: position_for_offset(&source, &resolved_path, range.start)?,
            end: position_for_offset(&source, &resolved_path, range.end)?,
        };

        match table_model_from_compiled(&source, table) {
            Ok(model) => Ok(TableEditorInspection {
                model,
                existing: true,
                editable: true,
                issue: None,
                range: Some(source_range),
            }),
            Err(issue) => Ok(TableEditorInspection {
                model: TableEditorModel::default(),
                existing: true,
                editable: false,
                issue: Some(issue),
                range: Some(source_range),
            }),
        }
    }

    pub fn prepare_table_edit(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
        model: &TableEditorModel,
    ) -> Result<SourceEditPlan, SourceMappingError> {
        let inspection =
            self.inspect_table_for_source_range(file_path, start_offset, end_offset)?;
        if inspection.existing && !inspection.editable {
            return Err(SourceMappingError::new(
                inspection
                    .issue
                    .map(TableEditorIssueCode::message)
                    .unwrap_or("the selected table cannot be edited visually"),
            ));
        }
        let replacement = create_table_source(model)?;
        let (replace_start_offset, replace_end_offset) = inspection
            .range
            .map(|range| (Some(range.start.offset), Some(range.end.offset)))
            .unwrap_or((None, None));
        Ok(SourceEditPlan {
            replacement,
            trailing_separator: None,
            selection_offset: None,
            replace_start_offset,
            replace_end_offset,
            document_input_state: None,
        })
    }
}

pub fn create_table_source(model: &TableEditorModel) -> Result<String, SourceMappingError> {
    validate_model(model)?;
    let mut source = String::from("#table(\n");
    source.push_str(&format!("  columns: {},\n", model.columns));
    match model.preset {
        TablePreset::Plain => {}
        TablePreset::Header => {
            source.push_str(&format!(
                "  fill: (_, y) => if y < {} {{ luma(235) }},\n",
                model.header_rows
            ));
        }
        TablePreset::ThreeLine => {
            source.push_str("  stroke: none,\n");
            source.push_str("  table.hline(stroke: 0.8pt),\n");
        }
        TablePreset::Striped => {
            source.push_str("  fill: (_, y) => if calc.odd(y) { luma(245) },\n");
        }
    }

    if model.header_rows > 0 {
        source.push_str("  table.header(\n");
        for row in &model.rows[..model.header_rows] {
            append_cells(&mut source, row, 4);
        }
        source.push_str("  ),\n");
        if model.preset == TablePreset::ThreeLine {
            source.push_str("  table.hline(stroke: 0.5pt),\n");
        }
    }
    for row in &model.rows[model.header_rows..] {
        append_cells(&mut source, row, 2);
    }
    if model.preset == TablePreset::ThreeLine {
        source.push_str("  table.hline(stroke: 0.8pt),\n");
    }
    source.push(')');
    Ok(source)
}

fn append_cells(source: &mut String, row: &[String], indent: usize) {
    let indentation = " ".repeat(indent);
    for cell in row {
        source.push_str(&indentation);
        source.push('[');
        if cell.contains('\n') {
            source.push('\n');
            for line in cell.lines() {
                source.push_str(&indentation);
                source.push_str("  ");
                source.push_str(line);
                source.push('\n');
            }
            source.push_str(&indentation);
        } else {
            source.push_str(cell);
        }
        source.push_str("],\n");
    }
}

fn table_model_from_compiled(
    source: &typst::syntax::Source,
    table: &typst::foundations::Packed<TableElem>,
) -> Result<TableEditorModel, TableEditorIssueCode> {
    let grid = table
        .grid
        .as_ref()
        .ok_or(TableEditorIssueCode::Unsynthesized)?;
    if grid.footer.is_some() {
        return Err(TableEditorIssueCode::Footer);
    }
    let columns = grid.non_gutter_column_count();
    let row_count = grid.non_gutter_row_count();
    if columns == 0 || row_count == 0 || columns > MAX_COLUMNS || row_count > MAX_ROWS {
        return Err(TableEditorIssueCode::SizeLimit);
    }

    let mut seen_ranges = BTreeSet::new();
    let mut rows = Vec::with_capacity(row_count);
    for y in 0..row_count {
        let mut row = Vec::with_capacity(columns);
        for x in 0..columns {
            let Some(cell) = grid.cell(x, y) else {
                return Err(TableEditorIssueCode::MergedCells);
            };
            if cell.colspan.get() != 1 || cell.rowspan.get() != 1 {
                return Err(TableEditorIssueCode::MergedCells);
            }
            let node = source
                .find(cell.body.span())
                .ok_or(TableEditorIssueCode::GeneratedCell)?;
            let range = source_range_with_leading_code_marker(source.text(), node.range());
            if !seen_ranges.insert((range.start, range.end)) {
                return Err(TableEditorIssueCode::RepeatedCells);
            }
            let cell_source = if node.kind() == SyntaxKind::ContentBlock {
                source
                    .text()
                    .get(node.range().start + 1..node.range().end.saturating_sub(1))
                    .unwrap_or_default()
                    .trim()
                    .to_owned()
            } else {
                source.text()[range].trim().to_owned()
            };
            row.push(cell_source);
        }
        rows.push(row);
    }

    let header_rows = grid
        .headers
        .iter()
        .map(|header| header.range.end)
        .max()
        .unwrap_or(0)
        .min(row_count);
    let preset = classify_preset(grid, header_rows)?;
    Ok(TableEditorModel {
        columns,
        rows,
        header_rows,
        preset,
    })
}

fn classify_preset(
    grid: &typst::layout::grid::resolve::CellGrid,
    header_rows: usize,
) -> Result<TablePreset, TableEditorIssueCode> {
    let no_vertical_lines = grid.vlines.iter().all(Vec::is_empty);
    let no_explicit_lines = no_vertical_lines && grid.hlines.iter().all(Vec::is_empty);
    let default_stroke = Stroke::<Abs>::default();
    let default_cell_strokes = cell_strokes_match(grid, Some(&default_stroke));
    let no_cell_strokes = cell_strokes_match(grid, None);
    let horizontal_positions = grid
        .hlines
        .iter()
        .enumerate()
        .filter_map(|(index, lines)| (!lines.is_empty()).then_some(index))
        .collect::<Vec<_>>();
    let three_line_positions = if header_rows > 0 {
        vec![0, header_rows, grid.non_gutter_row_count()]
    } else {
        vec![0, grid.non_gutter_row_count()]
    };
    if no_vertical_lines
        && no_cell_strokes
        && horizontal_positions == three_line_positions
        && grid.hlines.iter().enumerate().all(|(index, lines)| {
            if three_line_positions.contains(&index) {
                let thickness = if index == 0 || index == grid.non_gutter_row_count() {
                    0.8
                } else {
                    0.5
                };
                lines_match(lines, &stroke_with_thickness(thickness))
            } else {
                lines.is_empty()
            }
        })
    {
        return Ok(TablePreset::ThreeLine);
    }

    let fills = (0..grid.non_gutter_row_count())
        .map(|y| {
            (0..grid.non_gutter_column_count())
                .map(|x| grid.cell(x, y).and_then(|cell| cell.fill.clone()))
                .collect::<Vec<_>>()
        })
        .collect::<Vec<_>>();
    let row_fill = fills
        .iter()
        .map(|row| {
            let first = row.first().cloned().flatten();
            row.iter().all(|fill| *fill == first).then_some(first)
        })
        .collect::<Option<Vec<_>>>()
        .ok_or(TableEditorIssueCode::PerCellFills)?;
    let has_fill = row_fill.iter().any(Option::is_some);
    if has_fill {
        let striped_fill = luma_paint(245);
        let striped = row_fill.iter().enumerate().all(|(row, fill)| {
            if row % 2 == 1 {
                fill.as_ref() == Some(&striped_fill)
            } else {
                fill.is_none()
            }
        });
        if striped {
            if !no_explicit_lines || !default_cell_strokes {
                return Err(TableEditorIssueCode::CustomStrokes);
            }
            return Ok(TablePreset::Striped);
        }
        let header_fill = luma_paint(235);
        let header = row_fill.iter().enumerate().all(|(row, fill)| {
            if row < header_rows {
                fill.as_ref() == Some(&header_fill)
            } else {
                fill.is_none()
            }
        });
        if header {
            if !no_explicit_lines || !default_cell_strokes {
                return Err(TableEditorIssueCode::CustomStrokes);
            }
            return Ok(TablePreset::Header);
        }
        return Err(TableEditorIssueCode::CustomFills);
    }

    if !no_explicit_lines || !default_cell_strokes {
        return Err(TableEditorIssueCode::CustomStrokes);
    }
    Ok(TablePreset::Plain)
}

fn luma_paint(component: u8) -> Paint {
    Paint::Solid(Color::Process(ProcessColor::Luma(Luma::new(
        f32::from(component) / 255.0,
        1.0,
    ))))
}

fn stroke_with_thickness(points: f64) -> Stroke<Abs> {
    Stroke {
        thickness: Smart::Custom(Abs::pt(points)),
        ..Stroke::default()
    }
}

fn lines_match(lines: &[typst::layout::grid::resolve::Line], stroke: &Stroke<Abs>) -> bool {
    lines.len() == 1
        && lines[0].start == 0
        && lines[0].end.is_none()
        && lines[0].stroke.as_deref() == Some(stroke)
}

fn cell_strokes_match(
    grid: &typst::layout::grid::resolve::CellGrid,
    expected: Option<&Stroke<Abs>>,
) -> bool {
    (0..grid.non_gutter_row_count()).all(|y| {
        (0..grid.non_gutter_column_count()).all(|x| {
            grid.cell(x, y).is_some_and(|cell| {
                cell.stroke
                    .iter()
                    .all(|stroke| stroke.as_deref() == expected)
            })
        })
    })
}

fn validate_model(model: &TableEditorModel) -> Result<(), SourceMappingError> {
    if model.columns == 0 || model.columns > MAX_COLUMNS {
        return Err(SourceMappingError::new(format!(
            "a table must have between 1 and {MAX_COLUMNS} columns"
        )));
    }
    if model.rows.is_empty() || model.rows.len() > MAX_ROWS {
        return Err(SourceMappingError::new(format!(
            "a table must have between 1 and {MAX_ROWS} rows"
        )));
    }
    if model.header_rows > model.rows.len() {
        return Err(SourceMappingError::new(
            "table header rows cannot exceed the table row count",
        ));
    }
    if model.rows.iter().any(|row| row.len() != model.columns) {
        return Err(SourceMappingError::new(
            "every table row must match the table column count",
        ));
    }
    Ok(())
}

fn validate_range(source: &str, start: usize, end: usize) -> Result<(), SourceMappingError> {
    if start > end
        || end > source.len()
        || !source.is_char_boundary(start)
        || !source.is_char_boundary(end)
    {
        return Err(SourceMappingError::new(
            "table editor range is not a valid UTF-8 source range",
        ));
    }
    Ok(())
}

fn range_matches_selection(
    range: &std::ops::Range<usize>,
    selection_start: usize,
    selection_end: usize,
) -> bool {
    if selection_start == selection_end {
        selection_start >= range.start && selection_start <= range.end
    } else {
        selection_start < range.end && selection_end > range.start
    }
}

#[cfg(test)]
mod tests {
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
            header_rows: 1,
            preset,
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
            let workspace =
                MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source);
            TinymistSourceMapper::compile(workspace).unwrap_or_else(|error| {
                panic!("{preset:?} table should compile: {error}\n{source}")
            });
        }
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
            let workspace =
                MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source);
            let snapshot = TinymistSourceMapper::compile(workspace)
                .unwrap_or_else(|error| panic!("{preset:?} table should compile: {error}"));
            let inspection = snapshot
                .inspect_table_for_source_range(
                    MAIN_FILE,
                    source.find("table").unwrap(),
                    source.len(),
                )
                .expect("table inspection should run");
            assert!(inspection.existing);
            assert!(inspection.editable, "{preset:?}: {:?}", inspection.issue);
            assert_eq!(inspection.model, expected);
            assert_eq!(inspection.range.unwrap().start.offset, 0);
        }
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
        ] {
            let workspace =
                MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
            let snapshot =
                TinymistSourceMapper::compile(workspace).expect("fixture should compile");
            let inspection = snapshot
                .inspect_table_for_source_range(MAIN_FILE, 1, source.len())
                .expect("table inspection should run");
            assert!(inspection.existing);
            assert!(!inspection.editable, "unexpectedly editable: {source}");
            assert_eq!(inspection.issue, Some(expected), "wrong issue: {source}");
        }
    }
}
