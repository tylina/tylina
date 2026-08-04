use std::ops::Range;

use tinymist_std::typst::TypstDocument;
use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast, is_newline};

use super::{
    collapsed_source_range, document_inline_markups_for_node,
    document_target_semantic_node_for_node, document_target_source_range,
};
use crate::{
    SourceMappingError,
    rendered::has_exact_rendered_text_caret_for_source_offset,
    source::{
        nearest_char_boundary, normalize_source_range, previous_char_boundary,
        source_range_contains_cursor, source_range_contains_cursor_or_end,
    },
    source_edit::source_edit_requires_text_input_planning,
    types::{DocumentTarget, DocumentTargetContext, DocumentTargetKind},
};

pub(crate) fn document_structure_vertical_exit_offset(
    source: &Source,
    root: &LinkedNode,
    candidate_offset: usize,
    context: DocumentTargetContext,
) -> Option<usize> {
    if context.intent.is_some()
        || !matches!(
            context.direction,
            crate::types::DocumentTargetDirection::Up | crate::types::DocumentTargetDirection::Down
        )
    {
        return None;
    }

    let candidate_offset = nearest_char_boundary(source.text(), candidate_offset);
    let exit_range = document_vertical_exit_structure_range(source, root, context)?;
    let exits_structure_range = match context.direction {
        crate::types::DocumentTargetDirection::Up => candidate_offset < exit_range.start,
        crate::types::DocumentTargetDirection::Down => candidate_offset >= exit_range.end,
        crate::types::DocumentTargetDirection::Left
        | crate::types::DocumentTargetDirection::Right => false,
    };
    if !exits_structure_range {
        return None;
    }

    document_navigation_spacing_exit_offset(source, root, candidate_offset, context.direction)
}

pub(crate) fn document_structure_horizontal_exit_offset(
    source: &Source,
    root: &LinkedNode,
    candidate_offset: usize,
    context: DocumentTargetContext,
) -> Option<usize> {
    if context.intent.is_some()
        || !matches!(
            context.direction,
            crate::types::DocumentTargetDirection::Left
                | crate::types::DocumentTargetDirection::Right
        )
    {
        return None;
    }

    let selected_range = normalize_source_range(
        context.selected_start_offset,
        context.selected_end_offset,
        source.text().len(),
    );
    let origin_start = nearest_char_boundary(source.text(), context.origin_start_offset?);
    let origin_end = nearest_char_boundary(source.text(), context.origin_end_offset?);
    let origin_range = origin_start.min(origin_end)..origin_start.max(origin_end);
    let exit_range = if !selected_range.is_empty() {
        (selected_range.start < origin_range.start && origin_range.end < selected_range.end)
            .then_some(selected_range)?
    } else {
        if !origin_range.is_empty() {
            return None;
        }
        [Side::Before, Side::After]
            .into_iter()
            .filter_map(|side| root.leaf_at(origin_start, side))
            .filter_map(|leaf| document_target_semantic_node_for_node(&leaf))
            .map(|node| document_target_source_range(&node))
            .filter(|range| match context.direction {
                crate::types::DocumentTargetDirection::Left => {
                    range.start <= origin_start && origin_start < range.end
                }
                crate::types::DocumentTargetDirection::Right => {
                    range.start < origin_start && origin_start <= range.end
                }
                crate::types::DocumentTargetDirection::Up
                | crate::types::DocumentTargetDirection::Down => false,
            })
            .min_by_key(Range::len)?
    };
    let candidate_offset = nearest_char_boundary(source.text(), candidate_offset);
    let exits_structure_range = match context.direction {
        crate::types::DocumentTargetDirection::Left => candidate_offset < exit_range.start,
        crate::types::DocumentTargetDirection::Right => candidate_offset >= exit_range.end,
        crate::types::DocumentTargetDirection::Up | crate::types::DocumentTargetDirection::Down => {
            false
        }
    };
    if !exits_structure_range {
        return None;
    }

    document_navigation_spacing_exit_offset(source, root, candidate_offset, context.direction)
}

