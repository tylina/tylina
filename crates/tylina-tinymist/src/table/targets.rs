use std::{collections::HashMap, ops::ControlFlow, ops::Range, sync::Mutex};

use typst::{
    World,
    foundations::{Content, NativeElement, Packed, StyleChain, Value},
    introspection::Introspector,
    model::{FigureElem, TableCell, TableElem},
    syntax::{FileId, LinkedNode, Source, Span, SyntaxKind, ast, ast::AstNode},
};

use super::{
    FigureCaptionTarget, FigureTableTarget, TableCellContentMode, TableTarget,
    logical_grid_position,
};
use crate::{
    document::document_target_source_range,
    range_contains_range,
    rendered::{
        SemanticContentFingerprint, semantic_content_fingerprint,
        traced_content_fingerprints_for_source_range,
    },
    source_range_with_leading_code_marker,
};

#[derive(Clone)]
pub(super) struct SourceBackedTableCellArgument {
    pub(super) argument_range: Range<usize>,
    pub(super) value_range: Range<usize>,
    pub(super) value: String,
    pub(super) mode: TableCellContentMode,
}

pub(super) fn find_table_target(
    world: &dyn World,
    source: &Source,
    introspector: &dyn Introspector,
    start_offset: usize,
    end_offset: usize,
    trace_cache: &Mutex<HashMap<(FileId, usize, usize), Vec<SemanticContentFingerprint>>>,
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
            let figure = direct_figure_for_table(
                source,
                &figure_contents,
                table,
                &table_range,
                start_offset,
                end_offset,
            );
            let replacement_range = figure
                .as_ref()
                .map(|(range, _)| range.clone())
                .unwrap_or_else(|| table_range.clone());
            if !range_matches_selection(&replacement_range, start_offset, end_offset) {
                return None;
            }
            Some(TableTarget {
                table: table.clone(),
                source_call_span: table.span(),
                table_range,
                replacement_range,
                figure: figure.map(|(_, figure)| figure),
            })
        })
        .collect::<Vec<_>>();
    candidates.sort_by_key(|target| target.replacement_range.end - target.replacement_range.start);
    candidates.into_iter().next().or_else(|| {
        traced_table_wrapper_target(
            world,
            source,
            &table_contents,
            &figure_contents,
            start_offset,
            end_offset,
            trace_cache,
        )
    })
}

fn traced_table_wrapper_target(
    world: &dyn World,
    source: &Source,
    table_contents: &[Content],
    figure_contents: &[Content],
    start_offset: usize,
    end_offset: usize,
    trace_cache: &Mutex<HashMap<(FileId, usize, usize), Vec<SemanticContentFingerprint>>>,
) -> Option<TableTarget> {
    let calls = selected_function_calls(source, start_offset, end_offset);
    let mut owners = calls
        .into_iter()
        .filter(|call| {
            table_contents.iter().any(|content| {
                content.to_packed::<TableElem>().is_some_and(|table| {
                    source_backed_table_cell_arguments(world, source, table, call.span()).is_some()
                })
            })
        })
        .collect::<Vec<_>>();
    let owner_ranges = owners
        .iter()
        .map(document_target_source_range)
        .collect::<Vec<_>>();
    owners.retain(|owner| {
        let owner_range = document_target_source_range(owner);
        !owner_ranges.iter().any(|candidate_range| {
            *candidate_range != owner_range && range_contains_range(&owner_range, candidate_range)
        })
    });
    if owners.len() != 1 {
        return None;
    }
    let call = owners.pop()?;
    let range = document_target_source_range(&call);
    let cache_key = (source.id(), range.start, range.end);
    let cached = {
        let cache = trace_cache
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        cache.get(&cache_key).cloned()
    };
    let traced_fingerprints = cached.unwrap_or_else(|| {
        let fingerprints = traced_table_fingerprints(world, call.span());
        trace_cache
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(cache_key, fingerprints.clone());
        fingerprints
    });
    if traced_fingerprints.len() != 1 {
        return None;
    }
    let fingerprint = &traced_fingerprints[0];
    let table = table_contents.iter().find_map(|content| {
        (semantic_content_fingerprint(content) == *fingerprint)
            .then(|| content.to_packed::<TableElem>())
            .flatten()
            .filter(|table| {
                source_backed_table_cell_arguments(world, source, table, call.span()).is_some()
            })
    })?;
    let figure = direct_figure_for_table(
        source,
        figure_contents,
        &table,
        &range,
        start_offset,
        end_offset,
    );
    Some(TableTarget {
        table: table.clone(),
        source_call_span: call.span(),
        table_range: range.clone(),
        replacement_range: figure
            .as_ref()
            .map(|(range, _)| range.clone())
            .unwrap_or(range),
        figure: figure.map(|(_, figure)| figure),
    })
}

