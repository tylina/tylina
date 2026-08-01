use std::ops::Range;

use typst::{
    foundations::Packed,
    model::{TableCell, TableElem},
    syntax::{Source, ast, ast::AstNode},
};

use super::{
    SourceBackedTableModel, TableEditorModel, TableEditorSpan, TablePreset, TableTarget,
    create_content_block, validate_model,
};
use crate::{SourceMappingError, range_contains_range, source_range_with_leading_code_marker};

#[derive(Clone)]
pub(super) struct SourcePreservingTableLayout {
    cell_arguments: Range<usize>,
    columns: SourceBackedColumns,
}

#[derive(Clone)]
enum SourceBackedColumns {
    Count {
        range: Range<usize>,
    },
    Tracks {
        range: Range<usize>,
        items: Vec<String>,
    },
}

pub(super) fn trimmed_source_range(source: &str, range: Range<usize>) -> (Range<usize>, String) {
    let raw = source.get(range.clone()).unwrap_or_default();
    let trimmed_start = raw.trim_start();
    let leading_bytes = raw.len() - trimmed_start.len();
    let trimmed = trimmed_start.trim_end();
    let start = range.start + leading_bytes;
    let end = start + trimmed.len();
    (start..end, trimmed.to_owned())
}

pub(super) fn rewrite_source_preserving_table(
    source: &Source,
    target: &TableTarget,
    original: &TableEditorModel,
    source_model: &SourceBackedTableModel,
    edited: &TableEditorModel,
) -> Result<String, SourceMappingError> {
    validate_model(edited)?;
    if edited.preset != TablePreset::Custom {
        return Err(SourceMappingError::new(
            "source-preserving table edits require the current source style",
        ));
    }
    if edited.header_rows != original.header_rows || edited.figure != original.figure {
        return Err(SourceMappingError::new(
            "the current source layout cannot preserve this table wrapper change",
        ));
    }

    let mut edits = Vec::<(Range<usize>, String)>::new();
    let structure_changed = edited.columns != original.columns
        || edited.rows.len() != original.rows.len()
        || edited.spans != original.spans;
    if structure_changed {
        let layout = source_model.source_layout.as_ref().ok_or_else(|| {
            SourceMappingError::new(
                "this source-backed table does not expose a lossless structural cell sequence",
            )
        })?;
        edits.push((
            layout.cell_arguments.clone(),
            render_cell_sequence(source.text(), &layout.cell_arguments, edited),
        ));
        if edited.columns != original.columns {
            edits.push((
                layout.columns.range().clone(),
                layout.columns.rewrite(original, edited)?,
            ));
        }
    } else {
        for (row_index, row) in edited.rows.iter().enumerate() {
            for (column_index, cell) in row.iter().enumerate() {
                if cell == &original.rows[row_index][column_index] {
                    continue;
                }
                let range = source_model
                    .cell_ranges
                    .get(row_index)
                    .and_then(|ranges| ranges.get(column_index))
                    .and_then(Clone::clone)
                    .ok_or_else(|| {
                        SourceMappingError::new(
                            "the edited table cell does not have a stable source-backed range",
                        )
                    })?;
                edits.push((range, cell.clone()));
            }
        }
    }

    if edited.caption != original.caption {
        let caption = target
            .figure
            .as_ref()
            .and_then(|figure| figure.caption.as_ref())
            .ok_or_else(|| {
                SourceMappingError::new(
                    "the edited figure caption does not have a stable source-backed range",
                )
            })?;
        edits.push((
            caption.range.clone(),
            if caption.content_block {
                create_content_block(&edited.caption)
            } else {
                edited.caption.clone()
            },
        ));
    }

    let mut replacement = source
        .text()
        .get(target.replacement_range.clone())
        .ok_or_else(|| SourceMappingError::new("the table source range is invalid"))?
        .to_owned();
    edits.sort_by_key(|(range, _)| std::cmp::Reverse(range.start));
    for (range, value) in edits {
        if range.start < target.replacement_range.start || range.end > target.replacement_range.end
        {
            return Err(SourceMappingError::new(
                "a source-backed table cell escaped the table source range",
            ));
        }
        let relative = range.start - target.replacement_range.start
            ..range.end - target.replacement_range.start;
        replacement.replace_range(relative, &value);
    }
    Ok(replacement)
}

pub(super) fn source_backed_cell_argument_range(
    source: &Source,
    cell: &Packed<TableCell>,
) -> Option<Range<usize>> {
    let node = source.find(cell.span())?;
    Some(source_range_with_leading_code_marker(
        source.text(),
        node.range(),
    ))
}

pub(super) fn source_preserving_table_layout(
    source: &Source,
    table: &Packed<TableElem>,
    model: &TableEditorModel,
    cell_source_ranges: &[Vec<Option<Range<usize>>>],
) -> Option<SourcePreservingTableLayout> {
    let table_node = source.find(table.span())?;
    let call = table_node.get().cast::<ast::FuncCall>()?;
    let positional_ranges = call
        .args()
        .items()
        .filter_map(|argument| match argument {
            ast::Arg::Pos(expression) => table_node.find(expression.span()),
            ast::Arg::Named(_) | ast::Arg::Spread(_) => None,
        })
        .map(|node| source_range_with_leading_code_marker(source.text(), node.range()))
        .collect::<Vec<_>>();
    let cell_argument_ranges = cell_source_ranges
        .iter()
        .map(|row| {
            row.iter()
                .map(|range| match range {
                    Some(range) => unique_containing_range(&positional_ranges, range).map(Some),
                    None => Some(None),
                })
                .collect::<Option<Vec<_>>>()
        })
        .collect::<Option<Vec<_>>>()?;
    let source_cells = cell_argument_ranges
        .iter()
        .flatten()
        .filter_map(Clone::clone)
        .collect::<Vec<_>>();
    if source_cells.is_empty() || positional_ranges != source_cells {
        return None;
    }
    for (row, ranges) in cell_argument_ranges.iter().enumerate() {
        for (column, range) in ranges.iter().enumerate() {
            let Some(range) = range else { continue };
            let raw = source.text().get(range.clone())?;
            let span = model
                .spans
                .iter()
                .find(|span| span.row == row && span.column == column);
            if raw != render_cell_expression(&model.rows[row][column], span, "") {
                return None;
            }
        }
    }
    let columns = source_backed_columns(source, &table_node, call)?;
    Some(SourcePreservingTableLayout {
        cell_arguments: source_cells.first()?.start..source_cells.last()?.end,
        columns,
    })
}

