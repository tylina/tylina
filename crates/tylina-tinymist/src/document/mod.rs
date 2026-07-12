mod target;

pub(crate) use target::{
    block_equation_target_range_for_node, collapsed_source_range,
    document_deletion_target_for_context, document_navigation_boundary_target_for_context,
    document_selection_target_for_context, document_structure_entry_target_for_context,
    document_target_for_semantic_node, document_target_leaf_at,
    document_target_semantic_node_for_node, label_attach_target_node_before_offset,
    non_text_document_target_range_for_node,
};