pub(super) fn source_backed_table_cell_arguments(
    world: &dyn World,
    source: &Source,
    table: &Packed<TableElem>,
    source_call_span: Span,
) -> Option<Vec<SourceBackedTableCellArgument>> {
    let Some(grid) = table.grid.as_ref() else {
        return None;
    };
    let table_node = source.find(source_call_span)?;
    let call = table_node.get().cast::<ast::FuncCall>()?;
    let positional_arguments = call
        .args()
        .items()
        .filter_map(|argument| match argument {
            ast::Arg::Pos(expression) => {
                let node = table_node.find(expression.span())?;
                let range = source_range_with_leading_code_marker(source.text(), node.range());
                let fingerprints = traced_content_fingerprints_for_source_range(
                    world,
                    source,
                    range.start,
                    range.end,
                )
                .unwrap_or_default();
                Some((node, range, fingerprints))
            }
            ast::Arg::Named(_) | ast::Arg::Spread(_) => None,
        })
        .collect::<Vec<_>>();
    let parent_cell_count = (0..grid.non_gutter_row_count())
        .flat_map(|y| (0..grid.non_gutter_column_count()).map(move |x| (x, y)))
        .filter(|&(x, y)| {
            let (grid_x, grid_y) = logical_grid_position(grid, x, y);
            grid.parent_cell_position(grid_x, grid_y)
                .is_some_and(|parent| parent.x == grid_x && parent.y == grid_y)
        })
        .count();
    if parent_cell_count == 0 || positional_arguments.len() < parent_cell_count {
        return None;
    }
    let mut source_cells = Vec::with_capacity(parent_cell_count);
    for y in 0..grid.non_gutter_row_count() {
        for x in 0..grid.non_gutter_column_count() {
            let (grid_x, grid_y) = logical_grid_position(grid, x, y);
            let Some(parent) = grid.parent_cell_position(grid_x, grid_y) else {
                return None;
            };
            if parent.x != grid_x || parent.y != grid_y {
                continue;
            }
            let Some(source_cell) = grid
                .cell(grid_x, grid_y)
                .and_then(|cell| cell.body.to_packed::<TableCell>())
            else {
                return None;
            };
            source_cells.push(source_cell);
        }
    }
    if source_cells.len() != parent_cell_count {
        return None;
    }

    let cell_candidates = source_cells
        .iter()
        .map(|source_cell| {
            let direct_node = direct_source_backed_table_cell_value_node(source, source_cell);
            let direct_range = direct_node
                .as_ref()
                .map(|node| source_range_with_leading_code_marker(source.text(), node.range()));
            let realized_fingerprint = semantic_content_fingerprint(&source_cell.body);
            let mut scored = positional_arguments
                .iter()
                .enumerate()
                .filter_map(|(index, (_, argument_range, fingerprints))| {
                    if direct_range
                        .as_ref()
                        .is_some_and(|range| range_contains_range(argument_range, range))
                    {
                        return Some((index, 0));
                    }
                    fingerprints
                        .iter()
                        .filter_map(|fingerprint| fingerprint.match_distance(&realized_fingerprint))
                        .min()
                        .map(|distance| (index, distance.saturating_add(1)))
                })
                .collect::<Vec<_>>();
            if let Some(best_score) = scored.iter().map(|(_, score)| *score).min() {
                scored.retain(|(_, score)| *score == best_score);
            }
            Some((
                direct_node,
                scored
                    .into_iter()
                    .map(|(index, _)| index)
                    .collect::<Vec<_>>(),
            ))
        })
        .collect::<Option<Vec<_>>>()?;
    let candidate_indexes = cell_candidates
        .iter()
        .map(|(_, candidates)| candidates.clone())
        .collect::<Vec<_>>();
    let assignment =
        unique_contiguous_argument_assignment(positional_arguments.len(), &candidate_indexes)
            .or_else(|| unique_monotonic_argument_assignment(&candidate_indexes))?;

    assignment
        .into_iter()
        .zip(cell_candidates)
        .map(|(argument_index, (direct_node, _))| {
            let (argument_node, argument_range, _) = &positional_arguments[argument_index];
            let value_node = direct_node
                .filter(|node| {
                    let range = source_range_with_leading_code_marker(source.text(), node.range());
                    range_contains_range(argument_range, &range)
                })
                .unwrap_or_else(|| argument_node.clone());
            let (value_range, value, mode) =
                source_backed_table_value_from_node(source, &value_node)?;
            Some(SourceBackedTableCellArgument {
                argument_range: argument_range.clone(),
                value_range,
                value,
                mode,
            })
        })
        .collect()
}