fn unique_containing_range(
    candidates: &[Range<usize>],
    inner: &Range<usize>,
) -> Option<Range<usize>> {
    let mut matches = candidates
        .iter()
        .filter(|candidate| range_contains_range(candidate, inner));
    let range = matches.next()?.clone();
    matches.next().is_none().then_some(range)
}

fn source_backed_columns(
    source: &Source,
    table_node: &typst::syntax::LinkedNode,
    call: ast::FuncCall,
) -> Option<SourceBackedColumns> {
    let expression = call.args().items().find_map(|argument| match argument {
        ast::Arg::Named(named) if named.name().as_str() == "columns" => Some(named.expr()),
        _ => None,
    })?;
    let expression_node = table_node.find(expression.span())?;
    let range = expression_node.range();
    match expression {
        ast::Expr::Int(_) => Some(SourceBackedColumns::Count { range }),
        ast::Expr::Array(array) => {
            let items = array
                .items()
                .map(|item| match item {
                    ast::ArrayItem::Pos(expression) => table_node
                        .find(expression.span())
                        .and_then(|node| source.text().get(node.range()))
                        .map(str::to_owned),
                    ast::ArrayItem::Spread(_) => None,
                })
                .collect::<Option<Vec<_>>>()?;
            Some(SourceBackedColumns::Tracks { range, items })
        }
        _ => None,
    }
}

impl SourceBackedColumns {
    fn range(&self) -> &Range<usize> {
        match self {
            Self::Count { range } | Self::Tracks { range, .. } => range,
        }
    }

    fn rewrite(
        &self,
        original: &TableEditorModel,
        edited: &TableEditorModel,
    ) -> Result<String, SourceMappingError> {
        match self {
            Self::Count { .. } => Ok(edited.columns.to_string()),
            Self::Tracks { items, .. } => {
                if items.len() != original.columns {
                    return Err(SourceMappingError::new(
                        "the source column tracks do not match the compiled table",
                    ));
                }
                if edited.column_track_origins.len() != edited.columns {
                    return Err(SourceMappingError::new(
                        "source-preserving column edits require explicit track origins",
                    ));
                }
                let mut previous_origin = None;
                let next = edited
                    .column_track_origins
                    .iter()
                    .map(|origin| match origin {
                        None => Ok("auto".into()),
                        Some(index)
                            if *index < items.len()
                                && previous_origin.is_none_or(|previous| previous < *index) =>
                        {
                            previous_origin = Some(*index);
                            Ok(items[*index].clone())
                        }
                        Some(_) => Err(SourceMappingError::new(
                            "source-preserving column origins must retain source track order",
                        )),
                    })
                    .collect::<Result<Vec<_>, _>>()?;
                let trailing_comma = if next.len() == 1 { "," } else { "" };
                Ok(format!("({}{trailing_comma})", next.join(", ")))
            }
        }
    }
}

fn render_cell_sequence(source: &str, range: &Range<usize>, model: &TableEditorModel) -> String {
    let indentation = line_indentation(source, range.start);
    let mut cells = Vec::new();
    for row in 0..model.rows.len() {
        for column in 0..model.columns {
            let span = model
                .spans
                .iter()
                .find(|span| span_covers(span, row, column));
            if span.is_some_and(|span| span.row != row || span.column != column) {
                continue;
            }
            cells.push(render_cell_expression(
                &model.rows[row][column],
                span,
                indentation,
            ));
        }
    }
    cells.join(&format!(",\n{indentation}"))
}

fn render_cell_expression(
    value: &str,
    span: Option<&TableEditorSpan>,
    indentation: &str,
) -> String {
    let prefix = span.map_or_else(String::new, |span| {
        let mut arguments = Vec::new();
        if span.colspan > 1 {
            arguments.push(format!("colspan: {}", span.colspan));
        }
        if span.rowspan > 1 {
            arguments.push(format!("rowspan: {}", span.rowspan));
        }
        format!("table.cell({})", arguments.join(", "))
    });
    if !value.contains('\n') {
        return format!("{prefix}[{value}]");
    }
    let body = value
        .lines()
        .map(|line| format!("{indentation}  {line}"))
        .collect::<Vec<_>>()
        .join("\n");
    format!("{prefix}[\n{body}\n{indentation}]")
}

fn line_indentation(source: &str, offset: usize) -> &str {
    let line_start = source[..offset].rfind('\n').map_or(0, |index| index + 1);
    let prefix = &source[line_start..offset];
    let indentation_end = prefix
        .find(|character: char| !matches!(character, ' ' | '\t'))
        .unwrap_or(prefix.len());
    &prefix[..indentation_end]
}

fn span_covers(span: &TableEditorSpan, row: usize, column: usize) -> bool {
    row >= span.row
        && row < span.row + span.rowspan
        && column >= span.column
        && column < span.column + span.colspan
}
