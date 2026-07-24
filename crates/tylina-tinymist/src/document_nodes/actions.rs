use typst::syntax::{LinkedNode, Source};

use crate::{
    DocumentNodeHierarchyDirection, DocumentNodeKind, DocumentNodeMovePosition, SourceCommandKind,
    SourceCommandPlan, SourceMappingError, prepare_source_command,
};

use super::{BuiltNode, NodeContainerKind, NodeTreeBuilder, document_tree_identity, edits};

pub fn prepare_document_node_move(
    source_text: &str,
    file_path: &str,
    source_revision: usize,
    node_id: &str,
    target_id: &str,
    position: DocumentNodeMovePosition,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    if node_id == target_id {
        return Ok(None);
    }
    let nodes = build_nodes(source_text, file_path, source_revision)?;
    let scopes = edits::move_scopes(&nodes);
    if position == DocumentNodeMovePosition::Inside {
        let Some(node) = find_built_node(&nodes, node_id) else {
            return Ok(None);
        };
        let Some(target) = find_built_node(&nodes, target_id) else {
            return Ok(None);
        };
        if !node.movable
            || node.container_kind == NodeContainerKind::ListBody
            || is_list_item(node.kind)
            || target.kind != DocumentNodeKind::Content
            || (node.range.start < target.range.end && target.range.start < node.range.end)
        {
            return Ok(None);
        }
        let Some(siblings) = scopes
            .values()
            .find(|siblings| siblings.iter().any(|candidate| candidate.id == node_id))
        else {
            return Ok(None);
        };
        let Some(node_index) = siblings
            .iter()
            .position(|candidate| candidate.id == node_id)
        else {
            return Ok(None);
        };
        return edits::create_reparent_plan(source_text, siblings, node_index, target);
    }
    let Some((_, siblings)) = scopes.iter().find(|(_, siblings)| {
        siblings.iter().any(|node| node.id == node_id)
            && siblings.iter().any(|node| node.id == target_id)
    }) else {
        return Ok(None);
    };
    let Some(from_index) = siblings.iter().position(|node| node.id == node_id) else {
        return Ok(None);
    };
    let Some(target_index) = siblings.iter().position(|node| node.id == target_id) else {
        return Ok(None);
    };
    if !siblings[from_index].movable || !siblings[target_index].movable {
        return Ok(None);
    }

    edits::create_move_plan(source_text, siblings, from_index, target_index, position)
}

pub fn prepare_document_node_duplicate(
    source_text: &str,
    file_path: &str,
    source_revision: usize,
    node_id: &str,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let nodes = build_nodes(source_text, file_path, source_revision)?;
    let scopes = edits::move_scopes(&nodes);
    let Some(siblings) = scopes
        .values()
        .find(|siblings| siblings.iter().any(|node| node.id == node_id))
    else {
        return Ok(None);
    };
    let Some(node_index) = siblings.iter().position(|node| node.id == node_id) else {
        return Ok(None);
    };
    if !siblings[node_index].duplicable {
        return Ok(None);
    }

    edits::create_duplicate_plan(source_text, siblings, node_index)
}

pub fn prepare_document_node_hierarchy_change(
    source_text: &str,
    file_path: &str,
    source_revision: usize,
    node_id: &str,
    direction: DocumentNodeHierarchyDirection,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let nodes = build_nodes(source_text, file_path, source_revision)?;
    let scopes = edits::move_scopes(&nodes);
    let Some(siblings) = scopes
        .values()
        .find(|siblings| siblings.iter().any(|node| node.id == node_id))
    else {
        return Ok(None);
    };
    let Some(node_index) = siblings.iter().position(|node| node.id == node_id) else {
        return Ok(None);
    };
    let node = siblings[node_index];
    if !node.movable || !is_list_item(node.kind) {
        return Ok(None);
    }
    let command = match direction {
        DocumentNodeHierarchyDirection::Indent => {
            let Some(previous) = node_index
                .checked_sub(1)
                .and_then(|index| siblings.get(index))
            else {
                return Ok(None);
            };
            if !previous.movable || !is_list_item(previous.kind) {
                return Ok(None);
            }
            SourceCommandKind::IndentList
        }
        DocumentNodeHierarchyDirection::Outdent => {
            let Some(parent_id) = node.parent_id.as_deref() else {
                return Ok(None);
            };
            let Some(parent) = find_built_node(&nodes, parent_id) else {
                return Ok(None);
            };
            if !is_list_item(parent.kind) {
                return Ok(None);
            }
            SourceCommandKind::OutdentList
        }
    };
    prepare_source_command(source_text, node.range.start, node.range.end, command)
}

fn build_nodes(
    source_text: &str,
    file_path: &str,
    source_revision: usize,
) -> Result<Vec<BuiltNode>, SourceMappingError> {
    let parsed = Source::detached(source_text);
    let root = LinkedNode::new(parsed.root());
    let builder = NodeTreeBuilder {
        source: &parsed,
        file_path,
        source_revision,
        root_identity: document_tree_identity(file_path, source_revision),
    };
    builder.build_markup_nodes(
        &root,
        None,
        &builder.root_identity,
        &builder.root_identity,
        NodeContainerKind::Root,
    )
}

fn find_built_node<'a>(nodes: &'a [BuiltNode], id: &str) -> Option<&'a BuiltNode> {
    nodes.iter().find_map(|node| {
        (node.id == id)
            .then_some(node)
            .or_else(|| find_built_node(&node.children, id))
    })
}

fn is_list_item(kind: DocumentNodeKind) -> bool {
    matches!(
        kind,
        DocumentNodeKind::BulletItem | DocumentNodeKind::NumberedItem | DocumentNodeKind::TermItem
    )
}