fn document_vertical_exit_structure_range(
    source: &Source,
    root: &LinkedNode,
    context: DocumentTargetContext,
) -> Option<Range<usize>> {
    let selected_range = normalize_source_range(
        context.selected_start_offset,
        context.selected_end_offset,
        source.text().len(),
    );
    let origin_start = nearest_char_boundary(source.text(), context.origin_start_offset?);
    let origin_end = nearest_char_boundary(source.text(), context.origin_end_offset?);
    let origin_range = origin_start.min(origin_end)..origin_start.max(origin_end);

    if !selected_range.is_empty() {
        return (selected_range.start < origin_range.start
            && origin_range.end < selected_range.end)
            .then_some(selected_range);
    }
    if !origin_range.is_empty() {
        return None;
    }

    [Side::Before, Side::After]
        .into_iter()
        .filter_map(|side| root.leaf_at(origin_range.start, side))
        .filter_map(|leaf| document_target_semantic_node_for_node(&leaf))
        .map(|node| document_target_source_range(&node))
        .filter(|range| range.start < origin_range.start && origin_range.start < range.end)
        .min_by_key(Range::len)
}

fn document_navigation_spacing_exit_offset(
    source: &Source,
    root: &LinkedNode,
    candidate_offset: usize,
    direction: crate::types::DocumentTargetDirection,
) -> Option<usize> {
    let mut leaf = root
        .leaf_at(candidate_offset, Side::After)
        .filter(|node| source_range_contains_cursor(&node.range(), candidate_offset))
        .or_else(|| root.leaf_at(candidate_offset, Side::Before))?;
    if !is_navigation_spacing(leaf.kind()) || !source.text()[leaf.range()].chars().any(is_newline) {
        return None;
    }

    loop {
        leaf = match direction {
            crate::types::DocumentTargetDirection::Left
            | crate::types::DocumentTargetDirection::Up => leaf.prev_leaf()?,
            crate::types::DocumentTargetDirection::Right
            | crate::types::DocumentTargetDirection::Down => leaf.next_leaf()?,
        };
        if !is_navigation_spacing(leaf.kind()) {
            return Some(match direction {
                crate::types::DocumentTargetDirection::Left
                | crate::types::DocumentTargetDirection::Up => {
                    previous_char_boundary(source.text(), leaf.range().end)
                }
                crate::types::DocumentTargetDirection::Right
                | crate::types::DocumentTargetDirection::Down => leaf.range().start,
            });
        }
    }
}

pub(crate) fn document_navigation_placeholder_target_for_context(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    root: &LinkedNode,
    source_offset: usize,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    if context.intent.is_some() {
        return Ok(None);
    }

    let source_offset = nearest_char_boundary(source.text(), source_offset);
    let selected_range = normalize_source_range(
        context.selected_start_offset,
        context.selected_end_offset,
        source.text().len(),
    );
    if selected_range.is_empty() && selected_range.start == source_offset {
        return Ok(None);
    }
    if has_exact_rendered_text_caret_for_source_offset(doc, source, source_offset)
        || !is_document_navigation_placeholder_position(root, source_offset, context.direction)
    {
        return Ok(None);
    }

    let inline_markups = root
        .leaf_at(source_offset, Side::After)
        .or_else(|| root.leaf_at(source_offset, Side::Before))
        .map(|leaf| document_inline_markups_for_node(source, file_path, &leaf))
        .transpose()?
        .unwrap_or_default();
    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, source_offset)?,
        text_edit_range: None,
        inline_markups,
        open_ended: false,
        placeholder_anchor: true,
        text_input_planning: source_edit_requires_text_input_planning(source, root, source_offset),
    }))
}

fn is_document_navigation_placeholder_position(
    root: &LinkedNode,
    offset: usize,
    direction: crate::types::DocumentTargetDirection,
) -> bool {
    for side in [Side::Before, Side::After] {
        let Some(leaf) = root.leaf_at(offset, side) else {
            continue;
        };
        if matches!(
            leaf.kind(),
            SyntaxKind::Space | SyntaxKind::Parbreak | SyntaxKind::Linebreak
        ) && source_range_contains_cursor_or_end(&leaf.range(), offset)
        {
            return true;
        }
        if matches!(
            direction,
            crate::types::DocumentTargetDirection::Up | crate::types::DocumentTargetDirection::Down
        ) && leaf.kind() == SyntaxKind::RawDelim
            && source_range_contains_cursor_or_end(&leaf.range(), offset)
            && leaf
                .parent()
                .and_then(|parent| parent.get().cast::<ast::Raw>())
                .is_some_and(|raw| raw.block())
        {
            return true;
        }
        let Some(target_node) = document_target_semantic_node_for_node(&leaf) else {
            continue;
        };
        let target_range = document_target_source_range(&target_node);
        if offset == target_range.start || offset == target_range.end {
            return true;
        }
    }
    false
}

fn is_navigation_spacing(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        SyntaxKind::Space | SyntaxKind::Parbreak | SyntaxKind::Linebreak
    )
}
