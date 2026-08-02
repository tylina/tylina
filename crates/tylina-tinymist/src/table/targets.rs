use std::{collections::HashMap, ops::ControlFlow, ops::Range, sync::Mutex};

use typst::{
    World,
    foundations::{Content, NativeElement, Packed, StyleChain, Value},
    introspection::Introspector,
    model::{FigureElem, TableCell, TableElem},
    syntax::{FileId, LinkedNode, Source, SyntaxKind},
};

use super::{FigureCaptionTarget, FigureTableTarget, TableTarget, logical_grid_position};
use crate::{
    document::document_target_source_range,
    range_contains_range,
    rendered::{SemanticContentFingerprint, semantic_content_fingerprint},
    source_range_with_leading_code_marker,
};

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
            let range = document_target_source_range(call);
            table_contents.iter().any(|content| {
                content
                    .to_packed::<TableElem>()
                    .is_some_and(|table| compiled_table_cells_belong_to_call(source, table, &range))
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
            .filter(|table| compiled_table_cells_belong_to_call(source, table, &range))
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

fn compiled_table_cells_belong_to_call(
    source: &Source,
    table: &Packed<TableElem>,
    call_range: &Range<usize>,
) -> bool {
    let Some(grid) = table.grid.as_ref() else {
        return false;
    };
    let mut source_cell_count = 0;
    for y in 0..grid.non_gutter_row_count() {
        for x in 0..grid.non_gutter_column_count() {
            let (grid_x, grid_y) = logical_grid_position(grid, x, y);
            let Some(parent) = grid.parent_cell_position(grid_x, grid_y) else {
                return false;
            };
            if parent.x != grid_x || parent.y != grid_y {
                continue;
            }
            let Some(source_cell) = grid
                .cell(grid_x, grid_y)
                .and_then(|cell| cell.body.to_packed::<TableCell>())
            else {
                return false;
            };
            let Some(node) = source.find(source_cell.body.span()) else {
                return false;
            };
            let cell_range = source_range_with_leading_code_marker(source.text(), node.range());
            if !range_contains_range(call_range, &cell_range) {
                return false;
            }
            source_cell_count += 1;
        }
    }
    source_cell_count > 0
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
