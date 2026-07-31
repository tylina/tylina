use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast};

use crate::{
    DocumentProgressiveInput, DocumentProgressiveInputKind, DocumentProgressiveInputState,
    SourceEditPlan, SourceMappingError, source_edit::document_marker_source_edit_plan,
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
        DocumentProgressiveInputKind::Heading
        | DocumentProgressiveInputKind::List
        | DocumentProgressiveInputKind::Enum
        | DocumentProgressiveInputKind::Term => {
            prepare_marker_input(source, range, &input.typed_text, input.kind)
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
        return safe_literal_input_plan(typed_text, DocumentProgressiveInputState::Cancel);
    }

    let promoted = escape_document_literal_input_except(typed_text, delimiter);
    let candidate = replace_range(source, range.clone(), &promoted);
    let candidate_range = range.start..range.start + promoted.len();
    if exact_paired_content_range(&candidate, candidate_range, syntax_kind)
        .is_some_and(|content| has_promotable_content(&candidate, content))
    {
        return input_plan(promoted, DocumentProgressiveInputState::Complete);
    }
    if let Some(plan) =
        repair_detached_inline_pair(source, range.clone(), typed_text, delimiter, syntax_kind)
    {
        return plan;
    }

    let escaped = escape_document_literal_input(typed_text);
    if !first_marker_is_markup_escape(source, range.clone(), &escaped) {
        if range_is_inline_raw_content(source, &range) {
            return input_plan(typed_text.to_owned(), DocumentProgressiveInputState::Cancel);
        }
        return input_plan(escaped, DocumentProgressiveInputState::Cancel);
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
        return safe_literal_input_plan(typed_text, DocumentProgressiveInputState::Cancel);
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
    if let Some(plan) =
        repair_detached_inline_pair(source, range.clone(), typed_text, '`', SyntaxKind::Raw)
    {
        return plan;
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

    let escaped = escape_document_literal_input(typed_text);
    if !first_marker_is_markup_escape(source, range.clone(), &escaped) {
        return input_plan(escaped, DocumentProgressiveInputState::Cancel);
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

fn repair_detached_inline_pair(
    source: &str,
    range: Range<usize>,
    typed_text: &str,
    delimiter: char,
    syntax_kind: SyntaxKind,
) -> Option<SourceEditPlan> {
    if typed_text.chars().next() != Some(delimiter)
        || source.get(range.clone())? != escape_document_literal_input(typed_text)
    {
        return None;
    }

    let escaped_marker = format!("\\{delimiter}");
    let marker_range = range.start..range.start + escaped_marker.len();
    if source.get(marker_range.clone())? != escaped_marker {
        return None;
    }

    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let current = root.leaf_at(marker_range.end, Side::Before)?;
    if current.kind() != SyntaxKind::Escape
        || current.range() != marker_range
        || ancestor_of_kind(&current, SyntaxKind::Markup).is_none()
    {
        return None;
    }

    let left_candidates =
        markup_escape_ranges(current.prev_leaf(), source, &escaped_marker, |node| {
            node.prev_leaf()
        });
    let right_candidates =
        markup_escape_ranges(current.next_leaf(), source, &escaped_marker, |node| {
            node.next_leaf()
        });
    let candidates = left_candidates
        .into_iter()
        .map(|opening| (opening, marker_range.clone()))
        .chain(
            right_candidates
                .into_iter()
                .map(|closing| (marker_range.clone(), closing)),
        );
    // Detached source does not retain pair identity. Never choose between two
    // independently valid AST reconstructions by source distance.
    let mut unique_plan = None;
    for (opening, closing) in candidates {
        let Some(plan) = detached_inline_pair_repair_plan(
            source,
            opening,
            closing,
            range.clone(),
            delimiter,
            syntax_kind,
        ) else {
            continue;
        };
        if unique_plan.is_some() {
            return None;
        }
        unique_plan = Some(plan);
    }
    unique_plan
}

fn detached_inline_pair_repair_plan(
    source: &str,
    opening: Range<usize>,
    closing: Range<usize>,
    requested_range: Range<usize>,
    delimiter: char,
    syntax_kind: SyntaxKind,
) -> Option<SourceEditPlan> {
    let pair = opening.start..closing.end;
    let content = source.get(opening.end..closing.start)?;
    let pair_replacement = format!("{delimiter}{content}{delimiter}");
    let replacement_end = pair.end.max(requested_range.end);
    let trailing_source = source.get(pair.end..replacement_end)?;
    let replacement = format!("{pair_replacement}{trailing_source}");
    let replacement_range = pair.start..replacement_end;
    let candidate = replace_range(source, replacement_range.clone(), &replacement);
    let candidate_range = pair.start..pair.start + pair_replacement.len();
    let content_range = match syntax_kind {
        SyntaxKind::Strong | SyntaxKind::Emph => {
            exact_paired_content_range(&candidate, candidate_range, syntax_kind)
        }
        SyntaxKind::Raw => exact_inline_raw_content_range(&candidate, candidate_range),
        _ => None,
    };
    if !content_range.is_some_and(|content| has_promotable_content(&candidate, content)) {
        return None;
    }

    let removed_before_caret =
        [&opening, &closing]
            .into_iter()
            .try_fold(0usize, |removed, marker| {
                if marker.end > requested_range.end {
                    return Some(removed);
                }
                removed.checked_add(marker.len().checked_sub(delimiter.len_utf8())?)
            })?;
    let selection_offset = requested_range
        .end
        .checked_sub(replacement_range.start)?
        .checked_sub(removed_before_caret)?;
    if selection_offset > replacement.len() {
        return None;
    }

    Some(SourceEditPlan {
        selection_offset: Some(selection_offset),
        replacement,
        blank_preview_source: None,
        trailing_separator: None,
        replace_start_offset: Some(replacement_range.start),
        replace_end_offset: Some(replacement_range.end),
        document_input_state: Some(DocumentProgressiveInputState::Complete),
    })
}

fn markup_escape_ranges<'a>(
    mut candidate: Option<LinkedNode<'a>>,
    source: &str,
    escaped_marker: &str,
    advance: impl Fn(&LinkedNode<'a>) -> Option<LinkedNode<'a>>,
) -> Vec<Range<usize>> {
    let mut ranges = Vec::new();
    while let Some(node) = candidate {
        if node.kind() == SyntaxKind::Escape
            && source
                .get(node.range())
                .is_some_and(|text| text == escaped_marker)
            && ancestor_of_kind(&node, SyntaxKind::Markup).is_some()
        {
            ranges.push(node.range());
        }
        candidate = advance(&node);
    }
    ranges
}

fn prepare_escape_input(source: &str, range: Range<usize>, typed_text: &str) -> SourceEditPlan {
    if !typed_text.starts_with('\\') {
        return safe_literal_input_plan(typed_text, DocumentProgressiveInputState::Cancel);
    }

    if typed_text == "\\" {
        if range_is_inline_raw_content(source, &range) {
            return input_plan(typed_text.to_owned(), DocumentProgressiveInputState::Cancel);
        }
        let replacement = "\\\\".to_owned();
        let candidate = replace_range(source, range.clone(), &replacement);
        let candidate_range = range.start..range.start + replacement.len();
        if has_exact_leaf(&candidate, candidate_range, SyntaxKind::Escape) {
            return input_plan(replacement, DocumentProgressiveInputState::Continue);
        }
        return safe_literal_input_plan(typed_text, DocumentProgressiveInputState::Cancel);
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
    if valid {
        input_plan(
            typed_text.to_owned(),
            DocumentProgressiveInputState::Complete,
        )
    } else {
        safe_literal_input_plan(typed_text, DocumentProgressiveInputState::Cancel)
    }
}

fn prepare_marker_input(
    source: &str,
    range: Range<usize>,
    typed_text: &str,
    kind: DocumentProgressiveInputKind,
) -> SourceEditPlan {
    let expected_marker = match kind {
        DocumentProgressiveInputKind::Heading => '=',
        DocumentProgressiveInputKind::List => '-',
        DocumentProgressiveInputKind::Enum => '+',
        DocumentProgressiveInputKind::Term => '/',
        _ => return safe_literal_input_plan(typed_text, DocumentProgressiveInputState::Cancel),
    };
    if typed_text.chars().eq([expected_marker]) {
        if range_is_inline_raw_content(source, &range) {
            return input_plan(typed_text.to_owned(), DocumentProgressiveInputState::Cancel);
        }
        let candidate = replace_range(source, range.clone(), typed_text);
        let candidate_end = range.start + typed_text.len();
        if let Some(mut plan) = document_marker_source_edit_plan(
            &candidate,
            range.start,
            candidate_end,
            typed_text,
            Some(kind),
        ) && map_marker_plan_offsets(&mut plan, &range, candidate_end, source.len())
        {
            plan.document_input_state = Some(DocumentProgressiveInputState::Complete);
            return plan;
        }
    }

    safe_literal_input_plan(typed_text, DocumentProgressiveInputState::Cancel)
}

fn map_marker_plan_offsets(
    plan: &mut SourceEditPlan,
    source_range: &Range<usize>,
    candidate_end: usize,
    source_len: usize,
) -> bool {
    let Some(start) = plan.replace_start_offset else {
        return plan.replace_end_offset.is_none();
    };
    let Some(end) = plan.replace_end_offset else {
        return false;
    };
    let Some(mapped_start) =
        map_marker_candidate_offset(start, source_range, candidate_end, source_len)
    else {
        return false;
    };
    let Some(mapped_end) =
        map_marker_candidate_offset(end, source_range, candidate_end, source_len)
    else {
        return false;
    };
    if mapped_start > mapped_end {
        return false;
    }
    plan.replace_start_offset = Some(mapped_start);
    plan.replace_end_offset = Some(mapped_end);
    true
}

fn map_marker_candidate_offset(
    offset: usize,
    source_range: &Range<usize>,
    candidate_end: usize,
    source_len: usize,
) -> Option<usize> {
    if offset <= source_range.start {
        return Some(offset);
    }
    let removed_len = source_range.end.checked_sub(source_range.start)?;
    let candidate_len = candidate_end.checked_sub(source_range.start)?;
    if offset < candidate_end {
        return None;
    }
    let mapped = offset.checked_add(removed_len.checked_sub(candidate_len)?)?;
    (mapped <= source_len).then_some(mapped)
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
    Some((replacement, header.len() + 1))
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

fn range_is_inline_raw_content(source: &str, range: &Range<usize>) -> bool {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let Some(leaf) = root
        .leaf_at(range.start, Side::Before)
        .or_else(|| root.leaf_at(range.start, Side::After))
    else {
        return false;
    };
    let Some(raw) = ancestor_of_kind(&leaf, SyntaxKind::Raw) else {
        return false;
    };
    if raw.cast::<ast::Raw>().is_none_or(|raw| raw.block()) {
        return false;
    }
    let Some(opening) = raw.leftmost_leaf() else {
        return false;
    };
    let Some(closing) = raw.rightmost_leaf() else {
        return false;
    };
    opening.range().end <= range.start && range.end <= closing.range().start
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

fn escape_document_literal_input(typed_text: &str) -> String {
    escape_document_literal_input_except(typed_text, '\0')
}

fn escape_document_literal_input_except(typed_text: &str, literal: char) -> String {
    let mut escaped = String::with_capacity(typed_text.len() + 2);
    for character in typed_text.chars() {
        if character != literal
            && matches!(
                character,
                '*' | '_' | '`' | '<' | '@' | '=' | '-' | '+' | '/' | '$' | '\\' | '#' | '[' | ']'
            )
        {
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
        selection_offset: Some(replacement.len()),
        replacement,
        blank_preview_source: None,
        trailing_separator: None,
        replace_start_offset: None,
        replace_end_offset: None,
        document_input_state: Some(state),
    }
}

fn safe_literal_input_plan(
    typed_text: &str,
    state: DocumentProgressiveInputState,
) -> SourceEditPlan {
    input_plan(escape_document_literal_input(typed_text), state)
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