pub(super) fn source_backed_table_cell_value(
    source: &Source,
    source_cell: &Packed<TableCell>,
) -> Option<(Range<usize>, String, TableCellContentMode)> {
    let node = direct_source_backed_table_cell_value_node(source, source_cell)?;
    source_backed_table_value_from_node(source, &node)
}

fn direct_source_backed_table_cell_value_node<'a>(
    source: &'a Source,
    source_cell: &Packed<TableCell>,
) -> Option<LinkedNode<'a>> {
    if source_cell.span() != source_cell.body.span() {
        return explicit_table_cell_value_expression(source, source_cell);
    }
    nearest_positional_value_expression(source.find(source_cell.body.span())?)
}

fn source_backed_table_value_from_node(
    source: &Source,
    node: &LinkedNode<'_>,
) -> Option<(Range<usize>, String, TableCellContentMode)> {
    let expression = node.get().cast::<ast::Expr>()?;
    let expression_range = source_range_with_leading_code_marker(source.text(), node.range());
    let (value_range, value, mode) = match expression {
        ast::Expr::ContentBlock(_) => {
            let inner = node.range().start + 1..node.range().end.saturating_sub(1);
            let (range, value) = super::source_edit::trimmed_source_range(source.text(), inner);
            (range, value, TableCellContentMode::Markup)
        }
        ast::Expr::Equation(_) => {
            let (range, value) =
                super::source_edit::trimmed_source_range(source.text(), expression_range);
            (range, value, TableCellContentMode::Math)
        }
        _ => {
            let (range, value) =
                super::source_edit::trimmed_source_range(source.text(), expression_range);
            (range, value, TableCellContentMode::Script)
        }
    };
    Some((value_range, value, mode))
}

fn unique_monotonic_argument_assignment(candidates: &[Vec<usize>]) -> Option<Vec<usize>> {
    if candidates.iter().any(Vec::is_empty) {
        return None;
    }
    let mut earliest = Vec::with_capacity(candidates.len());
    let mut previous = None;
    for cell_candidates in candidates {
        let candidate = cell_candidates
            .iter()
            .copied()
            .find(|candidate| previous.is_none_or(|previous| *candidate > previous))?;
        earliest.push(candidate);
        previous = Some(candidate);
    }

    let mut latest = Vec::with_capacity(candidates.len());
    let mut next = None;
    for cell_candidates in candidates.iter().rev() {
        let candidate = cell_candidates
            .iter()
            .rev()
            .copied()
            .find(|candidate| next.is_none_or(|next| *candidate < next))?;
        latest.push(candidate);
        next = Some(candidate);
    }
    latest.reverse();
    (earliest == latest).then_some(earliest)
}

fn unique_contiguous_argument_assignment(
    argument_count: usize,
    candidates: &[Vec<usize>],
) -> Option<Vec<usize>> {
    if candidates.is_empty() || candidates.len() > argument_count {
        return None;
    }
    let mut starts = (0..=argument_count - candidates.len()).filter(|start| {
        candidates
            .iter()
            .enumerate()
            .all(|(cell_index, cell_candidates)| {
                cell_candidates.is_empty() || cell_candidates.contains(&(start + cell_index))
            })
    });
    let start = starts.next()?;
    starts
        .next()
        .is_none()
        .then(|| (start..start + candidates.len()).collect())
}

