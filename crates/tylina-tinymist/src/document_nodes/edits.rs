use std::collections::BTreeMap;

use crate::{
    DocumentNodeKind, DocumentNodeMovePosition, SourceCommandEdit, SourceCommandPlan,
    SourceMappingError,
};

use super::{BuiltNode, NodeContainerKind};

pub(super) fn move_scopes(nodes: &[BuiltNode]) -> BTreeMap<String, Vec<&BuiltNode>> {
    let mut scopes = BTreeMap::new();
    collect_move_scopes(nodes, &mut scopes);
    scopes
}

fn collect_move_scopes<'a>(
    nodes: &'a [BuiltNode],
    scopes: &mut BTreeMap<String, Vec<&'a BuiltNode>>,
) {
    for node in nodes {
        scopes
            .entry(node.move_scope.clone())
            .or_default()
            .push(node);
        collect_move_scopes(&node.children, scopes);
    }
    for siblings in scopes.values_mut() {
        siblings.sort_by_key(|node| node.range.start);
    }
}

pub(super) fn create_move_plan(
    source: &str,
    siblings: &[&BuiltNode],
    from_index: usize,
    target_index: usize,
    position: DocumentNodeMovePosition,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let mut order = (0..siblings.len()).collect::<Vec<_>>();
    let moved_index = order.remove(from_index);
    let target_in_remainder = order
        .iter()
        .position(|index| *index == target_index)
        .ok_or_else(|| {
            SourceMappingError::new("document node move target disappeared from its sibling scope")
        })?;
    let insertion_index = match position {
        DocumentNodeMovePosition::Before => target_in_remainder,
        DocumentNodeMovePosition::After => target_in_remainder + 1,
    };
    order.insert(insertion_index, moved_index);
    if order.iter().copied().eq(0..siblings.len()) {
        return Ok(None);
    }

    let changed_start = order
        .iter()
        .zip(0..order.len())
        .position(|(actual, expected)| *actual != expected)
        .unwrap_or(0);
    let changed_end = order
        .iter()
        .zip(0..order.len())
        .rposition(|(actual, expected)| *actual != expected)
        .unwrap_or(changed_start);
    let affected = &siblings[changed_start..=changed_end];
    let edit_start = affected[0].range.start;
    let edit_end = affected.last().unwrap().range.end;
    let gaps = affected
        .windows(2)
        .map(|pair| source.get(pair[0].range.end..pair[1].range.start))
        .collect::<Option<Vec<_>>>()
        .ok_or_else(|| SourceMappingError::new("document node sibling ranges overlap"))?;
    let reordered = &order[changed_start..=changed_end];
    let mut replacement = String::new();
    let mut moved_selection = None;
    for (slot, original_index) in reordered.iter().copied().enumerate() {
        let node = siblings[original_index];
        let node_source = source
            .get(node.range.clone())
            .ok_or_else(|| SourceMappingError::new("document node range is invalid"))?;
        let start = edit_start + replacement.len();
        replacement.push_str(node_source);
        if original_index == from_index {
            moved_selection = Some(start..start + node_source.len());
        }
        if let Some(gap) = gaps.get(slot) {
            replacement.push_str(gap);
        }
    }
    let moved_selection = moved_selection.ok_or_else(|| {
        SourceMappingError::new("document node move did not retain the moved node")
    })?;
    Ok(Some(SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: edit_start,
            end_offset: edit_end,
            replacement,
        }],
        selection_start_offset: moved_selection.start,
        selection_end_offset: moved_selection.end,
    }))
}

pub(super) fn create_duplicate_plan(
    source: &str,
    siblings: &[&BuiltNode],
    node_index: usize,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let node = siblings[node_index];
    let node_source = source
        .get(node.range.clone())
        .ok_or_else(|| SourceMappingError::new("document node range is invalid"))?;
    let separator = if let Some(next) = siblings.get(node_index + 1) {
        source.get(node.range.end..next.range.start)
    } else if node_index > 0 {
        source.get(siblings[node_index - 1].range.end..node.range.start)
    } else {
        None
    }
    .filter(|separator| !separator.is_empty())
    .map(str::to_owned)
    .or_else(|| default_duplicate_separator(source, node));
    let Some(separator) = separator else {
        return Ok(None);
    };
    let selection_start = node.range.end + separator.len();
    let selection_end = selection_start + node_source.len();

    Ok(Some(SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: node.range.end,
            end_offset: node.range.end,
            replacement: format!("{separator}{node_source}"),
        }],
        selection_start_offset: selection_start,
        selection_end_offset: selection_end,
    }))
}

fn default_duplicate_separator(source: &str, node: &BuiltNode) -> Option<String> {
    if node.container_kind == NodeContainerKind::ListBody {
        return None;
    }
    let line_break = if source.as_bytes().windows(2).any(|pair| pair == b"\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let line_break_count = if matches!(
        node.kind,
        DocumentNodeKind::BulletItem | DocumentNodeKind::NumberedItem | DocumentNodeKind::TermItem
    ) {
        1
    } else {
        2
    };
    Some(line_break.repeat(line_break_count))
}
