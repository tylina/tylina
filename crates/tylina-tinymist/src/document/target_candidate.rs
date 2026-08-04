use typst::syntax::{LinkedNode, Side, SyntaxKind};

use super::target::should_use_document_target_node;
use crate::source::{source_range_contains_cursor, source_range_contains_cursor_or_end};

pub(crate) fn document_target_leaf_at<'a>(
    root: &'a LinkedNode<'a>,
    cursor: usize,
) -> Option<LinkedNode<'a>> {
    document_target_leaf_candidates_at(root, cursor)
        .into_iter()
        .next()
}

pub(crate) fn document_target_leaf_candidates_at<'a>(
    root: &'a LinkedNode<'a>,
    cursor: usize,
) -> Vec<LinkedNode<'a>> {
    let mut candidates = Vec::with_capacity(3);
    push_unique_candidate(
        &mut candidates,
        root.leaf_at(cursor, Side::Before).filter(|node| {
            node.range().end == cursor
                && matches!(
                    node.kind(),
                    SyntaxKind::Text | SyntaxKind::MathText | SyntaxKind::Link
                )
        }),
        cursor,
    );
    push_unique_candidate(
        &mut candidates,
        root.leaf_at(cursor, Side::After)
            .filter(|node| source_range_contains_cursor(&node.range(), cursor)),
        cursor,
    );
    push_unique_candidate(
        &mut candidates,
        root.leaf_at(cursor, Side::Before)
            .filter(|node| source_range_contains_cursor_or_end(&node.range(), cursor)),
        cursor,
    );
    candidates
}

fn push_unique_candidate<'a>(
    candidates: &mut Vec<LinkedNode<'a>>,
    leaf: Option<LinkedNode<'a>>,
    cursor: usize,
) {
    let Some(leaf) = leaf.and_then(|leaf| normalize_candidate_leaf(leaf, cursor)) else {
        return;
    };
    if candidates
        .iter()
        .any(|candidate| candidate.kind() == leaf.kind() && candidate.range() == leaf.range())
    {
        return;
    }
    candidates.push(leaf);
}

fn normalize_candidate_leaf<'a>(leaf: LinkedNode<'a>, cursor: usize) -> Option<LinkedNode<'a>> {
    let leaf = if leaf.kind().is_trivia()
        && !should_use_document_target_node(leaf.kind())
        && leaf.range().start == cursor
    {
        leaf.prev_leaf().unwrap_or(leaf)
    } else {
        leaf
    };

    if leaf.kind() == SyntaxKind::Hash {
        leaf.next_leaf()
    } else {
        Some(leaf)
    }
}
