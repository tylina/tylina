use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast};

use crate::{
    DocumentProgressiveInput, DocumentProgressiveInputKind, DocumentProgressiveInputState,
    SourceEditPlan, SourceMappingError,
};

/// Plans the canonical representation of a renderer-tracked Document character session.
///
/// `typed_text` is the exact platform input while `source[start..end]` is the safe,
/// synchronously escaped representation currently stored in canonical source. Structure
/// promotion only happens when Typst parses the unescaped candidate as the exact paired node.
pub fn prepare_document_progressive_input(
    source: &str,
    start_offset: usize,
    end_offset: usize,
    input: &DocumentProgressiveInput,
) -> Result<SourceEditPlan, SourceMappingError> {
    validate_range(source, start_offset, end_offset)?;
    if input.typed_text.is_empty() {
        return Err(SourceMappingError::new(
            "document progressive input must contain typed text",
        ));
    }

    let range = start_offset..end_offset;
    let plan = match input.kind {
        DocumentProgressiveInputKind::Strong => {
            prepare_delimited_input(source, range, &input.typed_text, '*', SyntaxKind::Strong)
        }
        DocumentProgressiveInputKind::Emph => {
            prepare_delimited_input(source, range, &input.typed_text, '_', SyntaxKind::Emph)
        }
        DocumentProgressiveInputKind::Raw => prepare_raw_input(source, range, &input.typed_text),
        DocumentProgressiveInputKind::Escape => {
            prepare_escape_input(source, range, &input.typed_text)
        }
    };
    Ok(plan)
}

fn prepare_delimited_input(
    source: &str,
    range: Range<usize>,
    typed_text: &str,
    delimiter: char,
    syntax_kind: SyntaxKind,
) -> SourceEditPlan {
    if !typed_text.starts_with(delimiter) {
        return input_plan(typed_text.to_owned(), DocumentProgressiveInputState::Cancel);
    }

    let candidate = replace_range(source, range.clone(), typed_text);
    let candidate_range = range.start..range.start + typed_text.len();
    if exact_paired_content_range(&candidate, candidate_range, syntax_kind)
        .is_some_and(|content| has_promotable_content(&candidate, content))
    {
        return input_plan(
            typed_text.to_owned(),
            DocumentProgressiveInputState::Complete,
        );
    }

    let escaped = escape_delimiter(typed_text, delimiter);
    if !first_marker_is_markup_escape(source, range.clone(), &escaped) {
        return input_plan(typed_text.to_owned(), DocumentProgressiveInputState::Cancel);
    }

    let after_open = typed_text[delimiter.len_utf8()..].chars().next();
    let attempted_close = typed_text[delimiter.len_utf8()..]
        .chars()
        .any(|character| character == delimiter);
    let state = if after_open.is_some_and(char::is_whitespace)
        || typed_text.contains('\n')
        || attempted_close
    {
        DocumentProgressiveInputState::Cancel
    } else {
        DocumentProgressiveInputState::Continue
    };
    input_plan(escaped, state)
}

