use std::ops::Range;

use typst::syntax::{LinkedNode, Source, SyntaxKind, ast};

use super::target::{
    collapsed_source_range, document_target_for_semantic_node, document_target_source_range,
};
use crate::{
    SourceMappingError,
    rendered::RenderedSourceCoverage,
    source::{
        nearest_char_boundary, next_char_boundary, position_for_offset, previous_char_boundary,
    },
    source_edit::source_edit_requires_text_input_planning,
    types::{
        DocumentPairedTarget, DocumentPairedTargetKind, DocumentTarget, DocumentTargetContext,
        DocumentTargetDirection, DocumentTargetKind, SourceRange,
    },
};

pub(crate) fn document_paired_target_for_node(
    source: &Source,
    file_path: &str,
    node: &LinkedNode,
) -> Result<Option<DocumentPairedTarget>, SourceMappingError> {
    let Some((kind, content_range)) = document_paired_kind_and_content_range(node) else {
        return Ok(None);
    };
    let mut root = node.clone();
    while let Some(parent) = root.parent().cloned() {
        root = parent;
    }

    Ok(Some(DocumentPairedTarget {
        kind,
        content_range: SourceRange {
            file_path: file_path.to_owned(),
            start: position_for_offset(source, file_path, content_range.start)?,
            end: position_for_offset(source, file_path, content_range.end)?,
        },
        exit_text_input_planning: source_edit_requires_text_input_planning(
            source,
            &root,
            node.range().end,
        ),
    }))
}

pub(crate) fn document_paired_deletion_boundary_target(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    caret_offset: usize,
    direction: crate::types::DocumentTargetDirection,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let Some(target_node) = document_paired_target_node_at_deletion_boundary(
        root,
        source.text(),
        caret_offset,
        direction,
    ) else {
        return Ok(None);
    };

    document_target_for_semantic_node(
        source,
        file_path,
        rendered_coverage,
        &target_node,
        caret_offset,
        true,
        false,
    )
}

fn document_paired_target_node_at_deletion_boundary<'a>(
    node: &LinkedNode<'a>,
    source: &str,
    caret_offset: usize,
    direction: DocumentTargetDirection,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) = document_paired_target_node_at_deletion_boundary(
            &child,
            source,
            caret_offset,
            direction,
        ) {
            return Some(target);
        }
    }

    let (_, content_range) = document_paired_kind_and_content_range(node)?;
    let is_protected_delimiter_boundary = match direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
            caret_offset == content_range.start
        }
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
            caret_offset == content_range.end
        }
    };
    let would_empty_content = match direction {
        DocumentTargetDirection::Left => {
            caret_offset == content_range.end
                && previous_char_boundary(source, caret_offset) == content_range.start
        }
        DocumentTargetDirection::Right => {
            caret_offset == content_range.start
                && next_char_boundary(source, caret_offset) == content_range.end
        }
        DocumentTargetDirection::Up | DocumentTargetDirection::Down => false,
    };

    (is_protected_delimiter_boundary || would_empty_content).then(|| node.clone())
}

pub(crate) fn document_paired_navigation_boundary_target(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    candidate_offset: usize,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    if context.selected_start_offset != context.selected_end_offset {
        return Ok(None);
    }
    let caret_offset = nearest_char_boundary(source.text(), context.selected_start_offset);
    let candidate_offset = nearest_char_boundary(source.text(), candidate_offset);
    let Some(target_node) =
        document_paired_target_node_at_content_boundary(root, caret_offset, context.direction)
    else {
        return Ok(None);
    };
    let pair_range = document_target_source_range(&target_node);
    let crosses_delimiter = match context.direction {
        crate::types::DocumentTargetDirection::Left | crate::types::DocumentTargetDirection::Up => {
            candidate_offset == pair_range.start
        }
        crate::types::DocumentTargetDirection::Right
        | crate::types::DocumentTargetDirection::Down => candidate_offset == pair_range.end,
    };
    if !crosses_delimiter {
        return Ok(None);
    }

    document_target_for_semantic_node(
        source,
        file_path,
        rendered_coverage,
        &target_node,
        candidate_offset,
        true,
        false,
    )
}

pub(crate) fn document_paired_target_for_context(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let selected_range = nearest_char_boundary(source.text(), context.selected_start_offset)
        ..nearest_char_boundary(source.text(), context.selected_end_offset);
    let target_node = if selected_range.is_empty() {
        document_paired_target_node_at_content_boundary(root, selected_range.end, context.direction)
    } else {
        document_paired_target_node_for_selection(root, &selected_range)
    };
    let Some(target_node) = target_node else {
        return Ok(None);
    };

    document_target_for_semantic_node(
        source,
        file_path,
        rendered_coverage,
        &target_node,
        selected_range.start,
        true,
        false,
    )
}

pub(crate) fn document_paired_selection_target(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    current_range: &Range<usize>,
    proposed_range: &Range<usize>,
    candidate_offset: usize,
    direction: DocumentTargetDirection,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    if let Some(target_node) =
        document_paired_target_node_crossed_by_selection(root, current_range, proposed_range)
    {
        return document_target_for_semantic_node(
            source,
            file_path,
            rendered_coverage,
            &target_node,
            candidate_offset,
            true,
            false,
        );
    }

    let Some(boundary) = document_paired_boundary_removed_by_selection(
        root,
        current_range,
        proposed_range,
        direction,
    ) else {
        return Ok(None);
    };
    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, boundary)?,
        paired: None,
        open_ended: false,
        text_input_planning: false,
    }))
}

