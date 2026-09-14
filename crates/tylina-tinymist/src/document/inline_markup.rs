use std::ops::Range;

use typst::syntax::{LinkedNode, Source, SyntaxKind, SyntaxMode, ast};

use super::target::{
    collapsed_source_range, document_target_for_semantic_node, document_target_source_range,
};
use crate::{
    SourceMappingError,
    rendered::RenderedSourceCoverage,
    source::{nearest_char_boundary, position_for_offset},
    source_edit::source_edit_requires_text_input_planning,
    types::{
        DocumentInlineMarkup, DocumentInlineMarkupKind, DocumentInlineMarkupMarkerProjection,
        DocumentTarget, DocumentTargetContext, DocumentTargetDirection, DocumentTargetKind,
        SourceRange,
    },
};

fn source_range(
    source: &Source,
    file_path: &str,
    range: Range<usize>,
) -> Result<SourceRange, SourceMappingError> {
    Ok(SourceRange {
        file_path: file_path.to_owned(),
        start: position_for_offset(source, file_path, range.start)?,
        end: position_for_offset(source, file_path, range.end)?,
    })
}

pub(crate) fn document_inline_markups_for_node(
    source: &Source,
    file_path: &str,
    node: &LinkedNode,
) -> Result<Vec<DocumentInlineMarkup>, SourceMappingError> {
    let mut root = node.clone();
    while let Some(parent) = root.parent().cloned() {
        root = parent;
    }

    let mut inline_markups = Vec::new();
    let mut candidate = Some(node.clone());
    while let Some(current) = candidate {
        if let Some(markup) = document_inline_markup_ranges(&current) {
            let range = markup.opening.start..markup.closing.end;
            inline_markups.push(DocumentInlineMarkup {
                kind: markup.kind,
                range: source_range(source, file_path, range.clone())?,
                opening_marker_range: source_range(source, file_path, markup.opening)?,
                content_range: source_range(source, file_path, markup.content)?,
                closing_marker_range: source_range(source, file_path, markup.closing)?,
                marker_projection: (current.parent_mode() == Some(SyntaxMode::Markup))
                    .then_some(DocumentInlineMarkupMarkerProjection::EscapedMarkup),
                exit_text_input_planning: source_edit_requires_text_input_planning(
                    source, &root, range.end,
                ),
            });
        }
        candidate = current.parent().cloned();
    }

    Ok(inline_markups)
}

pub(crate) fn document_inline_markup_deletion_boundary_target(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    caret_offset: usize,
    direction: crate::types::DocumentTargetDirection,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    if let Some(markup_node) =
        document_inline_markup_emptied_by_deletion(source.text(), root, caret_offset, direction)
    {
        let pair_range = document_target_source_range(&markup_node);
        return Ok(Some(DocumentTarget {
            kind: DocumentTargetKind::Text,
            range: source_range(source, file_path, pair_range)?,
            text_edit_range: None,
            inline_markups: document_inline_markups_for_node(source, file_path, &markup_node)?,
            open_ended: false,
            placeholder_anchor: false,
            text_input_planning: false,
        }));
    }

    let Some((markup_node, delimiter_range)) =
        document_inline_markup_marker_at_deletion_boundary(root, caret_offset, direction)
    else {
        return Ok(None);
    };

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: SourceRange {
            file_path: file_path.to_owned(),
            start: position_for_offset(source, file_path, delimiter_range.start)?,
            end: position_for_offset(source, file_path, delimiter_range.end)?,
        },
        text_edit_range: None,
        inline_markups: document_inline_markups_for_node(source, file_path, &markup_node)?,
        open_ended: false,
        placeholder_anchor: false,
        text_input_planning: true,
    }))
}

