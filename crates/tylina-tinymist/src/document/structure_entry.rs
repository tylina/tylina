use std::ops::Range;

use typst::syntax::{LinkedNode, Source};

use super::inline_markup::document_inline_markups_for_node;
use super::target::{
    collapsed_source_range, document_target_boundary_node_for_deletion,
    document_target_source_range, document_text_entry_ranges_in_node,
    should_enter_document_structure_text, should_use_document_target_node,
};
use crate::{
    SourceMappingError,
    rendered::RenderedSourceCoverage,
    source::{nearest_char_boundary, source_ranges_touch},
    source_edit::source_edit_requires_text_input_planning,
    types::{DocumentTarget, DocumentTargetContext, DocumentTargetDirection, DocumentTargetKind},
};

pub(crate) fn document_structure_entry_target_for_context(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    candidate_offset: usize,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let selected_range = nearest_char_boundary(source.text(), context.selected_start_offset)
        ..nearest_char_boundary(source.text(), context.selected_end_offset);
    if selected_range.start >= selected_range.end {
        return document_empty_structure_entry_target_at_boundary(
            source,
            file_path,
            root,
            selected_range.start,
            context.direction,
        );
    }

    let Some(target_node) = document_target_node_for_source_range(root, &selected_range) else {
        return Ok(None);
    };
    let origin_range = document_target_context_origin_range(source.text(), context);
    let Some(entry_range) =
        document_text_entry_range_for_node(&target_node, context.direction, origin_range)
    else {
        if !document_text_entry_ranges_in_node(&target_node).is_empty() {
            return Ok(None);
        }

        let target_range = document_target_source_range(&target_node);
        let reaches_directional_boundary = match context.direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
                candidate_offset == target_range.start
            }
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
                candidate_offset == target_range.end
            }
        };
        if !reaches_directional_boundary {
            return Ok(None);
        }

        return super::target::document_target_for_semantic_node(
            source,
            file_path,
            rendered_coverage,
            &target_node,
            candidate_offset,
            true,
            false,
        );
    };
    let entry_offset = match context.direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => entry_range.end,
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => entry_range.start,
    };

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, entry_offset)?,
        text_edit_range: None,
        inline_markups: document_inline_markups_for_node(source, file_path, &target_node)?,
        open_ended: false,
        placeholder_anchor: entry_range.is_empty(),
        text_input_planning: source_edit_requires_text_input_planning(source, root, entry_offset),
    }))
}

fn document_empty_structure_entry_target_at_boundary(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    caret_offset: usize,
    direction: DocumentTargetDirection,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    if direction != DocumentTargetDirection::Left {
        return Ok(None);
    }

    let Some(target_node) =
        document_target_boundary_node_for_deletion(root, caret_offset, direction)
    else {
        return Ok(None);
    };
    let Some(entry_range) = document_text_entry_ranges_in_node(&target_node)
        .last()
        .cloned()
    else {
        return Ok(None);
    };
    if !entry_range.is_empty() {
        return Ok(None);
    }

    let entry_offset = entry_range.start;
    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, entry_offset)?,
        text_edit_range: None,
        inline_markups: document_inline_markups_for_node(source, file_path, &target_node)?,
        open_ended: false,
        placeholder_anchor: true,
        text_input_planning: source_edit_requires_text_input_planning(source, root, entry_offset),
    }))
}

fn document_target_node_for_source_range<'a>(
    node: &LinkedNode<'a>,
    selected_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    if should_use_document_target_node(node.kind()) {
        let range = document_target_source_range(node);
        if range.start == selected_range.start && range.end == selected_range.end {
            return Some(node.clone());
        }
    }

    for child in node.children() {
        if let Some(found) = document_target_node_for_source_range(&child, selected_range) {
            return Some(found);
        }
    }

    None
}

fn document_text_entry_range_for_node(
    node: &LinkedNode,
    direction: DocumentTargetDirection,
    origin_range: Option<Range<usize>>,
) -> Option<Range<usize>> {
    if !should_enter_document_structure_text(node.kind()) {
        return None;
    }

    let text_entries = document_text_entry_ranges_in_node(node);
    if let Some(origin_range) = origin_range {
        return match direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => text_entries
                .iter()
                .rev()
                .find(|leaf_range| {
                    leaf_range.end <= origin_range.start
                        && !source_ranges_touch(leaf_range, &origin_range)
                })
                .cloned(),
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => text_entries
                .iter()
                .find(|leaf_range| {
                    leaf_range.start >= origin_range.end
                        && !source_ranges_touch(leaf_range, &origin_range)
                })
                .cloned(),
        };
    }

    match direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => text_entries.last().cloned(),
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
            text_entries.first().cloned()
        }
    }
}

fn document_target_context_origin_range(
    source: &str,
    context: DocumentTargetContext,
) -> Option<Range<usize>> {
    let start = nearest_char_boundary(source, context.origin_start_offset?);
    let end = nearest_char_boundary(source, context.origin_end_offset?);
    Some(start.min(end)..start.max(end))
}
