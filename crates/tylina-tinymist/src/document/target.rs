use std::ops::Range;

use tinymist_std::typst::TypstDocument;
use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast};

use super::attachment::{attached_document_source_head_before, attached_label_source_owner_node};
use super::empty_marker::document_empty_marker_deletion_target;
use super::inline_markup::{
    document_inline_markup_deletion_boundary_target, document_inline_markup_selection_target,
    document_inline_markups_for_node,
};
use super::paragraph_break::document_paragraph_break_deletion_target;
use super::target_candidate::document_target_leaf_at;
use super::target_range::{document_target_core_source_range, is_open_ended_document_target_node};
use super::target_visibility::document_target_kind_for_node_range;
use super::term::document_term_item_at_deletion_boundary;
use super::text_selection::document_text_selection_target;
use super::text_slot::{
    is_document_selection_within_text_leaf, is_visible_text_slot_without_rendered_caret,
};

pub(crate) use super::target_range::document_target_source_range;

use crate::{
    SourceMappingError,
    rendered::{RenderedSourceCoverage, has_exact_rendered_text_caret_for_source_offset},
    source::{
        has_blank_line_between, nearest_char_boundary, next_char_boundary, normalize_source_range,
        position_for_offset, previous_char_boundary, source_line_bounds,
    },
    source_edit::source_edit_requires_text_input_planning,
    types::{
        DocumentTarget, DocumentTargetContext, DocumentTargetDirection, DocumentTargetKind,
        SourceRange,
    },
};

