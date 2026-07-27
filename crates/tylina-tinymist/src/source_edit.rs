use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast};

use crate::{SourceEditPlan, SourceMappingError};

const TRAILING_SOURCE_SEPARATOR: &str = " ";
const NON_RENDERING_SOURCE_BOUNDARY: &str = ";";
const NON_RENDERING_CONTENT_BOUNDARY: &str = "#[]";

/// Prepares a source replacement without interpreting Typst syntax in the renderer.
///
/// Open-ended expressions such as identifiers, field accesses, and references need
/// a lexical boundary when the replacement would otherwise absorb or attach to the
/// following source. At end of file we also add a boundary so the caret leaves the
/// expression at a safe insertion point.
pub fn prepare_source_edit(
    source: &str,
    start_offset: usize,
    end_offset: usize,
    replacement: &str,
) -> Result<SourceEditPlan, SourceMappingError> {
    validate_source_edit_range(source, start_offset, end_offset)?;

    let mut candidate =
        String::with_capacity(source.len() - (end_offset - start_offset) + replacement.len());
    candidate.push_str(&source[..start_offset]);
    candidate.push_str(replacement);
    candidate.push_str(&source[end_offset..]);

    let replacement_end = start_offset + replacement.len();
    if let Some(plan) = heading_marker_plan(&candidate, start_offset, replacement_end) {
        return Ok(plan);
    }
    if let Some(plan) = empty_list_marker_plan(&candidate, start_offset, replacement_end) {
        return Ok(plan);
    }
    if let Some(plan) =
        incomplete_term_marker_plan(&candidate, start_offset, replacement_end, replacement)
    {
        return Ok(plan);
    }
    if let Some(plan) =
        detached_markup_pair_text_plan(source, &candidate, start_offset, end_offset, replacement)
    {
        return Ok(plan);
    }
    if let Some(plan) = absorbed_markup_text_plan(
        source,
        &candidate,
        start_offset,
        end_offset,
        replacement_end,
        replacement,
    ) {
        return Ok(plan);
    }

    let needs_separator =
        source_edit_ends_with_open_expression(&candidate, start_offset, replacement_end);
    let trailing_separator = needs_separator.then(|| TRAILING_SOURCE_SEPARATOR.to_owned());

    Ok(SourceEditPlan {
        replacement: match &trailing_separator {
            Some(separator) => format!("{replacement}{separator}"),
            None => replacement.to_owned(),
        },
        blank_preview_source: None,
        trailing_separator,
        selection_offset: None,
        replace_start_offset: None,
        replace_end_offset: None,
        document_input_state: None,
    })
}

pub(crate) fn source_edit_requires_text_input_planning(
    source: &Source,
    root: &LinkedNode,
    source_offset: usize,
) -> bool {
    if source_offset > source.text().len() || !source.text().is_char_boundary(source_offset) {
        return false;
    }

    let adjacent_pair = adjacent_closed_markup_pair(root, source_offset);
    let has_adjacent_code = has_adjacent_embedded_code_expression(root, source_offset);
    if adjacent_pair.is_none() && !has_adjacent_code {
        return false;
    }

    let probe = "a";
    let mut candidate = String::with_capacity(source.text().len() + probe.len());
    candidate.push_str(&source.text()[..source_offset]);
    candidate.push_str(probe);
    candidate.push_str(&source.text()[source_offset..]);
    if let Some(pair) = adjacent_pair
        && !candidate_preserves_markup_pair(&candidate, &pair)
    {
        return true;
    }

    has_adjacent_code
        && absorbed_markup_text_boundary(&candidate, source_offset, source_offset + probe.len())
            .is_some()
}

#[derive(Clone)]
struct AdjacentMarkupPair {
    kind: SyntaxKind,
    range: Range<usize>,
}

fn adjacent_closed_markup_pair(
    root: &LinkedNode,
    source_offset: usize,
) -> Option<AdjacentMarkupPair> {
    let leaf = root.leaf_at(source_offset, Side::Before)?;
    let mut current = Some(leaf);
    while let Some(node) = current {
        if node.range().end == source_offset && is_inline_markup_pair(&node) {
            return Some(AdjacentMarkupPair {
                kind: node.kind(),
                range: node.range(),
            });
        }
        current = node.parent().cloned();
    }
    None
}

