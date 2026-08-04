use std::path::Path;

use typst::syntax::{LinkedNode, SyntaxKind};

use super::target::should_enter_document_structure_text;
use super::{
    collapsed_source_range, document_block_raw_horizontal_navigation_offset,
    document_deletion_target_for_context, document_inline_markup_navigation_boundary_target,
    document_inline_markup_target_for_context, document_inline_markup_text_entry_target_at_offset,
    document_inline_markups_for_node, document_navigation_placeholder_target_for_context,
    document_open_ended_navigation_boundary_target_for_context,
    document_point_target_for_source_offset, document_selection_target_for_context,
    document_structure_entry_target_for_context, document_structure_horizontal_exit_offset,
    document_structure_vertical_exit_offset, document_target_for_semantic_node,
    document_target_leaf_at, document_target_leaf_candidates_at,
    document_target_semantic_node_for_node, document_target_source_range,
    document_vertical_navigation_offset,
};
use crate::{
    CompiledMappingSnapshot, SourceMappingError,
    rendered::{
        has_exact_rendered_text_caret_for_source_offset,
        has_rendered_block_raw_blank_caret_for_source_offset,
    },
    source::nearest_char_boundary,
    source_edit,
    types::{
        DocumentTarget, DocumentTargetContext, DocumentTargetDirection, DocumentTargetIntent,
        DocumentTargetKind,
    },
};

impl CompiledMappingSnapshot {
    pub fn document_target_for_source_offset_with_context(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
        context: Option<DocumentTargetContext>,
    ) -> Result<Option<DocumentTarget>, SourceMappingError> {
        let Some(target) = self.resolve_document_target_for_source_offset_with_context(
            file_path,
            source_offset,
            context,
        )?
        else {
            return Ok(None);
        };

        self.promote_semantically_rendered_document_target(target)
            .map(Some)
    }