fn document_inline_markup_emptied_by_deletion<'a>(
    source: &str,
    root: &LinkedNode<'a>,
    caret_offset: usize,
    direction: DocumentTargetDirection,
) -> Option<LinkedNode<'a>> {
    let candidate_offset = match direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
            crate::source::previous_char_boundary(source, caret_offset)
        }
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
            crate::source::next_char_boundary(source, caret_offset)
        }
    };
    let deleted_range = candidate_offset.min(caret_offset)..candidate_offset.max(caret_offset);
    if deleted_range.is_empty() {
        return None;
    }

    let mut emptied = inline_markup_node_with_content_range(root, &deleted_range)?;
    let mut emptied_range = document_target_source_range(&emptied);
    let mut ancestor = emptied.parent().cloned();
    while let Some(parent) = ancestor {
        if let Some(markup) = document_inline_markup_ranges(&parent) {
            if markup.content != emptied_range {
                break;
            }
            emptied = parent;
            emptied_range = document_target_source_range(&emptied);
            ancestor = emptied.parent().cloned();
            continue;
        }
        if parent.range() != emptied_range {
            break;
        }
        ancestor = parent.parent().cloned();
    }
    Some(emptied)
}

fn inline_markup_node_with_content_range<'a>(
    node: &LinkedNode<'a>,
    content_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) = inline_markup_node_with_content_range(&child, content_range) {
            return Some(target);
        }
    }

    let markup = document_inline_markup_ranges(node)?;
    (markup.content == *content_range).then(|| node.clone())
}

fn document_inline_markup_marker_at_deletion_boundary<'a>(
    node: &LinkedNode<'a>,
    caret_offset: usize,
    direction: DocumentTargetDirection,
) -> Option<(LinkedNode<'a>, Range<usize>)> {
    for child in node.children() {
        if let Some(target) =
            document_inline_markup_marker_at_deletion_boundary(&child, caret_offset, direction)
        {
            return Some(target);
        }
    }

    let markup = document_inline_markup_ranges(node)?;
    let delimiter = match direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
            if caret_offset == markup.opening.end {
                Some(markup.opening)
            } else if caret_offset == markup.closing.end {
                Some(markup.closing)
            } else {
                None
            }
        }
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
            if caret_offset == markup.opening.start {
                Some(markup.opening)
            } else if caret_offset == markup.closing.start {
                Some(markup.closing)
            } else {
                None
            }
        }
    };
    delimiter.map(|range| (node.clone(), range))
}

pub(crate) fn document_inline_markup_navigation_boundary_target(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    candidate_offset: usize,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    if context.selected_start_offset != context.selected_end_offset {
        let selected_range = context
            .selected_start_offset
            .min(context.selected_end_offset)
            ..context
                .selected_start_offset
                .max(context.selected_end_offset);
        let Some(target_node) = document_inline_markup_node_for_selection(root, &selected_range)
        else {
            return Ok(None);
        };
        let pair_range = document_target_source_range(&target_node);
        let candidate_offset = nearest_char_boundary(source.text(), candidate_offset);
        let collapses_to_pair_boundary = selected_range == pair_range
            && match context.direction {
                DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
                    candidate_offset == pair_range.start
                }
                DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
                    candidate_offset == pair_range.end
                }
            };
        if !collapses_to_pair_boundary {
            return Ok(None);
        }

        return Ok(Some(DocumentTarget {
            kind: DocumentTargetKind::Text,
            range: collapsed_source_range(source, file_path, candidate_offset)?,
            text_edit_range: None,
            inline_markups: document_inline_markups_for_node(source, file_path, &target_node)?,
            open_ended: false,
            placeholder_anchor: false,
            text_input_planning: false,
        }));
    }
    let caret_offset = nearest_char_boundary(source.text(), context.selected_start_offset);
    let candidate_offset = nearest_char_boundary(source.text(), candidate_offset);
    let Some(target_node) =
        document_inline_markup_node_at_content_boundary(root, caret_offset, context.direction)
    else {
        return Ok(None);
    };
    let pair_range = document_target_source_range(&target_node);
    let crosses_delimiter = match context.direction {
        crate::types::DocumentTargetDirection::Left | crate::types::DocumentTargetDirection::Up => {
            candidate_offset == pair_range.start
        }
        crate::types::DocumentTargetDirection::Right
        | crate::types::DocumentTargetDirection::Down => candidate_offset == pair_range.end,
    };
    if !crosses_delimiter {
        return Ok(None);
    }

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, candidate_offset)?,
        text_edit_range: None,
        inline_markups: document_inline_markups_for_node(source, file_path, &target_node)?,
        open_ended: false,
        placeholder_anchor: false,
        text_input_planning: false,
    }))
}