fn is_inline_markup_pair(node: &LinkedNode) -> bool {
    matches!(node.kind(), SyntaxKind::Strong | SyntaxKind::Emph)
        || (node.kind() == SyntaxKind::Raw
            && node.cast::<ast::Raw>().is_some_and(|raw| !raw.block()))
}

fn candidate_preserves_markup_pair(candidate: &str, expected: &AdjacentMarkupPair) -> bool {
    let source = Source::detached(candidate);
    let root = LinkedNode::new(source.root());
    adjacent_closed_markup_pair(&root, expected.range.end)
        .is_some_and(|pair| pair.kind == expected.kind && pair.range == expected.range)
}

fn detached_markup_pair_text_plan(
    source: &str,
    candidate: &str,
    start_offset: usize,
    end_offset: usize,
    replacement: &str,
) -> Option<SourceEditPlan> {
    if replacement.is_empty() || source.get(start_offset..end_offset) != Some(replacement) {
        return None;
    }

    let mut original = String::with_capacity(source.len() - (end_offset - start_offset));
    original.push_str(&source[..start_offset]);
    original.push_str(&source[end_offset..]);
    let original_source = Source::detached(&original);
    let original_root = LinkedNode::new(original_source.root());
    let pair = adjacent_closed_markup_pair(&original_root, start_offset)?;
    if candidate_preserves_markup_pair(candidate, &pair) {
        return None;
    }

    let replacement = format!("{NON_RENDERING_CONTENT_BOUNDARY}{replacement}");
    Some(SourceEditPlan {
        selection_offset: Some(replacement.len()),
        replacement,
        blank_preview_source: None,
        trailing_separator: None,
        replace_start_offset: Some(start_offset),
        replace_end_offset: Some(end_offset),
        document_input_state: None,
    })
}

fn has_adjacent_embedded_code_expression(root: &LinkedNode, source_offset: usize) -> bool {
    let Some(text_leaf) = root.leaf_at(source_offset, Side::Before) else {
        return false;
    };
    if text_leaf.kind() != SyntaxKind::Text || text_leaf.range().end != source_offset {
        return false;
    }

    let text_start = text_leaf.range().start;
    let Some(previous_leaf) = text_leaf.prev_leaf() else {
        return false;
    };
    let mut current = Some(previous_leaf);
    while let Some(node) = current {
        if node.range().end == text_start && node.get().cast::<ast::Expr>().is_some() {
            let Some(leftmost) = node.leftmost_leaf() else {
                return false;
            };
            if leftmost.prev_leaf().is_some_and(|leaf| {
                leaf.kind() == SyntaxKind::Hash && leaf.range().end == node.range().start
            }) {
                return true;
            }
        }
        current = node.parent().cloned();
    }

    false
}

fn absorbed_markup_text_plan(
    source: &str,
    candidate: &str,
    start_offset: usize,
    end_offset: usize,
    replacement_end: usize,
    replacement: &str,
) -> Option<SourceEditPlan> {
    if replacement.is_empty() || source.get(start_offset..end_offset) != Some(replacement) {
        return None;
    }

    let boundary = absorbed_markup_text_boundary(candidate, start_offset, replacement_end)?;
    let suffix = candidate.get(boundary..replacement_end)?;
    let replacement = format!("{NON_RENDERING_SOURCE_BOUNDARY}{suffix}");
    Some(SourceEditPlan {
        selection_offset: Some(replacement.len()),
        replacement,
        blank_preview_source: None,
        trailing_separator: None,
        replace_start_offset: Some(boundary),
        replace_end_offset: Some(end_offset),
        document_input_state: None,
    })
}

fn absorbed_markup_text_boundary(
    candidate: &str,
    replacement_start: usize,
    replacement_end: usize,
) -> Option<usize> {
    if replacement_start >= replacement_end || replacement_end > candidate.len() {
        return None;
    }

    let source = Source::detached(candidate);
    let root = LinkedNode::new(source.root());
    let leaf = root.leaf_at(replacement_end, Side::Before)?;
    if leaf.range().start > replacement_start || leaf.range().end < replacement_end {
        return None;
    }

    let mut current = Some(leaf);
    while let Some(node) = current {
        if node.kind() == SyntaxKind::FieldAccess
            && node.range().start < replacement_start
            && node.range().end >= replacement_end
        {
            let receiver = node.children().next()?;
            if receiver.range().end < replacement_start {
                return Some(receiver.range().end);
            }
        }
        current = node.parent().cloned();
    }

    None
}

