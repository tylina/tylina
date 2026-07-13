use typst::syntax::{LinkedNode, Side, Source, SyntaxKind};

use crate::{SourceEditPlan, SourceMappingError};

const TRAILING_SOURCE_SEPARATOR: &str = " ";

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
    if let Some(plan) =
        incomplete_term_marker_plan(&candidate, start_offset, replacement_end, replacement)
    {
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
        trailing_separator,
        selection_offset: None,
    })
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
        trailing_separator: None,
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
