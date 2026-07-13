use std::ops::Range;

use tinymist_std::typst::TypstDocument;
use typst::syntax::{LinkedNode, Source, SyntaxKind};

use super::target::{
    document_target_kind_for_node_range, document_target_semantic_node_for_node,
    document_target_source_range,
};
use crate::{
    SourceMappingError,
    rendered::rendered_exact_selection_boxes_for_source_range,
    source::position_for_offset,
    types::{DocumentTargetKind, SourceRange},
};

pub(crate) fn document_prefix_range(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
) -> Result<SourceRange, SourceMappingError> {
    let root = LinkedNode::new(source.root());
    let end = first_visual_or_coarse_start(doc, source, &root).unwrap_or(source.text().len());

    Ok(SourceRange {
        file_path: file_path.to_owned(),
        start: position_for_offset(source, file_path, 0)?,
        end: position_for_offset(source, file_path, end)?,
    })
}

fn first_visual_or_coarse_start(
    doc: &TypstDocument,
    source: &Source,
    node: &LinkedNode,
) -> Option<usize> {
    for child in node.children() {
        if let Some(semantic_node) = document_target_semantic_node_for_node(&child) {
            let range = document_target_source_range(&semantic_node);
            match document_target_kind_for_node_range(doc, source, &semantic_node, &range) {
                DocumentTargetKind::InvisibleSource => continue,
                DocumentTargetKind::VisibleStructure | DocumentTargetKind::ProviderCoarse => {
                    return Some(range.start);
                }
                DocumentTargetKind::Text => {}
            }
        }

        if child.kind() == SyntaxKind::Hash || child.kind().is_trivia() {
            continue;
        }

        let range = child.range();
        if source_range_has_exact_rendered_output(doc, source, &range) {
            return Some(range.start);
        }

        if let Some(start) = first_visual_or_coarse_start(doc, source, &child) {
            return Some(start);
        }
    }

    None
}

fn source_range_has_exact_rendered_output(
    doc: &TypstDocument,
    source: &Source,
    range: &Range<usize>,
) -> bool {
    !rendered_exact_selection_boxes_for_source_range(doc, source, range.start, range.end).is_empty()
}
