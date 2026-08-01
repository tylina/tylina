use std::{collections::BTreeSet, path::Path};

use serde::{Deserialize, Serialize};
use typst::{
    foundations::{Content, NativeElement, Packed, Smart, StyleChain},
    introspection::Introspector,
    layout::Abs,
    model::{FigureElem, TableCell, TableElem},
    syntax::{Source, SyntaxKind},
    visualize::{Color, Luma, Paint, ProcessColor, Stroke},
};

use crate::{
    CompiledMappingSnapshot, SourceEditPlan, SourceMappingError, SourceRange, position_for_offset,
    source_range_with_leading_code_marker,
};

mod model;
mod source_edit;

use model::validate_model;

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
    Custom,
}

#[derive(Debug, Clone, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableEditorSpan {
    pub row: usize,
    pub column: usize,
    pub rowspan: usize,
    pub colspan: usize,
}

#[derive(Debug, Clone, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableEditorModel {
    pub columns: usize,
    pub rows: Vec<Vec<String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub column_track_origins: Vec<Option<usize>>,
    #[serde(default)]
    pub spans: Vec<TableEditorSpan>,
    pub header_rows: usize,
    pub preset: TablePreset,
    #[serde(default)]
    pub figure: bool,
    #[serde(default)]
    pub caption: String,
}

#[derive(Debug, Clone, Copy, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TableEditorIssueCode {
    Unsynthesized,
    Footer,
    SizeLimit,
    GeneratedCell,
    RepeatedCells,
    GeneratedCaption,
}

impl TableEditorIssueCode {
    fn message(self) -> &'static str {
        match self {
            Self::Unsynthesized => "the selected table has not been synthesized",
            Self::Footer => "tables with footers remain editable in Lens or Split view",
            Self::SizeLimit => "the selected table is outside the visual editor's size limits",
            Self::GeneratedCell => "a table cell was generated dynamically",
            Self::RepeatedCells => {
                "repeated or generated cells remain editable in Lens or Split view"
            }
            Self::GeneratedCaption => {
                "the figure caption does not have a stable source-backed content range"
            }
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
            column_track_origins: Vec::new(),
            spans: vec![],
            header_rows: 1,
            preset: TablePreset::Header,
            figure: false,
            caption: "Table caption".into(),
        }
    }
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableEditorInspection {
    pub model: TableEditorModel,
    pub existing: bool,
    pub editable: bool,
    pub structure_editable: bool,
    pub caption_editable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clipboard_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issue: Option<TableEditorIssueCode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub range: Option<SourceRange>,
}

#[derive(Clone)]
struct TableTarget {
    table: Packed<TableElem>,
    table_range: std::ops::Range<usize>,
    replacement_range: std::ops::Range<usize>,
    figure: Option<FigureTableTarget>,
}

#[derive(Clone)]
struct FigureTableTarget {
    caption: Option<FigureCaptionTarget>,
    has_caption: bool,
}

#[derive(Clone)]
struct FigureCaptionTarget {
    range: std::ops::Range<usize>,
    source: String,
    content_block: bool,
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
        let resolved_path = self.path_for_id(source.id())?;
        let document = self.success_document()?;
        let Some(target) =
            find_table_target(&source, document.introspector(), start_offset, end_offset)
        else {
            return Ok(TableEditorInspection {
                model: TableEditorModel::default(),
                existing: false,
                editable: true,
                structure_editable: true,
                caption_editable: true,
                clipboard_text: None,
                issue: None,
                range: None,
            });
        };
        let source_range = SourceRange {
            file_path: resolved_path.clone(),
            start: position_for_offset(&source, &resolved_path, target.replacement_range.start)?,
            end: position_for_offset(&source, &resolved_path, target.replacement_range.end)?,
        };

        if target
            .figure
            .as_ref()
            .is_some_and(|figure| figure.has_caption && figure.caption.is_none())
        {
            return Ok(TableEditorInspection {
                model: TableEditorModel::default(),
                existing: true,
                editable: false,
                structure_editable: false,
                caption_editable: false,
                clipboard_text: None,
                issue: Some(TableEditorIssueCode::GeneratedCaption),
                range: Some(source_range),
            });
        }

