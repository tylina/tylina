use std::ops::Range;

use tinymist_std::typst::TypstDocument;
use typst::syntax::{LinkedNode, Source};

use super::{
    inline_markup::document_inline_markups_for_node,
    target::{
        collapsed_source_range, document_target_for_semantic_node,
        document_target_semantic_node_for_node, document_target_source_range,
    },
};
use crate::{
    SourceMappingError,
    rendered::{RenderedSourceCoverage, has_exact_rendered_text_caret_for_source_offset},
    source_edit::source_edit_requires_text_input_planning,
    types::{DocumentTarget, DocumentTargetDirection, DocumentTargetKind},
};

pub(crate) fn document_text_selection_target(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    text_leaf: &LinkedNode,
    proposed_range: &Range<usize>,
    candidate_offset: usize,
    direction: DocumentTargetDirection,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let text_range = text_leaf.range();
    let has_direct_text_caret =
        has_exact_rendered_text_caret_for_source_offset(doc, source, candidate_offset);
    if !has_direct_text_caret
        && let Some(target_node) = document_target_semantic_node_for_node(text_leaf)
    {
        let target_range = document_target_source_range(&target_node);
        if proposed_range.start < target_range.start || target_range.end < proposed_range.end {
            return document_target_for_semantic_node(
                source,
                file_path,
                rendered_coverage,
                &target_node,
                candidate_offset,
                true,
                false,
            );
        }
    }

    let offset = if text_range.start <= candidate_offset && candidate_offset <= text_range.end {
        candidate_offset.clamp(text_range.start, text_range.end)
    } else {
        match direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => text_range.end,
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => text_range.start,
        }
    };
    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, offset)?,
        text_edit_range: None,
        inline_markups: document_inline_markups_for_node(source, file_path, text_leaf)?,
        open_ended: false,
        placeholder_anchor: false,
        text_input_planning: source_edit_requires_text_input_planning(source, root, offset),
    }))
}
