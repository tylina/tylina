use std::ops::Range;

use typst::syntax::{LinkedNode, SyntaxKind};

use super::target_range::{document_target_core_source_range, is_open_ended_document_target_node};
use crate::{rendered::RenderedSourceCoverage, types::DocumentTargetKind};

pub(crate) fn document_target_kind_for_node_range(
    target_node: &LinkedNode,
    range: &Range<usize>,
    rendered_coverage: &RenderedSourceCoverage,
) -> DocumentTargetKind {
    if is_intrinsically_invisible_document_target_node(target_node) {
        return DocumentTargetKind::InvisibleSource;
    }

    let render_range = if is_open_ended_document_target_node(target_node) {
        document_target_core_source_range(target_node)
    } else {
        range.clone()
    };
    if rendered_coverage.has_exact_output(&render_range) {
        return DocumentTargetKind::VisibleStructure;
    }

    if has_attached_document_content_block(target_node) {
        return DocumentTargetKind::VisibleStructure;
    }

    if target_node.kind() == SyntaxKind::Raw {
        return DocumentTargetKind::ProviderCoarse;
    }

    if rendered_coverage.has_containing_output(&render_range) {
        DocumentTargetKind::ProviderCoarse
    } else {
        DocumentTargetKind::InvisibleSource
    }
}

fn has_attached_document_content_block(target_node: &LinkedNode) -> bool {
    if contains_document_content_block(target_node) {
        return true;
    }

    let mut current = target_node.clone();
    while let Some(next) = current.next_sibling() {
        if next.kind().is_trivia() {
            current = next;
            continue;
        }

        return next.kind() == SyntaxKind::ContentBlock;
    }

    false
}

fn contains_document_content_block(node: &LinkedNode) -> bool {
    node.kind() == SyntaxKind::ContentBlock
        || node
            .children()
            .any(|child| contains_document_content_block(&child))
}

fn is_intrinsically_invisible_document_target_node(node: &LinkedNode) -> bool {
    matches!(
        node.kind(),
        SyntaxKind::LetBinding
            | SyntaxKind::SetRule
            | SyntaxKind::ShowRule
            | SyntaxKind::ModuleImport
            | SyntaxKind::ModuleInclude
            | SyntaxKind::LineComment
            | SyntaxKind::BlockComment
    )
}