    fn resolve_document_target_for_source_offset_with_context(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
        context: Option<DocumentTargetContext>,
    ) -> Result<Option<DocumentTarget>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };
        let file_path = self.path_for_id(source.id())?;
        let source_offset = nearest_char_boundary(source.text(), source_offset);
        let root = LinkedNode::new(source.root());
        let rendered_coverage = self.rendered_source_coverage(&doc, &source);
        if let Some(context) = context {
            if let Some(raw_offset) = document_block_raw_horizontal_navigation_offset(
                &source,
                &root,
                source_offset,
                context,
            ) {
                if let Some(target) = document_navigation_placeholder_target_for_context(
                    &source, &file_path, &doc, &root, raw_offset, context,
                )? {
                    return Ok(Some(target));
                }
                let target = self.resolve_document_target_for_source_offset_with_context(
                    &file_path,
                    raw_offset,
                    Some(context),
                )?;
                if target.is_some() {
                    return Ok(target);
                }
            }

            if let Some(vertical_offset) =
                document_vertical_navigation_offset(&source, &root, source_offset, context)
            {
                let target = self.resolve_document_target_for_source_offset_with_context(
                    &file_path,
                    vertical_offset,
                    Some(context),
                )?;
                if target.is_some() {
                    return Ok(target);
                }
                return document_navigation_placeholder_target_for_context(
                    &source,
                    &file_path,
                    &doc,
                    &root,
                    vertical_offset,
                    context,
                );
            }

            if let Some(exit_offset) =
                document_structure_vertical_exit_offset(&source, &root, source_offset, context)
                && exit_offset != source_offset
                && let Some(target) = self.resolve_document_target_for_source_offset_with_context(
                    &file_path,
                    exit_offset,
                    Some(context),
                )?
            {
                return Ok(Some(target));
            }

            if context.intent == Some(DocumentTargetIntent::InspectPair) {
                return document_inline_markup_target_for_context(
                    &source,
                    &file_path,
                    &rendered_coverage,
                    &root,
                    context,
                );
            }

            if context.intent == Some(DocumentTargetIntent::Point) {
                return document_point_target_for_source_offset(
                    &source,
                    &file_path,
                    &doc,
                    &rendered_coverage,
                    &root,
                    source_offset,
                    context.selected_start_offset..context.selected_end_offset,
                );
            }

            if context.intent == Some(DocumentTargetIntent::Delete)
                && let Some(target) = document_deletion_target_for_context(
                    &source,
                    &file_path,
                    &rendered_coverage,
                    &root,
                    context,
                )?
            {
                return Ok(Some(target));
            }

            if context.intent == Some(DocumentTargetIntent::Select) {
                return document_selection_target_for_context(
                    &source,
                    &file_path,
                    &doc,
                    &rendered_coverage,
                    &root,
                    source_offset,
                    context,
                );
            }

            if context.intent.is_none() {
                if let Some(target) = document_inline_markup_navigation_boundary_target(
                    &source,
                    &file_path,
                    &root,
                    source_offset,
                    context,
                )? {
                    return Ok(Some(target));
                }

                if let Some(target) = document_open_ended_navigation_boundary_target_for_context(
                    &source,
                    &file_path,
                    &rendered_coverage,
                    &root,
                    source_offset,
                    context,
                )? {
                    return Ok(Some(target));
                }

                if let Some(exit_offset) = document_structure_horizontal_exit_offset(
                    &source,
                    &root,
                    source_offset,
                    context,
                ) && exit_offset != source_offset
                    && let Some(target) = self
                        .resolve_document_target_for_source_offset_with_context(
                            &file_path,
                            exit_offset,
                            Some(context),
                        )?
                {
                    return Ok(Some(target));
                }
            }

            if let Some(target) = document_structure_entry_target_for_context(
                &source,
                &file_path,
                &rendered_coverage,
                &root,
                source_offset,
                context,
            )? {
                return Ok(Some(target));
            }
        }

        if context.is_none()
            && let Some(target) = document_inline_markup_text_entry_target_at_offset(
                &source,
                &file_path,
                &root,
                source_offset,
            )?
        {
            return Ok(Some(target));
        }

        let leaves = if context.is_none() {
            document_target_leaf_candidates_at(&root, source_offset)
        } else {
            document_target_leaf_at(&root, source_offset)
                .into_iter()
                .collect()
        };
        if leaves.is_empty() {
            return context.map_or(Ok(None), |context| {
                document_navigation_placeholder_target_for_context(
                    &source,
                    &file_path,
                    &doc,
                    &root,
                    source_offset,
                    context,
                )
            });
        }

        for leaf in &leaves {
            let has_text_caret = match leaf.kind() {
                SyntaxKind::Text | SyntaxKind::Link => {
                    has_exact_rendered_text_caret_for_source_offset(&doc, &source, source_offset)
                }
                SyntaxKind::RawTrimmed => has_rendered_block_raw_blank_caret_for_source_offset(
                    &doc,
                    &source,
                    source_offset,
                ),
                _ => false,
            };
            if has_text_caret {
                return Ok(Some(DocumentTarget {
                    kind: DocumentTargetKind::Text,
                    range: collapsed_source_range(&source, &file_path, source_offset)?,
                    text_edit_range: None,
                    inline_markups: document_inline_markups_for_node(&source, &file_path, leaf)?,
                    open_ended: false,
                    placeholder_anchor: false,
                    text_input_planning: source_edit::source_edit_requires_text_input_planning(
                        &source,
                        &root,
                        source_offset,
                    ),
                }));
            }
        }

        for leaf in leaves {
            let Some(target_node) = document_target_semantic_node_for_node(&leaf) else {
                continue;
            };
            let allow_visible_boundary = document_target_source_range(&target_node).start
                == source_offset
                && context.map_or_else(
                    || !should_enter_document_structure_text(target_node.kind()),
                    |context| {
                        matches!(
                            context.direction,
                            DocumentTargetDirection::Up | DocumentTargetDirection::Down
                        )
                    },
                );
            let target = document_target_for_semantic_node(
                &source,
                &file_path,
                &rendered_coverage,
                &target_node,
                source_offset,
                allow_visible_boundary,
                true,
            )?;
            if target.is_some() {
                return Ok(target);
            }
        }

        context.map_or(Ok(None), |context| {
            document_navigation_placeholder_target_for_context(
                &source,
                &file_path,
                &doc,
                &root,
                source_offset,
                context,
            )
        })
    }
}
