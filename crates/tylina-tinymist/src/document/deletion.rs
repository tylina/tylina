use super::{
    empty_marker::document_empty_marker_deletion_target,
    inline_markup::{
        document_inline_markup_deletion_boundary_target, document_inline_markups_for_node,
    },
    paragraph_break::document_paragraph_break_deletion_target,
    target::{
        collapsed_source_range, document_target_boundary_node_for_deletion,
        document_target_for_semantic_node, document_target_semantic_node_for_node,
    },
    target_candidate::document_target_leaf_at,
    term::document_term_item_at_deletion_boundary,
};
use crate::{
    SourceMappingError,
    rendered::RenderedSourceCoverage,
    source::{nearest_char_boundary, next_char_boundary, previous_char_boundary},
    source_edit::source_edit_requires_text_input_planning,
    types::{DocumentTarget, DocumentTargetContext, DocumentTargetDirection, DocumentTargetKind},
};
use typst::syntax::{LinkedNode, Side, Source, SyntaxKind};

pub(crate) fn document_deletion_target_for_context(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let caret_offset = nearest_char_boundary(
        source.text(),
        match context.direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
                context.selected_start_offset
            }
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
                context.selected_end_offset
            }
        },
    );

    if let Some(target) =
        document_paragraph_break_deletion_target(source, file_path, root, caret_offset, context)?
    {
        return Ok(Some(target));
    }

    if let Some(target) = document_inline_markup_deletion_boundary_target(
        source,
        file_path,
        root,
        caret_offset,
        context.direction,
    )? {
        return Ok(Some(target));
    }

    if let Some(target) =
        document_empty_marker_deletion_target(source, file_path, root, caret_offset, context)?
    {
        return Ok(Some(target));
    }

    if let Some(target_node) =
        document_term_item_at_deletion_boundary(root, caret_offset, context.direction)
    {
        return document_target_for_semantic_node(
            source,
            file_path,
            rendered_coverage,
            &target_node,
            caret_offset,
            true,
            false,
        );
    }

    if let Some(target) = document_space_deletion_target(
        source,
        file_path,
        rendered_coverage,
        root,
        caret_offset,
        context.direction,
    )? {
        return Ok(Some(target));
    }

    if let Some(target_node) =
        document_target_boundary_node_for_deletion(root, caret_offset, context.direction)
    {
        return document_target_for_semantic_node(
            source,
            file_path,
            rendered_coverage,
            &target_node,
            caret_offset,
            true,
            true,
        );
    }

    let probe_offset = match context.direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
            previous_char_boundary(source.text(), caret_offset)
        }
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
            next_char_boundary(source.text(), caret_offset)
        }
    };
    if probe_offset == caret_offset {
        return Ok(None);
    }

    let Some(leaf) = document_target_leaf_at(root, probe_offset) else {
        return Ok(None);
    };

    if matches!(
        leaf.kind(),
        SyntaxKind::Text | SyntaxKind::Link | SyntaxKind::RawTrimmed
    ) {
        return Ok(Some(DocumentTarget {
            kind: DocumentTargetKind::Text,
            range: collapsed_source_range(source, file_path, probe_offset)?,
            text_edit_range: None,
            inline_markups: document_inline_markups_for_node(source, file_path, &leaf)?,
            open_ended: false,
            placeholder_anchor: false,
            text_input_planning: source_edit_requires_text_input_planning(
                source,
                root,
                probe_offset,
            ),
        }));
    }

    let Some(target_node) = document_target_semantic_node_for_node(&leaf) else {
        return Ok(None);
    };

    document_target_for_semantic_node(
        source,
        file_path,
        rendered_coverage,
        &target_node,
        probe_offset,
        false,
        true,
    )
}

fn document_space_deletion_target(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    caret_offset: usize,
    direction: DocumentTargetDirection,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let probe_offset = match direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
            previous_char_boundary(source.text(), caret_offset)
        }
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
            next_char_boundary(source.text(), caret_offset)
        }
    };
    if probe_offset == caret_offset {
        return Ok(None);
    }

    let leaf = match direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
            root.leaf_at(probe_offset, Side::After)
        }
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
            root.leaf_at(caret_offset, Side::After)
        }
    };
    let Some(space) = leaf.filter(|leaf| {
        let range = leaf.range();
        leaf.kind() == SyntaxKind::Space && range.start <= probe_offset && probe_offset < range.end
    }) else {
        return Ok(None);
    };

    // A statement's parser-owned separator can be consumed during realization.
    // Let semantic target resolution reach the statement instead of deleting invisible trivia.
    if space
        .prev_sibling()
        .is_some_and(|node| node.kind().is_stmt())
        && !rendered_coverage.has_exact_output(&space.range())
    {
        return Ok(None);
    }

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, probe_offset)?,
        text_edit_range: None,
        inline_markups: document_inline_markups_for_node(source, file_path, &space)?,
        open_ended: false,
        placeholder_anchor: false,
        text_input_planning: false,
    }))
}
