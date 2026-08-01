mod bounds;
mod caret;
mod coverage;
mod hit;
mod link;
mod raw;
mod selection;
mod semantic;
mod tagged;
mod vertical;

pub(crate) use bounds::{RenderedBounds, RenderedClip};
pub(crate) use caret::{
    collect_font_families_for_source_offset, has_exact_rendered_text_caret_for_source_offset,
    probe_frame_for_source_offset, rendered_caret_positions_for_source_offset, text_caret_bottom_y,
};
pub(crate) use coverage::RenderedSourceCoverage;
pub(crate) use hit::{exact_source_span_offsets, nearest_source_span_offsets};
pub(crate) use link::document_link_target_at_point;
pub(crate) use raw::{
    has_rendered_block_raw_blank_caret_for_source_offset, nearest_rendered_block_raw_line_caret,
    rendered_block_raw_adjacent_line,
};
pub(crate) use selection::{
    find_source_range_bounds_in_frame, rendered_selection_boxes_for_source_range,
    selection_ladder_ranges_for_source_range,
};
pub(crate) use semantic::{SemanticSourceIndex, traced_content_fingerprints_for_source_range};
pub(crate) use tagged::{
    SemanticContentFingerprint, TaggedDocumentIndex, semantic_content_fingerprint,
    tagged_content_fingerprints_at_point, tagged_region_bounds_for_source_range_in_frame,
    tagged_region_bounds_for_source_range_in_page, tagged_source_span_offset_at_point,
};
pub(crate) use vertical::{rendered_text_path_stays_on_adjacent_rows, visual_navigation_hit};