pub(crate) fn collapsed_source_range(
    source: &Source,
    file_path: &str,
    offset: usize,
) -> Result<SourceRange, SourceMappingError> {
    let position = position_for_offset(source, file_path, offset)?;
    Ok(SourceRange {
        file_path: file_path.to_owned(),
        start: position.clone(),
        end: position,
    })
}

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

    if let Some(target) =
        document_space_deletion_target(source, file_path, root, caret_offset, context.direction)?
    {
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

pub(crate) fn document_open_ended_navigation_boundary_target_for_context(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    candidate_offset: usize,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    if context.selected_start_offset != context.selected_end_offset
        || !matches!(
            context.direction,
            DocumentTargetDirection::Left | DocumentTargetDirection::Up
        )
    {
        return Ok(None);
    }

    let Some(target_node) =
        document_target_boundary_node_for_deletion(root, candidate_offset, context.direction)
    else {
        return Ok(None);
    };
    if !is_open_ended_document_target_node(&target_node) {
        return Ok(None);
    }

    document_target_for_semantic_node(
        source,
        file_path,
        rendered_coverage,
        &target_node,
        candidate_offset,
        true,
        false,
    )
}

pub(crate) fn document_selection_target_for_context(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    candidate_offset: usize,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let candidate_offset = nearest_char_boundary(source.text(), candidate_offset);
    let selected_start = nearest_char_boundary(source.text(), context.selected_start_offset);
    let selected_end = nearest_char_boundary(source.text(), context.selected_end_offset);
    let current_range = selected_start.min(selected_end)..selected_start.max(selected_end);
    let explicit_focus = match (context.origin_start_offset, context.origin_end_offset) {
        (Some(start), Some(end)) if start == end => Some(nearest_char_boundary(source.text(), end)),
        _ => None,
    };
    let focus_offset = explicit_focus.unwrap_or(match context.direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => current_range.start,
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => current_range.end,
    });
    let anchor_offset = if focus_offset <= current_range.start {
        current_range.end
    } else if focus_offset >= current_range.end {
        current_range.start
    } else {
        match context.direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => current_range.end,
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => current_range.start,
        }
    };
    let proposed_range = anchor_offset.min(candidate_offset)..anchor_offset.max(candidate_offset);
    if let Some(target) = document_inline_markup_selection_target(
        source,
        file_path,
        root,
        &current_range,
        &proposed_range,
        candidate_offset,
    )? {
        return Ok(Some(target));
    }
    if is_document_selection_within_text_leaf(root, candidate_offset, &proposed_range) {
        let inline_markups = match document_target_leaf_at(root, candidate_offset) {
            Some(leaf) => document_inline_markups_for_node(source, file_path, &leaf)?,
            None => Vec::new(),
        };
        return Ok(Some(DocumentTarget {
            kind: DocumentTargetKind::Text,
            range: collapsed_source_range(source, file_path, candidate_offset)?,
            text_edit_range: None,
            inline_markups,
            open_ended: false,
            placeholder_anchor: false,
            text_input_planning: source_edit_requires_text_input_planning(
                source,
                root,
                candidate_offset,
            ),
        }));
    }
    let boundary_side = match context.direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => Side::After,
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => Side::Before,
    };
    if let Some(boundary_leaf) = root.leaf_at(candidate_offset, boundary_side)
        && let Some(target_node) = document_target_semantic_node_for_node(&boundary_leaf)
    {
        let target_range = document_target_source_range(&target_node);
        let reaches_target_boundary = match context.direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
                candidate_offset == target_range.start
            }
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
                candidate_offset == target_range.end
            }
        };
        let overlaps_target =
            proposed_range.start < target_range.end && target_range.start < proposed_range.end;
        if reaches_target_boundary && overlaps_target {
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
    for probe_side in [Side::Before, Side::After] {
        let Some(probe_leaf) = root.leaf_at(candidate_offset, probe_side) else {
            continue;
        };
        let Some(target_node) = document_target_semantic_node_for_node(&probe_leaf) else {
            continue;
        };
        let range = document_target_source_range(&target_node);
        if document_target_kind_for_node_range(&target_node, &range, rendered_coverage)
            == DocumentTargetKind::VisibleStructure
            && range.start <= proposed_range.start
            && proposed_range.end <= range.end
            && is_visible_text_slot_without_rendered_caret(
                source.text(),
                &target_node,
                candidate_offset,
            )
        {
            return Ok(Some(DocumentTarget {
                kind: DocumentTargetKind::Text,
                range: collapsed_source_range(source, file_path, candidate_offset)?,
                text_edit_range: None,
                inline_markups: document_inline_markups_for_node(source, file_path, &target_node)?,
                open_ended: false,
                placeholder_anchor: false,
                text_input_planning: source_edit_requires_text_input_planning(
                    source,
                    root,
                    candidate_offset,
                ),
            }));
        }
    }
    let side = match context.direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => Side::Before,
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => Side::After,
    };
    let mut leaf = root
        .leaf_at(candidate_offset, side.clone())
        .or_else(|| root.leaf_at(candidate_offset, opposite_side(side)));

    while let Some(current) = leaf {
        if is_document_text_leaf(&current) {
            return document_text_selection_target(
                source,
                file_path,
                doc,
                rendered_coverage,
                root,
                &current,
                &proposed_range,
                candidate_offset,
                context.direction,
            );
        }

        if !current.kind().is_trivia()
            && current.kind() != SyntaxKind::Hash
            && let Some(target_node) = document_target_semantic_node_for_node(&current)
        {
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

        leaf = match context.direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => current.prev_leaf(),
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => current.next_leaf(),
        };
    }

    let boundary = match context.direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => 0,
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => source.text().len(),
    };
    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, boundary)?,
        text_edit_range: None,
        inline_markups: Vec::new(),
        open_ended: false,
        placeholder_anchor: false,
        text_input_planning: source_edit_requires_text_input_planning(source, root, boundary),
    }))
}