pub(crate) fn document_inline_markup_target_for_context(
    source: &Source,
    file_path: &str,
    rendered_coverage: &RenderedSourceCoverage,
    root: &LinkedNode,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let selected_range = nearest_char_boundary(source.text(), context.selected_start_offset)
        ..nearest_char_boundary(source.text(), context.selected_end_offset);
    let target_node = if selected_range.is_empty() {
        document_inline_markup_node_at_content_boundary(root, selected_range.end, context.direction)
    } else {
        document_inline_markup_node_for_selection(root, &selected_range)
    };
    let Some(target_node) = target_node else {
        return Ok(None);
    };

    document_target_for_semantic_node(
        source,
        file_path,
        rendered_coverage,
        &target_node,
        selected_range.start,
        true,
        false,
    )
}

pub(crate) fn document_inline_markup_selection_target(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    current_range: &Range<usize>,
    proposed_range: &Range<usize>,
    candidate_offset: usize,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let Some(target_node) = document_inline_markup_node_touched_by_selection(
        root,
        current_range,
        proposed_range,
        candidate_offset,
    ) else {
        return Ok(None);
    };

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, candidate_offset)?,
        text_edit_range: None,
        inline_markups: document_inline_markups_for_node(source, file_path, &target_node)?,
        open_ended: false,
        placeholder_anchor: false,
        text_input_planning: false,
    }))
}

pub(crate) fn document_inline_markup_text_entry_target_at_offset(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    source_offset: usize,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let Some(target_node) = document_inline_markup_text_entry_node_at_offset(root, source_offset)
    else {
        return Ok(None);
    };
    let Some(markup) = document_inline_markup_ranges(&target_node) else {
        return Ok(None);
    };
    let content_range = markup.content;
    if content_range.is_empty() {
        return Ok(None);
    }

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, content_range.end)?,
        text_edit_range: None,
        inline_markups: document_inline_markups_for_node(source, file_path, &target_node)?,
        open_ended: false,
        placeholder_anchor: false,
        text_input_planning: false,
    }))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DocumentInlineMarkupSyntaxRanges {
    pub(crate) kind: DocumentInlineMarkupKind,
    pub(crate) opening: Range<usize>,
    pub(crate) content: Range<usize>,
    pub(crate) closing: Range<usize>,
}

pub(crate) fn document_inline_markup_ranges(
    node: &LinkedNode,
) -> Option<DocumentInlineMarkupSyntaxRanges> {
    let (kind, delimiter_kind) = match node.kind() {
        SyntaxKind::Strong => (DocumentInlineMarkupKind::Strong, SyntaxKind::Star),
        SyntaxKind::Emph => (DocumentInlineMarkupKind::Emph, SyntaxKind::Underscore),
        SyntaxKind::Raw if node.cast::<ast::Raw>().is_some_and(|raw| !raw.block()) => {
            (DocumentInlineMarkupKind::Raw, SyntaxKind::RawDelim)
        }
        _ => return None,
    };
    let opening = node.leftmost_leaf()?;
    let closing = node.rightmost_leaf()?;
    if opening.kind() != delimiter_kind
        || closing.kind() != delimiter_kind
        || opening.range().end > closing.range().start
    {
        return None;
    }

    Some(DocumentInlineMarkupSyntaxRanges {
        kind,
        opening: opening.range(),
        content: opening.range().end..closing.range().start,
        closing: closing.range(),
    })
}