pub(crate) fn document_paired_text_entry_target_at_offset(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    source_offset: usize,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let Some(target_node) = document_paired_text_entry_node_at_offset(root, source_offset) else {
        return Ok(None);
    };
    let Some((_, content_range)) = document_paired_kind_and_content_range(&target_node) else {
        return Ok(None);
    };
    if content_range.is_empty() {
        return Ok(None);
    }

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, content_range.end)?,
        paired: None,
        open_ended: false,
        text_input_planning: false,
    }))
}

fn document_paired_kind_and_content_range(
    node: &LinkedNode,
) -> Option<(DocumentPairedTargetKind, Range<usize>)> {
    let (kind, delimiter_kind) = match node.kind() {
        SyntaxKind::Strong => (DocumentPairedTargetKind::Strong, SyntaxKind::Star),
        SyntaxKind::Emph => (DocumentPairedTargetKind::Emph, SyntaxKind::Underscore),
        SyntaxKind::Raw if node.cast::<ast::Raw>().is_some_and(|raw| !raw.block()) => {
            (DocumentPairedTargetKind::Raw, SyntaxKind::RawDelim)
        }
        _ => return None,
    };
    let opening = node.leftmost_leaf()?;
    let closing = node.rightmost_leaf()?;
    if opening.kind() != delimiter_kind
        || closing.kind() != delimiter_kind
        || opening.range().end > closing.range().start
    {
        return None;
    }

    Some((kind, opening.range().end..closing.range().start))
}

fn document_paired_target_node_for_selection<'a>(
    node: &LinkedNode<'a>,
    selected_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) = document_paired_target_node_for_selection(&child, selected_range) {
            return Some(target);
        }
    }

    let (_, content_range) = document_paired_kind_and_content_range(node)?;
    let target_range = document_target_source_range(node);
    if &target_range == selected_range || &content_range == selected_range {
        return Some(node.clone());
    }

    None
}

fn document_paired_target_node_at_content_boundary<'a>(
    node: &LinkedNode<'a>,
    caret_offset: usize,
    direction: crate::types::DocumentTargetDirection,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) =
            document_paired_target_node_at_content_boundary(&child, caret_offset, direction)
        {
            return Some(target);
        }
    }

    let (_, content_range) = document_paired_kind_and_content_range(node)?;
    let is_boundary = match direction {
        crate::types::DocumentTargetDirection::Left | crate::types::DocumentTargetDirection::Up => {
            caret_offset == content_range.start
        }
        crate::types::DocumentTargetDirection::Right
        | crate::types::DocumentTargetDirection::Down => caret_offset == content_range.end,
    };
    is_boundary.then(|| node.clone())
}

fn document_paired_target_node_crossed_by_selection<'a>(
    node: &LinkedNode<'a>,
    current_range: &Range<usize>,
    proposed_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) =
            document_paired_target_node_crossed_by_selection(&child, current_range, proposed_range)
        {
            return Some(target);
        }
    }

    let (_, content_range) = document_paired_kind_and_content_range(node)?;
    let pair_range = document_target_source_range(node);
    let current_contains_pair =
        current_range.start <= pair_range.start && pair_range.end <= current_range.end;
    let overlaps_pair =
        proposed_range.start < pair_range.end && pair_range.start < proposed_range.end;
    let stays_inside_content =
        content_range.start <= proposed_range.start && proposed_range.end <= content_range.end;
    if !current_contains_pair && overlaps_pair && !stays_inside_content {
        return Some(node.clone());
    }

    None
}

fn document_paired_boundary_removed_by_selection(
    node: &LinkedNode,
    current_range: &Range<usize>,
    proposed_range: &Range<usize>,
    direction: DocumentTargetDirection,
) -> Option<usize> {
    for child in node.children() {
        if let Some(boundary) = document_paired_boundary_removed_by_selection(
            &child,
            current_range,
            proposed_range,
            direction,
        ) {
            return Some(boundary);
        }
    }

    document_paired_kind_and_content_range(node)?;
    let pair_range = document_target_source_range(node);
    let current_contains_pair =
        current_range.start <= pair_range.start && pair_range.end <= current_range.end;
    let proposed_contains_pair =
        proposed_range.start <= pair_range.start && pair_range.end <= proposed_range.end;
    let proposed_overlaps_pair =
        proposed_range.start < pair_range.end && pair_range.start < proposed_range.end;
    if current_contains_pair && !proposed_contains_pair && proposed_overlaps_pair {
        return Some(match direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => pair_range.start,
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => pair_range.end,
        });
    }

    None
}

fn document_paired_text_entry_node_at_offset<'a>(
    node: &LinkedNode<'a>,
    source_offset: usize,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) = document_paired_text_entry_node_at_offset(&child, source_offset) {
            return Some(target);
        }
    }

    document_paired_kind_and_content_range(node)?;
    if document_target_source_range(node).end == source_offset {
        return Some(node.clone());
    }

    None
}