        match table_model_from_compiled(&source, &target.table) {
            Ok(mut source_model) => {
                let structure_editable = source_model.source_layout.is_some();
                let model = &mut source_model.model;
                model.figure = target.figure.is_some();
                model.caption = match &target.figure {
                    Some(figure) => figure
                        .caption
                        .as_ref()
                        .map(|caption| caption.source.clone())
                        .unwrap_or_default(),
                    None => "Table caption".into(),
                };
                mark_noncanonical_table_as_custom(&source, &target, model);
                if model.preset == TablePreset::Custom && structure_editable {
                    model.column_track_origins = (0..model.columns).map(Some).collect();
                }
                let clipboard_text = table_clipboard_text(&model);
                Ok(TableEditorInspection {
                    caption_editable: target
                        .figure
                        .as_ref()
                        .is_none_or(|figure| figure.caption.is_some()),
                    model: model.clone(),
                    existing: true,
                    editable: true,
                    structure_editable: model.preset != TablePreset::Custom || structure_editable,
                    clipboard_text: Some(clipboard_text),
                    issue: None,
                    range: Some(source_range),
                })
            }
            Err(issue) => Ok(TableEditorInspection {
                model: TableEditorModel::default(),
                existing: true,
                editable: false,
                structure_editable: false,
                caption_editable: false,
                clipboard_text: None,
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
        let file_path = file_path.as_ref();
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path)
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        validate_range(source.text(), start_offset, end_offset)?;
        let document = self.success_document()?;
        let target = find_table_target(&source, document.introspector(), start_offset, end_offset);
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
        let replacement = if model.preset == TablePreset::Custom {
            let target = target.as_ref().ok_or_else(|| {
                SourceMappingError::new(
                    "the current source style requires an existing source-backed table",
                )
            })?;
            if inspection.model.preset != TablePreset::Custom {
                return Err(SourceMappingError::new(
                    "the current source style cannot be synthesized for a generated table",
                ));
            }
            let source_model = table_model_from_compiled(&source, &target.table)
                .map_err(|issue| SourceMappingError::new(issue.message()))?;
            source_edit::rewrite_source_preserving_table(
                &source,
                target,
                &inspection.model,
                &source_model,
                model,
            )?
        } else if let Some(target) = &target {
            if let Some(figure) = &target.figure {
                rewrite_existing_figure(&source, target, figure, model)?
            } else {
                create_table_source(model)?
            }
        } else {
            create_table_source(model)?
        };
        let (replace_start_offset, replace_end_offset) = target
            .map(|target| {
                (
                    Some(target.replacement_range.start),
                    Some(target.replacement_range.end),
                )
            })
            .unwrap_or((None, None));
        Ok(SourceEditPlan {
            replacement,
            blank_preview_source: None,
            trailing_separator: None,
            selection_offset: None,
            replace_start_offset,
            replace_end_offset,
            document_input_state: None,
        })
    }
}

fn find_table_target(
    source: &Source,
    introspector: &dyn Introspector,
    start_offset: usize,
    end_offset: usize,
) -> Option<TableTarget> {
    let figure_contents = introspector.query(&FigureElem::ELEM.select());
    let table_contents = introspector.query(&TableElem::ELEM.select());
    let mut candidates = table_contents
        .iter()
        .filter_map(Content::to_packed::<TableElem>)
        .filter_map(|table| {
            if table.span().id() != Some(source.id()) {
                return None;
            }
            let node = source.find(table.span())?;
            let table_range = source_range_with_leading_code_marker(source.text(), node.range());
            let figure = direct_figure_for_table(source, &figure_contents, table);
            let replacement_range = figure
                .as_ref()
                .map(|(range, _)| range.clone())
                .unwrap_or_else(|| table_range.clone());
            if !range_matches_selection(&replacement_range, start_offset, end_offset) {
                return None;
            }
            Some(TableTarget {
                table: table.clone(),
                table_range,
                replacement_range,
                figure: figure.map(|(_, figure)| figure),
            })
        })
        .collect::<Vec<_>>();
    candidates.sort_by_key(|target| target.replacement_range.end - target.replacement_range.start);
    candidates.into_iter().next()
}

fn direct_figure_for_table(
    source: &Source,
    figure_contents: &[Content],
    table: &Packed<TableElem>,
) -> Option<(std::ops::Range<usize>, FigureTableTarget)> {
    let figure = figure_contents
        .iter()
        .filter_map(Content::to_packed::<FigureElem>)
        .find(|figure| {
            figure.span().id() == Some(source.id())
                && figure
                    .body
                    .to_packed::<TableElem>()
                    .is_some_and(|body| body.span() == table.span())
        })?;
    let node = source.find(figure.span())?;
    let range = source_range_with_leading_code_marker(source.text(), node.range());
    let compiled_caption = figure.caption.get_cloned(StyleChain::default());
    let has_caption = compiled_caption.is_some();
    let caption = compiled_caption.as_ref().and_then(|caption| {
        let node = source.find(caption.body.span())?;
        let content_block = node.kind() == SyntaxKind::ContentBlock;
        let range = node.range();
        let source_range = if content_block {
            range.start + 1..range.end.saturating_sub(1)
        } else {
            range.clone()
        };
        Some(FigureCaptionTarget {
            range,
            source: source.text().get(source_range)?.trim().to_owned(),
            content_block,
        })
    });
    Some((
        range,
        FigureTableTarget {
            caption,
            has_caption,
        },
    ))
}

fn rewrite_existing_figure(
    source: &Source,
    target: &TableTarget,
    figure: &FigureTableTarget,
    model: &TableEditorModel,
) -> Result<String, SourceMappingError> {
    validate_model(model)?;
    if !model.figure {
        return Err(SourceMappingError::new(
            "an existing table figure cannot be unwrapped by the visual editor",
        ));
    }
    if figure.caption.is_none() && !model.caption.is_empty() {
        return Err(SourceMappingError::new(
            "this existing figure does not have a stable editable caption",
        ));
    }
    let mut replacement = source
        .text()
        .get(target.replacement_range.clone())
        .ok_or_else(|| SourceMappingError::new("the table figure source range is invalid"))?
        .to_owned();
    let mut edits = vec![(target.table_range.clone(), create_table_expression(model)?)];
    if let Some(caption) = &figure.caption {
        edits.push((
            caption.range.clone(),
            if caption.content_block {
                create_content_block(&model.caption)
            } else {
                model.caption.clone()
            },
        ));
    }
    edits.sort_by_key(|(range, _)| std::cmp::Reverse(range.start));
    for (range, value) in edits {
        let relative = range.start - target.replacement_range.start
            ..range.end - target.replacement_range.start;
        replacement.replace_range(relative, &value);
    }
    Ok(replacement)
}

fn mark_noncanonical_table_as_custom(
    source: &Source,
    target: &TableTarget,
    model: &mut TableEditorModel,
) {
    if model.preset == TablePreset::Custom {
        return;
    }
    let Ok(canonical_expression) = create_table_expression(model) else {
        model.preset = TablePreset::Custom;
        return;
    };
    let Some(table_source) = source.text().get(target.table_range.clone()) else {
        model.preset = TablePreset::Custom;
        return;
    };
    let line_start = source.text()[..target.table_range.start]
        .rfind('\n')
        .map_or(0, |index| index + 1);
    let indentation = &source.text()[line_start..target.table_range.start];
    let canonical_in_context = canonical_expression
        .lines()
        .enumerate()
        .map(|(index, line)| {
            if index == 0 {
                line.to_owned()
            } else {
                format!("{indentation}{line}")
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    if table_source != canonical_in_context && table_source != format!("#{canonical_in_context}") {
        model.preset = TablePreset::Custom;
    }
}

pub fn create_table_source(model: &TableEditorModel) -> Result<String, SourceMappingError> {
    let table = create_table_expression(model)?;
    if !model.figure {
        return Ok(format!("#{table}"));
    }
    Ok(format!(
        "#figure(\n{},\n  caption: {},\n)",
        indent_source(&table, 2),
        create_content_block(&model.caption)
    ))
}

pub(crate) fn table_clipboard_text(model: &TableEditorModel) -> String {
    model
        .rows
        .iter()
        .map(|row| {
            row.iter()
                .map(|cell| serialize_table_clipboard_cell(cell))
                .collect::<Vec<_>>()
                .join("\t")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn serialize_table_clipboard_cell(value: &str) -> String {
    if !value
        .chars()
        .any(|character| matches!(character, '\t' | '\r' | '\n' | '"'))
    {
        return value.to_owned();
    }
    format!("\"{}\"", value.replace('"', "\"\""))
}

fn create_table_expression(model: &TableEditorModel) -> Result<String, SourceMappingError> {
    validate_model(model)?;
    let mut source = String::from("table(\n");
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
        TablePreset::Custom => {
            return Err(SourceMappingError::new(
                "the current source style can only edit an existing source-backed table",
            ));
        }
    }

    if model.header_rows > 0 {
        source.push_str("  table.header(\n");
        append_table_rows(&mut source, model, 0..model.header_rows, 4);
        source.push_str("  ),\n");
        if model.preset == TablePreset::ThreeLine {
            source.push_str("  table.hline(stroke: 0.5pt),\n");
        }
    }
    append_table_rows(&mut source, model, model.header_rows..model.rows.len(), 2);
    if model.preset == TablePreset::ThreeLine {
        source.push_str("  table.hline(stroke: 0.8pt),\n");
    }
    source.push(')');
    Ok(source)
}

fn create_content_block(source: &str) -> String {
    if !source.contains('\n') {
        return format!("[{source}]");
    }
    let body = source
        .lines()
        .map(|line| format!("    {line}"))
        .collect::<Vec<_>>()
        .join("\n");
    format!("[\n{body}\n  ]")
}

fn indent_source(source: &str, spaces: usize) -> String {
    let indentation = " ".repeat(spaces);
    source
        .lines()
        .map(|line| format!("{indentation}{line}"))
        .collect::<Vec<_>>()
        .join("\n")
}

fn append_table_rows(
    source: &mut String,
    model: &TableEditorModel,
    row_range: std::ops::Range<usize>,
    indent: usize,
) {
    for row in row_range {
        for column in 0..model.columns {
            let span = model
                .spans
                .iter()
                .find(|span| span_covers(span, row, column));
            if span.is_some_and(|span| span.row != row || span.column != column) {
                continue;
            }
            append_cell(source, &model.rows[row][column], span, indent);
        }
    }
}

fn append_cell(source: &mut String, cell: &str, span: Option<&TableEditorSpan>, indent: usize) {
    let indentation = " ".repeat(indent);
    source.push_str(&indentation);
    if let Some(span) = span {
        let mut arguments = vec![];
        if span.colspan > 1 {
            arguments.push(format!("colspan: {}", span.colspan));
        }
        if span.rowspan > 1 {
            arguments.push(format!("rowspan: {}", span.rowspan));
        }
        source.push_str(&format!("table.cell({})", arguments.join(", ")));
    }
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

struct SourceBackedTableModel {
    model: TableEditorModel,
    cell_ranges: Vec<Vec<Option<std::ops::Range<usize>>>>,
    source_layout: Option<source_edit::SourcePreservingTableLayout>,
}

fn table_model_from_compiled(
    source: &typst::syntax::Source,
    table: &typst::foundations::Packed<TableElem>,
) -> Result<SourceBackedTableModel, TableEditorIssueCode> {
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
    let mut cell_ranges = Vec::with_capacity(row_count);
    let mut cell_source_ranges = Vec::with_capacity(row_count);
    let mut spans = vec![];
    for y in 0..row_count {
        let mut row = Vec::with_capacity(columns);
        let mut row_ranges = Vec::with_capacity(columns);
        let mut row_source_ranges = Vec::with_capacity(columns);
        for x in 0..columns {
            let (grid_x, grid_y) = logical_grid_position(grid, x, y);
            let parent = grid
                .parent_cell_position(grid_x, grid_y)
                .ok_or(TableEditorIssueCode::Unsynthesized)?;
            if parent.x != grid_x || parent.y != grid_y {
                row.push(String::new());
                row_ranges.push(None);
                row_source_ranges.push(None);
                continue;
            }
            let cell = grid
                .cell(grid_x, grid_y)
                .ok_or(TableEditorIssueCode::Unsynthesized)?;
            let source_cell = cell
                .body
                .to_packed::<TableCell>()
                .ok_or(TableEditorIssueCode::Unsynthesized)?;
            let node = source
                .find(source_cell.body.span())
                .ok_or(TableEditorIssueCode::GeneratedCell)?;
            let range = source_range_with_leading_code_marker(source.text(), node.range());
            if !seen_ranges.insert((range.start, range.end)) {
                return Err(TableEditorIssueCode::RepeatedCells);
            }
            let (cell_range, cell_source) = if node.kind() == SyntaxKind::ContentBlock {
                source_edit::trimmed_source_range(
                    source.text(),
                    node.range().start + 1..node.range().end.saturating_sub(1),
                )
            } else {
                source_edit::trimmed_source_range(source.text(), range)
            };
            let colspan = cell.colspan.get();
            let rowspan = cell.rowspan.get();
            if colspan > 1 || rowspan > 1 {
                spans.push(TableEditorSpan {
                    row: y,
                    column: x,
                    rowspan,
                    colspan,
                });
            }
            row.push(cell_source);
            row_ranges.push(Some(cell_range));
            row_source_ranges.push(source_edit::source_backed_cell_argument_range(
                source,
                &source_cell,
            ));
        }
        rows.push(row);
        cell_ranges.push(row_ranges);
        cell_source_ranges.push(row_source_ranges);
    }

    let header_rows = grid
        .headers
        .iter()
        .map(|header| logical_row_boundary(grid, header.range.end))
        .max()
        .unwrap_or(0)
        .min(row_count);
    let preset = classify_preset(grid, header_rows)?;
    let model = TableEditorModel {
        columns,
        rows,
        column_track_origins: Vec::new(),
        spans,
        header_rows,
        preset,
        figure: false,
        caption: String::new(),
    };
    let source_layout =
        source_edit::source_preserving_table_layout(source, table, &model, &cell_source_ranges);
    Ok(SourceBackedTableModel {
        model,
        cell_ranges,
        source_layout,
    })
}

fn classify_preset(
    grid: &typst::layout::grid::resolve::CellGrid,
    header_rows: usize,
) -> Result<TablePreset, TableEditorIssueCode> {
    if grid.has_gutter {
        return Ok(TablePreset::Custom);
    }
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
                .map(|x| logical_cell(grid, x, y).and_then(|cell| cell.fill.clone()))
                .collect::<Vec<_>>()
        })
        .collect::<Vec<_>>();
    let row_fill = fills
        .iter()
        .map(|row| {
            let first = row.first().cloned().flatten();
            row.iter().all(|fill| *fill == first).then_some(first)
        })
        .collect::<Option<Vec<_>>>();
    let Some(row_fill) = row_fill else {
        return Ok(TablePreset::Custom);
    };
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
                return Ok(TablePreset::Custom);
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
                return Ok(TablePreset::Custom);
            }
            return Ok(TablePreset::Header);
        }
        return Ok(TablePreset::Custom);
    }

    if !no_explicit_lines || !default_cell_strokes {
        return Ok(TablePreset::Custom);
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
            logical_cell(grid, x, y).is_some_and(|cell| {
                cell.stroke
                    .iter()
                    .all(|stroke| stroke.as_deref() == expected)
            })
        })
    })
}

fn logical_grid_position(
    grid: &typst::layout::grid::resolve::CellGrid,
    x: usize,
    y: usize,
) -> (usize, usize) {
    let factor = if grid.has_gutter { 2 } else { 1 };
    (x * factor, y * factor)
}

fn logical_row_boundary(grid: &typst::layout::grid::resolve::CellGrid, boundary: usize) -> usize {
    if grid.has_gutter {
        boundary.div_ceil(2)
    } else {
        boundary
    }
}

fn logical_cell(
    grid: &typst::layout::grid::resolve::CellGrid,
    x: usize,
    y: usize,
) -> Option<&typst::layout::grid::resolve::Cell> {
    let (grid_x, grid_y) = logical_grid_position(grid, x, y);
    let parent = grid.parent_cell_position(grid_x, grid_y)?;
    grid.cell(parent.x, parent.y)
}

fn span_covers(span: &TableEditorSpan, row: usize, column: usize) -> bool {
    row >= span.row
        && row < span.row + span.rowspan
        && column >= span.column
        && column < span.column + span.colspan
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
#[path = "table_tests.rs"]
mod tests;
