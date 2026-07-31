use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind};

use crate::{
    SourceMappingError,
    source::{position_for_offset, source_line_bounds},
    types::{
        DocumentTarget, DocumentTargetContext, DocumentTargetDirection, DocumentTargetKind,
        SourceRange,
    },
};

pub(crate) fn document_empty_marker_deletion_target(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    caret_offset: usize,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    if context.selected_start_offset != context.selected_end_offset
        || context.direction != DocumentTargetDirection::Left
    {
        return Ok(None);
    }

    let Some(range) = find_empty_marker_range_at_caret(source.text(), root, caret_offset) else {
        return Ok(None);
    };
    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: SourceRange {
            file_path: file_path.to_owned(),
            start: position_for_offset(source, file_path, range.start)?,
            end: position_for_offset(source, file_path, range.end)?,
        },
        text_edit_range: None,
        inline_markups: Vec::new(),
        open_ended: false,
        placeholder_anchor: false,
        text_input_planning: false,
    }))
}

fn find_empty_marker_range_at_caret(
    source: &str,
    root: &LinkedNode,
    caret_offset: usize,
) -> Option<Range<usize>> {
    let before = root.leaf_at(caret_offset, Side::Before);
    if let Some(range) = before
        .as_ref()
        .and_then(|leaf| empty_marker_range_from_leaf(source, leaf, caret_offset, before.as_ref()))
    {
        return Some(range);
    }
    if let Some(range) = before
        .as_ref()
        .filter(|leaf| leaf.kind() == SyntaxKind::Space)
        .and_then(LinkedNode::prev_leaf)
        .as_ref()
        .and_then(|leaf| empty_marker_range_from_leaf(source, leaf, caret_offset, before.as_ref()))
    {
        return Some(range);
    }
    root.leaf_at(caret_offset, Side::After)
        .as_ref()
        .and_then(|leaf| empty_marker_range_from_leaf(source, leaf, caret_offset, before.as_ref()))
}

fn empty_marker_range_from_leaf(
    source: &str,
    leaf: &LinkedNode,
    caret_offset: usize,
    trailing_leaf: Option<&LinkedNode>,
) -> Option<Range<usize>> {
    let mut current = Some(leaf.clone());
    while let Some(node) = current {
        if let Some(range) = empty_marker_range_for_node(source, &node, caret_offset, trailing_leaf)
        {
            return Some(range);
        }
        current = node.parent().cloned();
    }
    None
}

fn empty_marker_range_for_node(
    source: &str,
    node: &LinkedNode,
    caret_offset: usize,
    trailing_leaf: Option<&LinkedNode>,
) -> Option<Range<usize>> {
    let expected_markup_count = match node.kind() {
        SyntaxKind::Heading | SyntaxKind::ListItem | SyntaxKind::EnumItem => 1,
        SyntaxKind::TermItem => 2,
        _ => return None,
    };
    // The semantic node proves the structure. Only real Space leaves belong to
    // an empty slot; comments are trivia to Typst's parser but remain user content.
    let mut markup_count = 0;
    for body in node
        .children()
        .filter(|child| child.kind() == SyntaxKind::Markup)
    {
        markup_count += 1;
        if body
            .children()
            .any(|child| child.kind() != SyntaxKind::Space)
        {
            return None;
        }
    }
    if markup_count != expected_markup_count {
        return None;
    }

    let range = node.range();
    let (line_start, line_end) = source_line_bounds(source, caret_offset);
    if range.start < line_start || caret_offset > line_end {
        return None;
    }

    if node.kind() == SyntaxKind::TermItem {
        let owns_caret = node
            .children()
            .find(|child| child.kind() == SyntaxKind::Colon)
            .is_some_and(|colon| colon.range().start == caret_offset)
            || range.end == caret_offset;
        return owns_caret.then_some(range);
    }

    let owns_trailing_slot = range.end == caret_offset
        || trailing_leaf.is_some_and(|trivia| {
            let trivia_range = trivia.range();
            trivia.kind() == SyntaxKind::Space
                && trivia_range.start == range.end
                && trivia_range.start < caret_offset
                && caret_offset <= trivia_range.end
        });
    owns_trailing_slot.then_some(range.start..caret_offset)
}
