use std::ops::Range;

use tinymist_std::typst::TypstDocument;
use typst::syntax::{LinkedNode, Source, SyntaxKind};

use super::target::{
    collapsed_source_range, document_target_for_semantic_node, document_target_source_range,
};
use crate::{
    SourceMappingError,
    source::{nearest_char_boundary, position_for_offset},
    types::{
        DocumentPairedTarget, DocumentPairedTargetKind, DocumentTarget, DocumentTargetContext,
        DocumentTargetKind, SourceRange,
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

    Ok(Some(DocumentPairedTarget {
        kind,
        content_range: SourceRange {
            file_path: file_path.to_owned(),
            start: position_for_offset(source, file_path, content_range.start)?,
            end: position_for_offset(source, file_path, content_range.end)?,
        },
    }))
}

pub(crate) fn document_empty_paired_deletion_target(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    root: &LinkedNode,
    caret_offset: usize,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let collapsed_caret = caret_offset..caret_offset;
    let Some(target_node) = document_paired_target_node_for_selection(root, &collapsed_caret)
    else {
        return Ok(None);
    };
    if !document_paired_kind_and_content_range(&target_node)
        .is_some_and(|(_, content_range)| content_range.is_empty())
    {
        return Ok(None);
    }

    document_target_for_semantic_node(
        source,
        file_path,
        doc,
        &target_node,
        caret_offset,
        true,
        false,
    )
}

pub(crate) fn document_paired_target_for_context(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    root: &LinkedNode,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let selected_range = nearest_char_boundary(source.text(), context.selected_start_offset)
        ..nearest_char_boundary(source.text(), context.selected_end_offset);
    let Some(target_node) = document_paired_target_node_for_selection(root, &selected_range) else {
        return Ok(None);
    };

    document_target_for_semantic_node(
        source,
        file_path,
        doc,
        &target_node,
        selected_range.start,
        true,
        false,
    )
}

pub(crate) fn document_paired_selection_target(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    root: &LinkedNode,
    selected_range: &Range<usize>,
    candidate_offset: usize,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let Some(target_node) = document_paired_target_node_crossed_by_selection(root, selected_range)
    else {
        return Ok(None);
    };

    document_target_for_semantic_node(
        source,
        file_path,
        doc,
        &target_node,
        candidate_offset,
        true,
        false,
    )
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
    let Some((kind, content_range)) = document_paired_kind_and_content_range(&target_node) else {
        return Ok(None);
    };
    if kind == DocumentPairedTargetKind::Raw || content_range.is_empty() {
        return Ok(None);
    }

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, content_range.end)?,
        paired: None,
    }))
}

pub(crate) fn document_atomic_paired_target_at_offset(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    root: &LinkedNode,
    source_offset: usize,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let Some(target_node) = document_raw_target_node_at_offset(root, source_offset) else {
        return Ok(None);
    };

    document_target_for_semantic_node(
        source,
        file_path,
        doc,
        &target_node,
        source_offset,
        true,
        false,
    )
}

fn document_paired_kind_and_content_range(
    node: &LinkedNode,
) -> Option<(DocumentPairedTargetKind, Range<usize>)> {
    let (kind, delimiter_kind) = match node.kind() {
        SyntaxKind::Strong => (DocumentPairedTargetKind::Strong, SyntaxKind::Star),
        SyntaxKind::Emph => (DocumentPairedTargetKind::Emph, SyntaxKind::Underscore),
        SyntaxKind::Raw => (DocumentPairedTargetKind::Raw, SyntaxKind::RawDelim),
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

fn document_paired_target_node_crossed_by_selection<'a>(
    node: &LinkedNode<'a>,
    selected_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) =
            document_paired_target_node_crossed_by_selection(&child, selected_range)
        {
            return Some(target);
        }
    }

    let (_, content_range) = document_paired_kind_and_content_range(node)?;
    let pair_range = document_target_source_range(node);
    let overlaps_pair =
        selected_range.start < pair_range.end && pair_range.start < selected_range.end;
    let stays_inside_content =
        content_range.start <= selected_range.start && selected_range.end <= content_range.end;
    if overlaps_pair && !stays_inside_content {
        return Some(node.clone());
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

    let (kind, _) = document_paired_kind_and_content_range(node)?;
    if kind != DocumentPairedTargetKind::Raw
        && document_target_source_range(node).end == source_offset
    {
        return Some(node.clone());
    }

    None
}

fn document_raw_target_node_at_offset<'a>(
    node: &LinkedNode<'a>,
    source_offset: usize,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) = document_raw_target_node_at_offset(&child, source_offset) {
            return Some(target);
        }
    }

    let (kind, _) = document_paired_kind_and_content_range(node)?;
    let range = document_target_source_range(node);
    if kind == DocumentPairedTargetKind::Raw
        && range.start <= source_offset
        && source_offset <= range.end
    {
        return Some(node.clone());
    }

    None
}