pub(crate) fn document_point_target_for_source_offset(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    source_offset: usize,
    selected_range: Range<usize>,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let source_offset = nearest_char_boundary(source.text(), source_offset);
    let Some(leaf) = document_target_leaf_at(root, source_offset) else {
        return Ok(None);
    };

    if matches!(
        leaf.kind(),
        SyntaxKind::Text | SyntaxKind::Link | SyntaxKind::RawTrimmed
    ) && has_exact_rendered_text_caret_for_source_offset(doc, source, source_offset)
    {
        return Ok(Some(DocumentTarget {
            kind: DocumentTargetKind::Text,
            range: collapsed_source_range(source, file_path, source_offset)?,
            text_edit_range: Some(SourceRange {
                file_path: file_path.to_owned(),
                start: position_for_offset(source, file_path, leaf.range().start)?,
                end: position_for_offset(source, file_path, leaf.range().end)?,
            }),
            inline_markups: document_inline_markups_for_node(source, file_path, &leaf)?,
            open_ended: false,
            placeholder_anchor: false,
            text_input_planning: source_edit_requires_text_input_planning(
                source,
                root,
                source_offset,
            ),
        }));
    }

    let point_range = normalize_source_range(
        selected_range.start,
        selected_range.end,
        source.text().len(),
    );
    if let Some(target_node) = exact_compiled_point_function_call(&leaf, &point_range) {
        return document_target_for_semantic_node_impl(
            source,
            file_path,
            rendered_coverage,
            &target_node,
            source_offset,
            SemanticTargetOptions {
                allow_visible_boundary: true,
                allow_text_slot_placeholder: false,
                expand_invisible: false,
            },
        );
    }

    let Some(target_node) = document_target_semantic_node_for_node(&leaf) else {
        return Ok(None);
    };

    document_target_for_semantic_node(
        source,
        file_path,
        rendered_coverage,
        &target_node,
        source_offset,
        true,
        false,
    )
}

pub(crate) fn document_point_target_for_source_range(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    point_range: Range<usize>,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let point_range =
        normalize_source_range(point_range.start, point_range.end, source.text().len());
    if point_range.is_empty() {
        return document_point_target_for_source_offset(
            source,
            file_path,
            doc,
            rendered_coverage,
            root,
            point_range.start,
            point_range,
        );
    }

    let Some(target_node) = exact_document_point_target_node(root, &point_range) else {
        return Ok(None);
    };
    document_target_for_semantic_node_impl(
        source,
        file_path,
        rendered_coverage,
        &target_node,
        point_range.start,
        SemanticTargetOptions {
            allow_visible_boundary: true,
            allow_text_slot_placeholder: false,
            expand_invisible: false,
        },
    )
}

fn exact_document_point_target_node<'a>(
    root: &LinkedNode<'a>,
    point_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    let mut best: Option<LinkedNode<'a>> = None;
    for (offset, side) in [
        (point_range.start, Side::After),
        (point_range.start, Side::Before),
        (point_range.end, Side::Before),
        (point_range.end, Side::After),
    ] {
        let mut current = root.leaf_at(offset, side);
        while let Some(node) = current {
            if let Some(target) = exact_document_point_target_for_node(&node, point_range) {
                let replace = best.as_ref().is_none_or(|candidate| {
                    let candidate_range = document_target_source_range(candidate);
                    let target_range = document_target_source_range(&target);
                    target_range.end.saturating_sub(target_range.start)
                        < candidate_range.end.saturating_sub(candidate_range.start)
                });
                if replace {
                    best = Some(target);
                }
                break;
            }
            current = node.parent().cloned();
        }
    }

    best
}

fn exact_document_point_target_for_node<'a>(
    node: &LinkedNode<'a>,
    point_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    if should_use_document_target_node(node.kind())
        && document_target_source_range(node) == *point_range
    {
        return Some(node.clone());
    }

    let target = document_target_semantic_node_for_node(node)?;
    (document_target_source_range(&target) == *point_range).then_some(target)
}

fn exact_compiled_point_function_call<'a>(
    leaf: &LinkedNode<'a>,
    point_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    let mut current = Some(leaf.clone());
    while let Some(node) = current {
        if node.kind() == SyntaxKind::FuncCall
            && document_target_source_range(&node) == *point_range
        {
            return Some(node);
        }
        current = node.parent().cloned();
    }
    None
}

fn opposite_side(side: Side) -> Side {
    match side {
        Side::Before => Side::After,
        Side::After => Side::Before,
    }
}

#[derive(Debug, Clone, Copy)]
struct SemanticTargetOptions {
    allow_visible_boundary: bool,
    allow_text_slot_placeholder: bool,
    expand_invisible: bool,
}