fn empty_list_marker_plan(
    candidate: &str,
    replacement_start: usize,
    replacement_end: usize,
) -> Option<SourceEditPlan> {
    let source = Source::detached(candidate);
    let root = LinkedNode::new(source.root());
    let marker = root.leaf_at(replacement_end, Side::Before)?;
    let item_kind = match marker.kind() {
        SyntaxKind::ListMarker => SyntaxKind::ListItem,
        SyntaxKind::EnumMarker => SyntaxKind::EnumItem,
        _ => return None,
    };
    let marker_range = marker.range();
    if marker_range != (replacement_start..replacement_end)
        || ancestor_of_kind(&marker, item_kind).is_none()
    {
        return None;
    }

    let following = root.leaf_at(marker_range.end, Side::After);
    if following.is_some_and(|node| {
        node.kind() == SyntaxKind::Space
            && node.range().start == marker_range.end
            && source_slice_is_inline_space(candidate, node.range())
    }) {
        return None;
    }

    let marker_source = &candidate[marker_range.clone()];
    Some(SourceEditPlan {
        replacement: format!("{marker_source} "),
        blank_preview_source: None,
        trailing_separator: None,
        selection_offset: Some(marker_source.encode_utf16().count() + 1),
        replace_start_offset: Some(marker_range.start),
        replace_end_offset: Some(replacement_end),
        document_input_state: None,
    })
}

fn heading_marker_plan(
    candidate: &str,
    replacement_start: usize,
    replacement_end: usize,
) -> Option<SourceEditPlan> {
    let source = Source::detached(candidate);
    let root = LinkedNode::new(source.root());
    let leaf = root.leaf_at(replacement_end, Side::Before)?;

    if leaf.kind() == SyntaxKind::HeadingMarker {
        let marker_range = leaf.range();
        if marker_range.start > replacement_start || marker_range.end != replacement_end {
            return None;
        }
        ancestor_of_kind(&leaf, SyntaxKind::Heading)?;
        return create_heading_marker_plan(candidate, &root, marker_range.clone(), marker_range);
    }

    if leaf.range() != (replacement_start..replacement_end) {
        return None;
    }
    let heading = ancestor_of_kind(&leaf, SyntaxKind::Heading)?;
    let marker = heading
        .children()
        .find(|child| child.kind() == SyntaxKind::HeadingMarker)?;
    let marker_range = marker.range();
    let gap = marker_range.end..replacement_start;
    if marker_range.end > replacement_start || !source_range_is_trivia(&heading, &gap) {
        return None;
    }

    let merged_marker = format!(
        "{}{}",
        &candidate[marker_range.clone()],
        &candidate[replacement_start..replacement_end]
    );
    let mut normalized = String::with_capacity(candidate.len() - gap.len());
    normalized.push_str(&candidate[..marker_range.start]);
    normalized.push_str(&merged_marker);
    normalized.push_str(&candidate[replacement_end..]);
    let normalized_source = Source::detached(&normalized);
    let normalized_root = LinkedNode::new(normalized_source.root());
    let normalized_end = marker_range.start + merged_marker.len();
    let normalized_marker = normalized_root.leaf_at(normalized_end, Side::Before)?;
    if normalized_marker.kind() != SyntaxKind::HeadingMarker
        || normalized_marker.range() != (marker_range.start..normalized_end)
        || ancestor_of_kind(&normalized_marker, SyntaxKind::Heading).is_none()
    {
        return None;
    }

    let separator = if gap.is_empty() { " " } else { &candidate[gap] };
    Some(SourceEditPlan {
        replacement: format!("{merged_marker}{separator}"),
        blank_preview_source: None,
        trailing_separator: None,
        selection_offset: Some(
            merged_marker.encode_utf16().count() + separator.encode_utf16().count(),
        ),
        replace_start_offset: Some(marker_range.start),
        replace_end_offset: Some(replacement_end),
        document_input_state: None,
    })
}

fn create_heading_marker_plan(
    candidate: &str,
    root: &LinkedNode,
    marker_range: Range<usize>,
    requested_range: Range<usize>,
) -> Option<SourceEditPlan> {
    let following = root.leaf_at(marker_range.end, Side::After);
    if following.is_some_and(|node| {
        node.kind() == SyntaxKind::Space
            && node.range().start == marker_range.end
            && source_slice_is_inline_space(candidate, node.range())
    }) {
        return None;
    }
    let marker = &candidate[marker_range.clone()];
    let replacement = format!("{marker} ");

    Some(SourceEditPlan {
        selection_offset: Some(replacement.encode_utf16().count()),
        replacement,
        blank_preview_source: None,
        trailing_separator: None,
        replace_start_offset: Some(marker_range.start),
        replace_end_offset: Some(requested_range.end),
        document_input_state: None,
    })
}

