use std::{ops::Range, path::Path};

use typst::syntax::{LinkedNode, SyntaxKind};

use super::target_range::{document_target_core_source_range, is_open_ended_document_target_node};
use crate::{
    CompiledMappingSnapshot, SourceMappingError,
    rendered::RenderedSourceCoverage,
    types::{DocumentTarget, DocumentTargetKind},
};

impl CompiledMappingSnapshot {
    pub(crate) fn promote_semantically_rendered_document_target(
        &self,
        mut target: DocumentTarget,
    ) -> Result<DocumentTarget, SourceMappingError> {
        if matches!(
            target.kind,
            DocumentTargetKind::Text | DocumentTargetKind::VisibleStructure
        ) {
            return Ok(target);
        }

        let world = self.artifact.world();
        let source = world
            .source_by_path(Path::new(&target.range.file_path))
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(document) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };
        let document_index = self.tagged_document_index(&document);
        let target_range = target.range.start.offset..target.range.end.offset;
        if target.kind == DocumentTargetKind::ProviderCoarse
            && document_index.has_direct_output_for_source_range(&source, &target_range)
        {
            target.kind = DocumentTargetKind::VisibleStructure;
            return Ok(target);
        }
        let fingerprints = self.semantic_content_fingerprints_for_source_range(
            &source,
            target.range.start.offset,
            target.range.end.offset,
        );
        if document_index.has_semantic_output_for(&fingerprints) {
            target.kind = DocumentTargetKind::VisibleStructure;
        }

        Ok(target)
    }
}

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