pub(crate) fn document_target_for_semantic_node(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    target_node: &LinkedNode,
    source_offset: usize,
    allow_visible_boundary: bool,
    allow_text_slot_placeholder: bool,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    document_target_for_semantic_node_impl(
        source,
        file_path,
        rendered_coverage,
        target_node,
        source_offset,
        SemanticTargetOptions {
            allow_visible_boundary,
            allow_text_slot_placeholder,
            expand_invisible: true,
        },
    )
}

fn document_target_for_semantic_node_impl(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    target_node: &LinkedNode,
    source_offset: usize,
    options: SemanticTargetOptions,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let mut range = document_target_source_range(target_node);
    if range.start == range.end {
        return Ok(None);
    }

    let kind = document_target_kind_for_node_range(target_node, &range, rendered_coverage);
    if !options.allow_visible_boundary
        && kind == DocumentTargetKind::VisibleStructure
        && (source_offset == range.start || source_offset == range.end)
        && !is_line_start_document_target_boundary(source.text(), source_offset, &range, kind)
    {
        return Ok(None);
    }

    if options.allow_text_slot_placeholder
        && kind == DocumentTargetKind::VisibleStructure
        && is_visible_text_slot_without_rendered_caret(source.text(), target_node, source_offset)
    {
        return Ok(None);
    }

    if kind == DocumentTargetKind::InvisibleSource && options.expand_invisible {
        range = expand_contiguous_invisible_document_target_range(
            source,
            rendered_coverage,
            target_node,
            range,
        );
    }

    let text_input_planning = if kind == DocumentTargetKind::Text {
        let mut root = target_node.clone();
        while let Some(parent) = root.parent().cloned() {
            root = parent;
        }
        source_edit_requires_text_input_planning(source, &root, source_offset)
    } else {
        false
    };

    Ok(Some(DocumentTarget {
        kind,
        range: SourceRange {
            file_path: file_path.to_owned(),
            start: position_for_offset(source, file_path, range.start)?,
            end: position_for_offset(source, file_path, range.end)?,
        },
        text_edit_range: None,
        inline_markups: document_inline_markups_for_node(source, file_path, target_node)?,
        open_ended: is_open_ended_document_target_node(target_node),
        placeholder_anchor: false,
        text_input_planning,
    }))
}

fn is_line_start_document_target_boundary(
    source_text: &str,
    source_offset: usize,
    range: &Range<usize>,
    kind: DocumentTargetKind,
) -> bool {
    if kind == DocumentTargetKind::Text {
        return false;
    }

    if source_offset != range.start {
        return false;
    }

    let (line_start, _) = source_line_bounds(source_text, source_offset);
    source_text[line_start..source_offset]
        .chars()
        .all(char::is_whitespace)
}

fn expand_contiguous_invisible_document_target_range(
    source: &Source,
    rendered_coverage: &RenderedSourceCoverage,
    target_node: &LinkedNode,
    range: Range<usize>,
) -> Range<usize> {
    let mut expanded_range = range;
    let mut left_node = target_node.clone();
    while let Some(previous_node) =
        adjacent_invisible_document_target_node(rendered_coverage, &left_node, Side::Before)
    {
        let previous_range = document_target_source_range(&previous_node);
        if has_blank_line_between(source.text(), previous_range.end, expanded_range.start) {
            break;
        }

        expanded_range.start = previous_range.start;
        left_node = previous_node;
    }

    let mut right_node = target_node.clone();
    while let Some(next_node) =
        adjacent_invisible_document_target_node(rendered_coverage, &right_node, Side::After)
    {
        let next_range = document_target_source_range(&next_node);
        if has_blank_line_between(source.text(), expanded_range.end, next_range.start) {
            break;
        }

        expanded_range.end = next_range.end;
        right_node = next_node;
    }

    expanded_range
}

