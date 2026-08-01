use std::ops::Range;

use typst::syntax::{LinkedNode, SyntaxKind};

pub(super) fn is_open_ended_document_target_node(node: &LinkedNode) -> bool {
    if matches!(
        node.kind(),
        SyntaxKind::Ident | SyntaxKind::FieldAccess | SyntaxKind::Ref
    ) {
        return true;
    }

    let range = document_target_core_source_range(node);
    node.children().any(|child| {
        document_target_core_source_range(&child) == range
            && is_open_ended_document_target_node(&child)
    })
}

pub(crate) fn document_target_source_range(node: &LinkedNode) -> Range<usize> {
    let mut range = document_target_core_source_range(node);
    if is_open_ended_document_target_node(node) {
        extend_open_ended_document_target_semicolon(node, &mut range);
    }
    range
}

pub(crate) fn document_reusable_call_source_range(node: &LinkedNode) -> Range<usize> {
    let mut range = source_range_with_preceding_hash_leaf(node);
    extend_attached_content_blocks(node, &mut range);
    range
}

pub(super) fn document_target_core_source_range(node: &LinkedNode) -> Range<usize> {
    let mut range = source_range_with_preceding_hash_leaf(node);
    extend_document_target_suffix_range(node, &mut range);
    range
}

fn source_range_with_preceding_hash_leaf(node: &LinkedNode) -> Range<usize> {
    let range = node.range();
    let Some(left_leaf) = node.leftmost_leaf() else {
        return range;
    };
    let Some(previous_leaf) = left_leaf.prev_leaf() else {
        return range;
    };
    if previous_leaf.kind() == SyntaxKind::Hash && previous_leaf.range().end == range.start {
        previous_leaf.range().start..range.end
    } else {
        range
    }
}

fn extend_open_ended_document_target_semicolon(node: &LinkedNode, range: &mut Range<usize>) {
    let Some(right_leaf) = node.rightmost_leaf() else {
        return;
    };
    let Some(next_leaf) = right_leaf.next_leaf() else {
        return;
    };
    if next_leaf.kind() == SyntaxKind::Semicolon && next_leaf.range().start == range.end {
        range.end = next_leaf.range().end;
    }
}

fn extend_document_target_suffix_range(node: &LinkedNode, range: &mut Range<usize>) {
    let current = extend_attached_content_blocks(node, range);

    if node.parent_kind() != Some(SyntaxKind::Markup) {
        return;
    }

    let mut current = current;
    while let Some(next) = current.next_sibling() {
        if next.kind().is_trivia() {
            current = next;
            continue;
        }

        if next.kind() == SyntaxKind::Label {
            range.end = next.range().end;
            current = next;
            continue;
        }

        break;
    }
}

fn extend_attached_content_blocks<'a>(
    node: &LinkedNode<'a>,
    range: &mut Range<usize>,
) -> LinkedNode<'a> {
    let mut current = node.clone();
    while let Some(next) = current.next_sibling() {
        if next.kind().is_trivia() {
            current = next;
            continue;
        }
        if next.kind() != SyntaxKind::ContentBlock {
            break;
        }
        range.end = next.range().end;
        current = next;
    }
    current
}
