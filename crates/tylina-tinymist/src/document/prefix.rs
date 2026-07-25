use typst::syntax::{LinkedNode, Source, SyntaxKind};

use super::{
    target::{document_target_semantic_node_for_node, document_target_source_range},
    target_visibility::document_target_kind_for_node_range,
};
use crate::{
    SourceMappingError,
    rendered::RenderedSourceCoverage,
    source::position_for_offset,
    types::{DocumentTargetKind, SourceRange},
};

pub(crate) fn document_prefix_range(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
) -> Result<SourceRange, SourceMappingError> {
    let root = LinkedNode::new(source.root());
    let end = first_visual_or_coarse_start(source, &root, rendered_coverage)
        .unwrap_or(source.text().len());

    Ok(SourceRange {
        file_path: file_path.to_owned(),
        start: position_for_offset(source, file_path, 0)?,
        end: position_for_offset(source, file_path, end)?,
    })
}

fn first_visual_or_coarse_start(
    source: &Source,
    node: &LinkedNode,
    rendered_coverage: &RenderedSourceCoverage,
) -> Option<usize> {
    for child in node.children() {
        if let Some(semantic_node) = document_target_semantic_node_for_node(&child) {
            let range = document_target_source_range(&semantic_node);
            match document_target_kind_for_node_range(&semantic_node, &range, rendered_coverage) {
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
        if rendered_coverage.has_exact_output(&range) {
            return Some(range.start);
        }

        if let Some(start) = first_visual_or_coarse_start(source, &child, rendered_coverage) {
            return Some(start);
        }
    }

    None
}