fn adjacent_invisible_document_target_node<'a>(
    rendered_coverage: &RenderedSourceCoverage,
    anchor_node: &LinkedNode<'a>,
    side: Side,
) -> Option<LinkedNode<'a>> {
    let anchor_range = document_target_source_range(anchor_node);
    let mut root = anchor_node.clone();
    while let Some(parent) = root.parent().cloned() {
        root = parent;
    }
    let mut cursor = match side {
        Side::Before => anchor_range.start,
        Side::After => anchor_range.end,
    };

    loop {
        let current = root.leaf_at(cursor, side.clone())?;
        let current_range = current.range();
        let next_cursor = match side {
            Side::Before => current_range.start,
            Side::After => current_range.end,
        };
        if next_cursor == cursor {
            return None;
        }

        if (current.kind().is_trivia() && !should_use_document_target_node(current.kind()))
            || current.kind() == SyntaxKind::Hash
        {
            cursor = next_cursor;
            continue;
        }

        let semantic_node =
            document_target_semantic_node_for_node(&current).unwrap_or_else(|| current.clone());
        if !should_use_document_target_node(semantic_node.kind()) {
            return None;
        }

        let range = document_target_source_range(&semantic_node);
        if range == anchor_range {
            cursor = next_cursor;
            continue;
        }

        if range.start == range.end {
            return None;
        }

        if document_target_kind_for_node_range(&semantic_node, &range, rendered_coverage)
            == DocumentTargetKind::InvisibleSource
        {
            return Some(semantic_node);
        }

        return None;
    }
}

pub(crate) fn label_attach_target_node_before_offset<'a>(
    source: &str,
    root: &'a LinkedNode<'a>,
    offset: usize,
) -> Option<LinkedNode<'a>> {
    let mut leaf = root.leaf_at(offset, Side::Before)?;
    while leaf.kind().is_trivia() || leaf.range().end > offset {
        leaf = leaf.prev_leaf()?;
    }

    let target_node = document_target_semantic_node_for_node(&leaf)?;
    let target_range = document_target_source_range(&target_node);
    if target_range.end > offset {
        return None;
    }

    if !source[target_range.end..offset]
        .chars()
        .all(char::is_whitespace)
    {
        return None;
    }

    Some(target_node)
}

pub(super) fn document_text_entry_ranges_in_node(node: &LinkedNode) -> Vec<Range<usize>> {
    let mut ranges = Vec::new();
    collect_document_text_entry_ranges(node, &mut ranges);
    ranges
}

fn collect_document_text_entry_ranges(node: &LinkedNode, ranges: &mut Vec<Range<usize>>) {
    if is_document_text_leaf(node) {
        ranges.push(node.range());
        return;
    }

    let range_count_before_children = ranges.len();
    for child in node.children() {
        collect_document_text_entry_ranges(&child, ranges);
    }

    if node.kind() == SyntaxKind::ContentBlock
        && ranges.len() == range_count_before_children
        && let Some(body) = node
            .children()
            .find(|child| child.kind() == SyntaxKind::Markup)
        && body.children().all(|child| child.kind().is_trivia())
    {
        ranges.push(body.range());
    }
}

pub(super) fn should_enter_document_structure_text(kind: SyntaxKind) -> bool {
    !matches!(kind, SyntaxKind::Equation | SyntaxKind::MathCall)
}

fn is_document_text_leaf(node: &LinkedNode) -> bool {
    matches!(
        node.kind(),
        SyntaxKind::Text | SyntaxKind::MathText | SyntaxKind::Link
    )
}

pub(super) fn document_target_boundary_node_for_deletion<'a>(
    root: &'a LinkedNode<'a>,
    cursor: usize,
    direction: DocumentTargetDirection,
) -> Option<LinkedNode<'a>> {
    let mut best = None;
    collect_document_target_boundary_node(root.clone(), cursor, direction, &mut best);
    best.map(|(_, node)| node)
}

