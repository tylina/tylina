use std::ops::Range;

use typst::syntax::{LinkedNode, Side, SyntaxKind};

use super::target::document_target_source_range;
use crate::source::source_range_contains_cursor_or_end;

pub(crate) fn is_document_selection_within_text_leaf(
    root: &LinkedNode,
    candidate_offset: usize,
    proposed_range: &Range<usize>,
) -> bool {
    [Side::Before, Side::After]
        .into_iter()
        .filter_map(|side| root.leaf_at(candidate_offset, side))
        .any(|leaf| {
            matches!(
                leaf.kind(),
                SyntaxKind::Text | SyntaxKind::MathText | SyntaxKind::Link
            ) && leaf.range().start <= proposed_range.start
                && proposed_range.end <= leaf.range().end
        })
}

pub(crate) fn is_visible_text_slot_without_rendered_caret(
    source_text: &str,
    target_node: &LinkedNode,
    source_offset: usize,
) -> bool {
    let target_range = document_target_source_range(target_node);
    if !source_range_contains_cursor_or_end(&target_range, source_offset) {
        return false;
    }

    let Some(before_leaf) = target_node.leaf_at(source_offset, Side::Before) else {
        return false;
    };

    if is_text_slot_leaf_inside_range(&before_leaf, &target_range)
        && source_range_contains_cursor_or_end(&before_leaf.range(), source_offset)
    {
        return true;
    }

    if is_content_block_whitespace_leaf(&before_leaf, &target_range, source_offset) {
        return true;
    }

    if is_same_line_text_slot_space(source_text, &before_leaf, &target_range, source_offset) {
        return true;
    }

    target_node
        .leaf_at(source_offset, Side::After)
        .is_some_and(|after_leaf| {
            is_same_line_text_slot_space(source_text, &after_leaf, &target_range, source_offset)
                || is_content_block_whitespace_leaf(&after_leaf, &target_range, source_offset)
        })
}

fn is_content_block_whitespace_leaf(
    leaf: &LinkedNode,
    target_range: &Range<usize>,
    source_offset: usize,
) -> bool {
    if !matches!(leaf.kind(), SyntaxKind::Space | SyntaxKind::Parbreak)
        || !source_range_contains_cursor_or_end(&leaf.range(), source_offset)
    {
        return false;
    }

    let mut current = leaf.parent().cloned();
    while let Some(node) = current {
        let range = node.range();
        if range.start < target_range.start || target_range.end < range.end {
            return false;
        }
        if node.kind() == SyntaxKind::ContentBlock {
            return range.start < source_offset && source_offset < range.end;
        }
        current = node.parent().cloned();
    }

    false
}

fn is_same_line_text_slot_space(
    source_text: &str,
    leaf: &LinkedNode,
    target_range: &Range<usize>,
    source_offset: usize,
) -> bool {
    if leaf.kind() != SyntaxKind::Space
        || !source_range_contains_cursor_or_end(&leaf.range(), source_offset)
    {
        return false;
    }

    let space_range = leaf.range();
    if source_text
        .get(space_range.start..space_range.end)
        .is_none_or(|text| text.contains('\n'))
    {
        return false;
    }

    leaf.prev_leaf()
        .is_some_and(|previous_leaf| is_text_slot_leaf_inside_range(&previous_leaf, target_range))
        || leaf
            .next_leaf()
            .is_some_and(|next_leaf| is_text_slot_leaf_inside_range(&next_leaf, target_range))
}

fn is_text_slot_leaf_inside_range(leaf: &LinkedNode, range: &Range<usize>) -> bool {
    matches!(
        leaf.kind(),
        SyntaxKind::Text | SyntaxKind::Link | SyntaxKind::RawTrimmed
    ) && range.start <= leaf.range().start
        && leaf.range().end <= range.end
}
