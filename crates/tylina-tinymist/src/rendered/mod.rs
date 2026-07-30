mod caret;
mod coverage;
mod hit;
mod link;
mod selection;
mod vertical;

pub(crate) use caret::{
    collect_font_families_for_source_offset, has_exact_rendered_text_caret_for_source_offset,
    probe_frame_for_source_offset, rendered_caret_positions_for_source_offset, text_caret_bottom_y,
};
pub(crate) use coverage::RenderedSourceCoverage;
pub(crate) use hit::nearest_source_span_offsets;
pub(crate) use link::document_link_target_at_point;
pub(crate) use selection::{
    find_source_range_bounds_in_frame, rendered_selection_boxes_for_source_range,
    selection_ladder_ranges_for_source_range,
};
pub(crate) use vertical::{adjacent_visual_line_hit, rendered_text_path_stays_on_adjacent_rows};
