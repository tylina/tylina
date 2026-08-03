use std::{
    fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

use tylina_tinymist::{
    CompiledMappingSnapshot, DocumentInlineMarkupKind, DocumentInlineMarkupMarkerProjection,
    DocumentLinkTarget, DocumentTargetContext, DocumentTargetDirection, DocumentTargetIntent,
    DocumentTargetKind, DocumentVisualNavigationGranularity, MemoryWorkspace, PageHit, PagePoint,
    RenderedCaretAffinity, RenderedPositionKind, RenderedSelectionBox,
    RenderedVisualNavigationOrigin, TinymistSourceMapper, TinymistSourceSession,
};

const MAIN_FILE: &str = "/workspace/main.typ";
const GREEN_SVG: &[u8] = br##"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#00ff00"/></svg>"##;

fn assert_caret_height_close_to(actual: f64, expected: f64) {
    assert!(
        (actual - expected).abs() < 0.01,
        "expected caret height {actual}pt to match text size {expected}pt",
    );
}

fn caret_hit_y(position: &PagePoint) -> f64 {
    position.y - position.height / 2.0
}

#[path = "source_mapping/caret.rs"]
mod caret;
#[path = "source_mapping/document_comments.rs"]
mod document_comments;
#[path = "source_mapping/document_empty_content_navigation.rs"]
mod document_empty_content_navigation;
#[path = "source_mapping/document_empty_marker_deletion.rs"]
mod document_empty_marker_deletion;
#[path = "source_mapping/document_inline_markup.rs"]
mod document_inline_markup;
#[path = "source_mapping/document_labels.rs"]
mod document_labels;
#[path = "source_mapping/document_links.rs"]
mod document_links;
#[path = "source_mapping/document_navigation.rs"]
mod document_navigation;
#[path = "source_mapping/document_open_ended.rs"]
mod document_open_ended;
#[path = "source_mapping/document_paragraph_deletion.rs"]
mod document_paragraph_deletion;
#[path = "source_mapping/document_paragraph_navigation.rs"]
mod document_paragraph_navigation;
#[path = "source_mapping/document_prefix.rs"]
mod document_prefix;
#[path = "source_mapping/document_targets.rs"]
mod document_targets;
#[path = "source_mapping/document_text_input.rs"]
mod document_text_input;
#[path = "source_mapping/nearest_hit.rs"]
mod nearest_hit;
#[path = "source_mapping/package_fixtures.rs"]
mod package_fixtures;
#[path = "source_mapping/rendered_occurrences.rs"]
mod rendered_occurrences;
#[path = "source_mapping/rendered_ranges.rs"]
mod rendered_ranges;
#[path = "source_mapping/semantic_generated_content.rs"]
mod semantic_generated_content;
#[path = "source_mapping/session.rs"]
mod session;
#[path = "source_mapping/visual_navigation.rs"]
mod visual_navigation;