fn prepare_raw_input(source: &str, range: Range<usize>, typed_text: &str) -> SourceEditPlan {
    if !typed_text.starts_with('`') {
        return input_plan(typed_text.to_owned(), DocumentProgressiveInputState::Cancel);
    }

    let candidate = replace_range(source, range.clone(), typed_text);
    let candidate_range = range.start..range.start + typed_text.len();
    if exact_inline_raw_content_range(&candidate, candidate_range)
        .is_some_and(|content| has_promotable_content(&candidate, content))
    {
        return input_plan(
            typed_text.to_owned(),
            DocumentProgressiveInputState::Complete,
        );
    }

    if typed_text.ends_with('\n') {
        if let Some((replacement, selection_offset)) =
            completed_fenced_raw(source, range.clone(), typed_text)
        {
            return SourceEditPlan {
                selection_offset: Some(selection_offset),
                replacement,
                blank_preview_source: None,
                trailing_separator: None,
                replace_start_offset: None,
                replace_end_offset: None,
                document_input_state: Some(DocumentProgressiveInputState::Complete),
            };
        }
    }

    let escaped = escape_delimiter(typed_text, '`');
    if !first_marker_is_markup_escape(source, range.clone(), &escaped) {
        return input_plan(typed_text.to_owned(), DocumentProgressiveInputState::Cancel);
    }

    let opening_len = typed_text
        .chars()
        .take_while(|character| *character == '`')
        .count();
    let after_open = typed_text[opening_len..].chars().next();
    let can_continue = if opening_len == 1 {
        !typed_text.contains('\n')
            && !after_open.is_some_and(char::is_whitespace)
            && !typed_text[1..].contains('`')
    } else if opening_len == 2 && typed_text.len() == 2 {
        true
    } else if opening_len >= 3 && !typed_text.contains('\n') {
        hypothetical_fenced_raw_is_valid(source, range, typed_text, opening_len)
    } else {
        false
    };

    input_plan(
        escaped,
        if can_continue {
            DocumentProgressiveInputState::Continue
        } else {
            DocumentProgressiveInputState::Cancel
        },
    )
}

fn prepare_escape_input(source: &str, range: Range<usize>, typed_text: &str) -> SourceEditPlan {
    if !typed_text.starts_with('\\') {
        return input_plan(typed_text.to_owned(), DocumentProgressiveInputState::Cancel);
    }

    if typed_text == "\\" {
        let replacement = "\\\\".to_owned();
        let candidate = replace_range(source, range.clone(), &replacement);
        let candidate_range = range.start..range.start + replacement.len();
        if has_exact_leaf(&candidate, candidate_range, SyntaxKind::Escape) {
            return input_plan(replacement, DocumentProgressiveInputState::Continue);
        }
        return input_plan(typed_text.to_owned(), DocumentProgressiveInputState::Cancel);
    }

    let candidate = replace_range(source, range.clone(), typed_text);
    let parsed = Source::detached(&candidate);
    let root = LinkedNode::new(parsed.root());
    let first = root.leaf_at(range.start, Side::After);
    let valid = first.is_some_and(|leaf| {
        leaf.range().start == range.start
            && matches!(leaf.kind(), SyntaxKind::Escape | SyntaxKind::Linebreak)
            && ancestor_of_kind(&leaf, SyntaxKind::Markup).is_some()
    });
    input_plan(
        typed_text.to_owned(),
        if valid {
            DocumentProgressiveInputState::Complete
        } else {
            DocumentProgressiveInputState::Cancel
        },
    )
}

fn completed_fenced_raw(
    source: &str,
    range: Range<usize>,
    typed_text: &str,
) -> Option<(String, usize)> {
    let header = typed_text.strip_suffix('\n')?;
    let opening_len = header
        .chars()
        .take_while(|character| *character == '`')
        .count();
    if opening_len < 3 {
        return None;
    }
    let delimiter = "`".repeat(opening_len);
    let replacement = format!("{header}\n\n{delimiter}");
    let candidate = replace_range(source, range.clone(), &replacement);
    let candidate_range = range.start..range.start + replacement.len();
    if !exact_raw_is_block(&candidate, candidate_range) {
        return None;
    }
    Some((replacement, header.encode_utf16().count() + 1))
}

fn hypothetical_fenced_raw_is_valid(
    source: &str,
    range: Range<usize>,
    typed_text: &str,
    opening_len: usize,
) -> bool {
    let delimiter = "`".repeat(opening_len);
    let replacement = format!("{typed_text}\n\n{delimiter}");
    let candidate = replace_range(source, range.clone(), &replacement);
    exact_raw_is_block(&candidate, range.start..range.start + replacement.len())
}