fn ancestor_of_kind<'a>(node: &LinkedNode<'a>, kind: SyntaxKind) -> Option<LinkedNode<'a>> {
    let mut current = Some(node.clone());
    while let Some(candidate) = current {
        if candidate.kind() == kind {
            return Some(candidate);
        }
        current = candidate.parent().cloned();
    }
    None
}

fn source_range_is_trivia(node: &LinkedNode, range: &Range<usize>) -> bool {
    if range.is_empty() || node.range().end <= range.start || node.range().start >= range.end {
        return true;
    }
    if node.children().next().is_none() {
        return node.kind().is_trivia();
    }
    node.children()
        .all(|child| source_range_is_trivia(&child, range))
}

fn source_slice_is_inline_space(candidate: &str, range: Range<usize>) -> bool {
    candidate[range]
        .chars()
        .all(|character| character == ' ' || character == '\t')
}

fn incomplete_term_marker_plan(
    candidate: &str,
    replacement_start: usize,
    replacement_end: usize,
    replacement: &str,
) -> Option<SourceEditPlan> {
    let source = Source::detached(candidate);
    let root = LinkedNode::new(source.root());
    let marker = root.leaf_at(replacement_end, Side::Before)?;
    if marker.kind() != SyntaxKind::TermMarker
        || marker.range() != (replacement_start..replacement_end)
    {
        return None;
    }

    let mut current = marker.parent().cloned();
    let term_item = loop {
        let node = current?;
        if node.kind() == SyntaxKind::TermItem {
            break node;
        }
        current = node.parent().cloned();
    };
    if term_item
        .children()
        .any(|child| child.kind() == SyntaxKind::Colon)
    {
        return None;
    }

    let replacement = format!("{replacement} :");
    Some(SourceEditPlan {
        selection_offset: Some(replacement.encode_utf16().count() - 1),
        replacement,
        blank_preview_source: None,
        trailing_separator: None,
        replace_start_offset: None,
        replace_end_offset: None,
        document_input_state: None,
    })
}

fn validate_source_edit_range(
    source: &str,
    start_offset: usize,
    end_offset: usize,
) -> Result<(), SourceMappingError> {
    if start_offset > end_offset
        || end_offset > source.len()
        || !source.is_char_boundary(start_offset)
        || !source.is_char_boundary(end_offset)
    {
        return Err(SourceMappingError::new(
            "source edit range is not a valid UTF-8 range",
        ));
    }

    Ok(())
}

fn source_edit_ends_with_open_expression(
    candidate: &str,
    replacement_start: usize,
    replacement_end: usize,
) -> bool {
    if replacement_start == replacement_end || replacement_end > candidate.len() {
        return false;
    }

    let source = Source::detached(candidate);
    let root = LinkedNode::new(source.root());
    let Some(leaf) = root.leaf_at(replacement_end, Side::Before) else {
        return false;
    };

    let mut current = Some(leaf);
    let mut open_expression = None;
    while let Some(node) = current {
        let range = node.range();
        if range.start >= replacement_start
            && range.start < replacement_end
            && range.end >= replacement_end
            && is_open_ended_source_edit_node(node.kind())
        {
            open_expression = Some(node.clone());
        }
        current = node.parent().cloned();
    }

    let Some(open_expression) = open_expression else {
        return false;
    };
    if replacement_end == candidate.len() || open_expression.range().end > replacement_end {
        return true;
    }

    let open_start = open_expression.range().start;
    let mut parent = open_expression.parent().cloned();
    while let Some(node) = parent {
        let range = node.range();
        if range.start < replacement_start || range.start > open_start {
            break;
        }
        if range.end > replacement_end && is_attached_source_edit_node(node.kind()) {
            return true;
        }
        parent = node.parent().cloned();
    }

    false
}

fn is_open_ended_source_edit_node(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        SyntaxKind::Ident
            | SyntaxKind::FieldAccess
            | SyntaxKind::Ref
            | SyntaxKind::MathIdent
            | SyntaxKind::MathFieldAccess
    )
}

fn is_attached_source_edit_node(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        SyntaxKind::FieldAccess | SyntaxKind::FuncCall | SyntaxKind::MathCall
    )
}
