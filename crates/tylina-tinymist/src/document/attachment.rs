use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind};

use crate::SourceMappingError;

use super::target_range::document_target_source_range;

pub(super) fn attached_document_source_head_before<'a>(
    node: &LinkedNode<'a>,
) -> Option<LinkedNode<'a>> {
    let mut candidate = node.prev_sibling()?;
    while candidate.kind() == SyntaxKind::ContentBlock {
        candidate = candidate.prev_sibling()?;
    }
    Some(candidate)
}

pub(crate) fn attached_label_source_owner_node<'a>(
    label: &LinkedNode<'a>,
) -> Option<LinkedNode<'a>> {
    if label.kind() != SyntaxKind::Label || label.parent_kind() != Some(SyntaxKind::Markup) {
        return None;
    }
    let mut owner = attached_document_source_head_before(label)?;
    while owner.kind() == SyntaxKind::Label {
        owner = attached_document_source_head_before(&owner)?;
    }
    Some(owner)
}

pub(crate) fn document_owner_core_range_for_attached_label_selection(
    source: &Source,
    selection: &Range<usize>,
) -> Option<Range<usize>> {
    if selection.is_empty() {
        return None;
    }
    let root = LinkedNode::new(source.root());
    let mut label = root
        .leaf_at(selection.end.saturating_sub(1), Side::After)
        .or_else(|| root.leaf_at(selection.end.saturating_sub(1), Side::Before))?;
    while label.kind() != SyntaxKind::Label {
        label = label.parent()?.clone();
    }

    let owner = attached_label_source_owner_node(&label)?;
    if document_target_source_range(&owner) != *selection {
        return None;
    }

    let mut first_label = label;
    while let Some(previous) = first_label.prev_sibling() {
        if previous.kind() != SyntaxKind::Label {
            break;
        }
        first_label = previous;
    }
    let core_end = first_label
        .prev_sibling_with_trivia()
        .filter(|previous| {
            previous.kind() == SyntaxKind::Space
                && selection.start <= previous.range().start
                && previous.range().end == first_label.range().start
        })
        .map_or(first_label.range().start, |previous| previous.range().start);
    (selection.start < core_end).then_some(selection.start..core_end)
}

pub(crate) fn source_without_attached_label_definitions(
    source: &Source,
    owner_range: &Range<usize>,
) -> Result<String, SourceMappingError> {
    let root = LinkedNode::new(source.root());
    let mut removals = Vec::new();
    collect_attached_label_removals(&root, owner_range, &mut removals);
    removals.sort_by_key(|removal| (removal.start, removal.end));
    removals.dedup();

    let mut output = String::with_capacity(owner_range.len());
    let mut cursor = owner_range.start;
    for removal in removals {
        if removal.start < cursor || owner_range.end < removal.end {
            continue;
        }
        output.push_str(
            source
                .text()
                .get(cursor..removal.start)
                .ok_or_else(|| SourceMappingError::new("document label range is invalid"))?,
        );
        cursor = removal.end;
    }
    output.push_str(
        source
            .text()
            .get(cursor..owner_range.end)
            .ok_or_else(|| SourceMappingError::new("document owner range is invalid"))?,
    );
    Ok(output)
}

pub(crate) fn attached_label_definitions_source(
    source: &Source,
    owner_range: &Range<usize>,
) -> Result<String, SourceMappingError> {
    let root = LinkedNode::new(source.root());
    let mut ranges = Vec::new();
    collect_attached_label_removals(&root, owner_range, &mut ranges);
    ranges.sort_by_key(|range| (range.start, range.end));
    ranges.dedup();
    let mut output = String::new();
    for range in ranges {
        if range.start < owner_range.start || owner_range.end < range.end {
            continue;
        }
        output.push_str(
            source
                .text()
                .get(range)
                .ok_or_else(|| SourceMappingError::new("document label range is invalid"))?,
        );
    }
    Ok(output)
}

fn collect_attached_label_removals(
    node: &LinkedNode<'_>,
    owner_range: &Range<usize>,
    removals: &mut Vec<Range<usize>>,
) {
    let node_range = node.range();
    if node_range.end <= owner_range.start || owner_range.end <= node_range.start {
        return;
    }
    if node.kind() == SyntaxKind::Label
        && owner_range.start <= node_range.start
        && node_range.end <= owner_range.end
        && attached_label_source_owner_node(node).is_some_and(|owner| {
            owner_range.start <= owner.range().start && owner.range().end <= owner_range.end
        })
    {
        let start = node
            .prev_sibling_with_trivia()
            .filter(|previous| {
                previous.kind() == SyntaxKind::Space
                    && owner_range.start <= previous.range().start
                    && previous.range().end == node_range.start
            })
            .map_or(node_range.start, |previous| previous.range().start);
        removals.push(start..node_range.end);
        return;
    }
    for child in node.children() {
        collect_attached_label_removals(&child, owner_range, removals);
    }
}