fn exact_paired_content_range(
    source: &str,
    range: Range<usize>,
    kind: SyntaxKind,
) -> Option<Range<usize>> {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let node = find_exact_node(&root, &range, kind)?;
    let opening = node.leftmost_leaf()?;
    let closing = node.rightmost_leaf()?;
    let delimiter_kind = match kind {
        SyntaxKind::Strong => SyntaxKind::Star,
        SyntaxKind::Emph => SyntaxKind::Underscore,
        _ => return None,
    };
    (opening.kind() == delimiter_kind
        && closing.kind() == delimiter_kind
        && opening.range() != closing.range())
    .then(|| opening.range().end..closing.range().start)
}

fn exact_inline_raw_content_range(source: &str, range: Range<usize>) -> Option<Range<usize>> {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let node = find_exact_node(&root, &range, SyntaxKind::Raw)?;
    if node.cast::<ast::Raw>().is_some_and(|raw| raw.block()) {
        return None;
    }
    let opening = node.leftmost_leaf()?;
    let closing = node.rightmost_leaf()?;
    (opening.kind() == SyntaxKind::RawDelim
        && closing.kind() == SyntaxKind::RawDelim
        && opening.range() != closing.range()
        && opening.len() == 1
        && closing.len() == 1)
        .then(|| opening.range().end..closing.range().start)
}

fn exact_raw_is_block(source: &str, range: Range<usize>) -> bool {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let Some(node) = find_exact_node(&root, &range, SyntaxKind::Raw) else {
        return false;
    };
    node.cast::<ast::Raw>().is_some_and(|raw| raw.block())
}

fn first_marker_is_markup_escape(source: &str, range: Range<usize>, replacement: &str) -> bool {
    let candidate = replace_range(source, range.clone(), replacement);
    let marker_range = range.start..range.start + 2;
    let parsed = Source::detached(&candidate);
    let root = LinkedNode::new(parsed.root());
    root.leaf_at(marker_range.end, Side::Before)
        .is_some_and(|leaf| {
            leaf.kind() == SyntaxKind::Escape
                && leaf.range() == marker_range
                && ancestor_of_kind(&leaf, SyntaxKind::Markup).is_some()
        })
}

fn has_exact_leaf(source: &str, range: Range<usize>, kind: SyntaxKind) -> bool {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    root.leaf_at(range.end, Side::Before)
        .is_some_and(|leaf| leaf.kind() == kind && leaf.range() == range)
}

fn find_exact_node<'a>(
    node: &LinkedNode<'a>,
    range: &Range<usize>,
    kind: SyntaxKind,
) -> Option<LinkedNode<'a>> {
    if node.kind() == kind && node.range() == *range {
        return Some(node.clone());
    }
    node.children()
        .find_map(|child| find_exact_node(&child, range, kind))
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

fn has_promotable_content(source: &str, range: Range<usize>) -> bool {
    !range.is_empty()
        && source[range]
            .chars()
            .next()
            .is_some_and(|character| !character.is_whitespace())
}

fn escape_delimiter(typed_text: &str, delimiter: char) -> String {
    let mut escaped = String::with_capacity(typed_text.len() + 2);
    for character in typed_text.chars() {
        if character == delimiter {
            escaped.push('\\');
        }
        escaped.push(character);
    }
    escaped
}

fn replace_range(source: &str, range: Range<usize>, replacement: &str) -> String {
    let mut candidate = String::with_capacity(source.len() - range.len() + replacement.len());
    candidate.push_str(&source[..range.start]);
    candidate.push_str(replacement);
    candidate.push_str(&source[range.end..]);
    candidate
}

fn input_plan(replacement: String, state: DocumentProgressiveInputState) -> SourceEditPlan {
    SourceEditPlan {
        selection_offset: Some(replacement.encode_utf16().count()),
        replacement,
        blank_preview_source: None,
        trailing_separator: None,
        replace_start_offset: None,
        replace_end_offset: None,
        document_input_state: Some(state),
    }
}

fn validate_range(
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
            "document progressive input range is not a valid UTF-8 range",
        ));
    }
    Ok(())
}