pub(super) fn document_inline_markup_leaf_is_transparent(leaf: &LinkedNode) -> bool {
    if !matches!(
        leaf.kind(),
        SyntaxKind::Star | SyntaxKind::Underscore | SyntaxKind::RawDelim | SyntaxKind::RawTrimmed
    ) {
        return false;
    }

    let leaf_range = leaf.range();
    let mut ancestor = leaf.parent().cloned();
    while let Some(node) = ancestor {
        if let Some(markup) = document_inline_markup_ranges(&node) {
            return match leaf.kind() {
                SyntaxKind::RawTrimmed => {
                    markup.kind == DocumentInlineMarkupKind::Raw
                        && markup.content.start <= leaf_range.start
                        && leaf_range.end <= markup.content.end
                }
                _ => leaf_range == markup.opening || leaf_range == markup.closing,
            };
        }
        ancestor = node.parent().cloned();
    }
    false
}

fn document_inline_markup_node_for_selection<'a>(
    node: &LinkedNode<'a>,
    selected_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) = document_inline_markup_node_for_selection(&child, selected_range) {
            return Some(target);
        }
    }

    let content_range = document_inline_markup_ranges(node)?.content;
    let target_range = document_target_source_range(node);
    if &target_range == selected_range || &content_range == selected_range {
        return Some(node.clone());
    }

    None
}

fn document_inline_markup_node_at_content_boundary<'a>(
    node: &LinkedNode<'a>,
    caret_offset: usize,
    direction: crate::types::DocumentTargetDirection,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) =
            document_inline_markup_node_at_content_boundary(&child, caret_offset, direction)
        {
            return Some(target);
        }
    }

    let content_range = document_inline_markup_ranges(node)?.content;
    let is_boundary = match direction {
        crate::types::DocumentTargetDirection::Left | crate::types::DocumentTargetDirection::Up => {
            caret_offset == content_range.start
        }
        crate::types::DocumentTargetDirection::Right
        | crate::types::DocumentTargetDirection::Down => caret_offset == content_range.end,
    };
    is_boundary.then(|| node.clone())
}

fn document_inline_markup_node_touched_by_selection<'a>(
    node: &LinkedNode<'a>,
    current_range: &Range<usize>,
    proposed_range: &Range<usize>,
    candidate_offset: usize,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) = document_inline_markup_node_touched_by_selection(
            &child,
            current_range,
            proposed_range,
            candidate_offset,
        ) {
            return Some(target);
        }
    }

    let content_range = document_inline_markup_ranges(node)?.content;
    let pair_range = document_target_source_range(node);
    let overlaps_pair =
        proposed_range.start < pair_range.end && pair_range.start < proposed_range.end;
    let proposed_stays_inside_content =
        content_range.start <= proposed_range.start && proposed_range.end <= content_range.end;
    let current_stays_inside_content =
        content_range.start <= current_range.start && current_range.end <= content_range.end;
    let candidate_touches_pair =
        pair_range.start <= candidate_offset && candidate_offset <= pair_range.end;
    if candidate_touches_pair
        && overlaps_pair
        && (!proposed_stays_inside_content || !current_stays_inside_content)
    {
        return Some(node.clone());
    }

    None
}

fn document_inline_markup_text_entry_node_at_offset<'a>(
    node: &LinkedNode<'a>,
    source_offset: usize,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(target) =
            document_inline_markup_text_entry_node_at_offset(&child, source_offset)
        {
            return Some(target);
        }
    }

    document_inline_markup_ranges(node)?;
    if document_target_source_range(node).end == source_offset {
        return Some(node.clone());
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_inline_raw_trimmed_text_is_visual_navigation_transparent() {
        for (text, expected) in [("`alpha\nbeta`", true), ("```\nalpha\nbeta\n```", false)] {
            let source = Source::detached(text);
            let root = LinkedNode::new(source.root());
            let leaf = find_first_node_with_kind(&root, SyntaxKind::RawTrimmed)
                .expect("raw fixture should contain trimmed text");

            assert_eq!(
                document_inline_markup_leaf_is_transparent(&leaf),
                expected,
                "{text:?}"
            );
        }
    }

    fn find_first_node_with_kind<'a>(
        node: &LinkedNode<'a>,
        kind: SyntaxKind,
    ) -> Option<LinkedNode<'a>> {
        if node.kind() == kind {
            return Some(node.clone());
        }
        node.children()
            .find_map(|child| find_first_node_with_kind(&child, kind))
    }
}