fn explicit_table_cell_value_expression<'a>(
    source: &'a Source,
    source_cell: &Packed<TableCell>,
) -> Option<LinkedNode<'a>> {
    let cell_node = source.find(source_cell.span())?;
    let call = cell_node.get().cast::<ast::FuncCall>()?;
    let mut positional = call.args().items().filter_map(|argument| match argument {
        ast::Arg::Pos(expression) => Some(expression),
        ast::Arg::Named(_) | ast::Arg::Spread(_) => None,
    });
    let value = positional.next()?;
    if positional.next().is_some() {
        return None;
    }
    cell_node.find(value.span())
}

fn nearest_positional_value_expression<'a>(mut node: LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    loop {
        if node.get().cast::<ast::Expr>().is_some()
            && node
                .parent()
                .is_some_and(|parent| parent.kind() == SyntaxKind::Args)
        {
            return Some(node);
        }
        node = node.parent()?.clone();
    }
}

fn selected_function_calls(
    source: &Source,
    start_offset: usize,
    end_offset: usize,
) -> Vec<LinkedNode<'_>> {
    let selection = start_offset..end_offset;
    let mut calls = Vec::new();
    collect_related_calls(&LinkedNode::new(source.root()), &selection, &mut calls);
    calls.sort_by_key(|call| document_target_source_range(call).len());
    calls
}

fn collect_related_calls<'a>(
    node: &LinkedNode<'a>,
    selection: &Range<usize>,
    calls: &mut Vec<LinkedNode<'a>>,
) {
    let range = document_target_source_range(node);
    let related = if selection.is_empty() {
        range.start <= selection.start && selection.start <= range.end
    } else {
        range_contains_range(&range, selection) || range_contains_range(selection, &range)
    };
    if !related {
        return;
    }
    if node.kind() == SyntaxKind::FuncCall {
        calls.push(node.clone());
    }
    for child in node.children() {
        collect_related_calls(&child, selection, calls);
    }
}

fn traced_table_fingerprints(
    world: &dyn World,
    span: typst::syntax::Span,
) -> Vec<SemanticContentFingerprint> {
    let mut fingerprints = Vec::new();
    for content in typst::trace::<typst_layout::PagedDocument>(world, span)
        .into_iter()
        .filter_map(|(value, _)| match value {
            Value::Content(content) => Some(content),
            _ => None,
        })
    {
        let mut traced_value_fingerprints = Vec::new();
        let _ = content.traverse(&mut |nested| -> ControlFlow<()> {
            if nested.to_packed::<TableElem>().is_some() {
                let fingerprint = semantic_content_fingerprint(&nested);
                if !fingerprint.is_empty() {
                    traced_value_fingerprints.push(fingerprint);
                }
            }
            ControlFlow::Continue(())
        });
        if traced_value_fingerprints.len() > 1 {
            return Vec::new();
        }
        for fingerprint in traced_value_fingerprints {
            if !fingerprints.contains(&fingerprint) {
                fingerprints.push(fingerprint);
            }
        }
    }
    fingerprints
}

fn direct_figure_for_table(
    source: &Source,
    figure_contents: &[Content],
    table: &Packed<TableElem>,
    body_source_range: &Range<usize>,
    selection_start: usize,
    selection_end: usize,
) -> Option<(Range<usize>, FigureTableTarget)> {
    let mut figures = figure_contents
        .iter()
        .filter_map(Content::to_packed::<FigureElem>)
        .filter_map(|figure| {
            if figure.span().id() != Some(source.id())
                || !figure
                    .body
                    .to_packed::<TableElem>()
                    .is_some_and(|body| body.span() == table.span())
            {
                return None;
            }
            let node = source.find(figure.span())?;
            let range = source_range_with_leading_code_marker(source.text(), node.range());
            (range_contains_range(&range, body_source_range)
                && range_matches_selection(&range, selection_start, selection_end))
            .then_some((range, figure))
        })
        .collect::<Vec<_>>();
    figures.sort_by_key(|(range, _)| range.len());
    let (range, figure) = figures.into_iter().next()?;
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

fn range_matches_selection(
    range: &Range<usize>,
    selection_start: usize,
    selection_end: usize,
) -> bool {
    if selection_start == selection_end {
        selection_start >= range.start && selection_start <= range.end
    } else {
        selection_start < range.end && selection_end > range.start
    }
}
