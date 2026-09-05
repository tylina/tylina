mod deletion;
pub(crate) use deletion::document_deletion_target_for_context;
mod attachment;
mod empty_marker;
mod hit_target;
mod inline_markup;
mod navigation_placeholder;
mod paragraph;
mod paragraph_break;
mod prefix;
mod raw_navigation;
mod structure_entry;
mod target;
mod target_candidate;
mod target_range;
mod target_resolution;
mod target_visibility;
mod term;
mod text_selection;
mod text_slot;
mod visual_navigation;

pub(crate) use attachment::{
    attached_label_definitions_source, attached_label_source_owner_node,
    document_owner_core_range_for_attached_label_selection,
    source_without_attached_label_definitions,
};
pub(crate) use inline_markup::{
    DocumentInlineMarkupSyntaxRanges, document_inline_markup_navigation_boundary_target,
    document_inline_markup_ranges, document_inline_markup_target_for_context,
    document_inline_markup_text_entry_target_at_offset, document_inline_markups_for_node,
};
pub(crate) use navigation_placeholder::document_navigation_placeholder_target_for_context;
pub(crate) use navigation_placeholder::document_structure_horizontal_exit_offset;
pub(crate) use navigation_placeholder::document_structure_vertical_exit_offset;
pub(crate) use paragraph::{document_paragraph_range_for_node, is_document_content_markup};
pub(crate) use paragraph_break::document_vertical_navigation_offset;
pub(crate) use prefix::document_prefix_range;
pub(crate) use raw_navigation::document_block_raw_horizontal_navigation_offset;
pub(crate) use structure_entry::document_structure_entry_target_for_context;
pub(crate) use target::{
    block_equation_target_range_for_node, collapsed_source_range,
    document_open_ended_navigation_boundary_target_for_context,
    document_point_target_for_source_offset, document_point_target_for_source_range,
    document_selection_target_for_context, document_target_for_semantic_node,
    document_target_semantic_node_for_node, document_target_source_range,
    label_attach_target_node_before_offset, non_text_document_target_range_for_node,
};
pub(crate) use target_candidate::{document_target_leaf_at, document_target_leaf_candidates_at};
pub(crate) use target_range::document_reusable_call_source_range;
pub(crate) use visual_navigation::document_visual_text_path_is_transparent;