fn collect_document_target_boundary_node<'a>(
    node: LinkedNode<'a>,
    cursor: usize,
    direction: DocumentTargetDirection,
    best: &mut Option<(Range<usize>, LinkedNode<'a>)>,
) {
    if should_use_document_target_node(node.kind()) {
        let semantic_node =
            document_target_semantic_node_for_node(&node).unwrap_or_else(|| node.clone());
        let range = document_target_source_range(&semantic_node);
        let is_boundary = match direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
                range.end == cursor
                    || (range.end > cursor
                        && document_target_core_source_range(&semantic_node).end == cursor)
            }
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => range.start == cursor,
        };

        if is_boundary && range.start < range.end {
            let should_replace = best
                .as_ref()
                .map(|(best_range, _)| range.len() < best_range.len())
                .unwrap_or(true);
            if should_replace {
                *best = Some((range, semantic_node));
            }
        }
    }

    for child in node.children() {
        collect_document_target_boundary_node(child, cursor, direction, best);
    }
}

pub(crate) fn document_target_semantic_node_for_node<'a>(
    node: &LinkedNode<'a>,
) -> Option<LinkedNode<'a>> {
    let mut current = Some(node.clone());
    let mut target = None;
    let mut crossed_content_block_with_inner_target = false;

    while let Some(current_node) = current {
        if current_node.kind() == SyntaxKind::Label {
            if let Some(labeled_node) = labeled_document_target_node_for_label(&current_node) {
                target = Some(labeled_node);
            }
        } else if current_node.kind() == SyntaxKind::ContentBlock {
            if target.is_some() {
                crossed_content_block_with_inner_target = true;
            } else {
                if let Some(attached_node) =
                    attached_content_document_target_node_for_content_block(&current_node)
                {
                    target = Some(attached_node);
                } else if should_use_document_target_node(current_node.kind()) {
                    target = Some(current_node.clone());
                }
            }
        } else if !crossed_content_block_with_inner_target
            && should_use_document_target_node(current_node.kind())
        {
            target = Some(current_node.clone());
        }

        current = current_node.parent().cloned();
    }

    target
}

fn labeled_document_target_node_for_label<'a>(label: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    let candidate = attached_label_source_owner_node(label)?;
    if should_use_document_target_node(candidate.kind()) {
        return Some(candidate);
    }

    document_target_semantic_node_for_node(&candidate)
}

fn attached_content_document_target_node_for_content_block<'a>(
    content_block: &LinkedNode<'a>,
) -> Option<LinkedNode<'a>> {
    let candidate = attached_document_source_head_before(content_block)?;
    if should_use_document_target_node(candidate.kind()) {
        return Some(candidate);
    }

    document_target_semantic_node_for_node(&candidate)
}

pub(super) fn should_use_document_target_node(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        SyntaxKind::Escape
            | SyntaxKind::Linebreak
            | SyntaxKind::Strong
            | SyntaxKind::Emph
            | SyntaxKind::Heading
            | SyntaxKind::Equation
            | SyntaxKind::Raw
            | SyntaxKind::Ref
            | SyntaxKind::Label
            | SyntaxKind::Ident
            | SyntaxKind::FieldAccess
            | SyntaxKind::FuncCall
            | SyntaxKind::MathCall
            | SyntaxKind::CodeBlock
            | SyntaxKind::ContentBlock
            | SyntaxKind::LetBinding
            | SyntaxKind::SetRule
            | SyntaxKind::ShowRule
            | SyntaxKind::ModuleImport
            | SyntaxKind::ModuleInclude
            | SyntaxKind::LineComment
            | SyntaxKind::BlockComment
    )
}

pub(crate) fn block_equation_target_range_for_node(node: &LinkedNode) -> Option<Range<usize>> {
    let mut current = Some(node.clone());
    while let Some(current_node) = current {
        if current_node.kind() == SyntaxKind::Equation
            && current_node
                .cast::<ast::Equation>()
                .is_some_and(ast::Equation::block)
        {
            return Some(document_target_source_range(&current_node));
        }

        current = current_node.parent().cloned();
    }

    None
}

pub(crate) fn non_text_document_target_range_for_node(node: &LinkedNode) -> Option<Range<usize>> {
    if is_document_text_leaf(node) {
        return None;
    }

    document_target_semantic_node_for_node(node).map(|node| document_target_source_range(&node))
}
