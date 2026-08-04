use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast, is_newline};

use crate::{
    SourceMappingError,
    source::{nearest_char_boundary, position_for_offset, source_line_bounds},
    types::{
        DocumentTarget, DocumentTargetContext, DocumentTargetDirection, DocumentTargetKind,
        SourceRange,
    },
};

pub(crate) fn document_vertical_navigation_offset(
    source: &Source,
    root: &LinkedNode,
    candidate_offset: usize,
    context: DocumentTargetContext,
) -> Option<usize> {
    if context.intent.is_some()
        || context.selected_start_offset != context.selected_end_offset
        || !matches!(
            context.direction,
            DocumentTargetDirection::Up | DocumentTargetDirection::Down
        )
    {
        return None;
    }

    let origin_offset = nearest_char_boundary(source.text(), context.selected_start_offset);
    let (candidate_line_start, candidate_line_end) =
        source_line_bounds(source.text(), candidate_offset);
    let candidate_content_start =
        source_line_content_start(root, candidate_line_start, candidate_line_end);
    // A source-line probe can land before AST-owned indentation when the
    // origin is an empty paragraph. Resolve from the line's semantic start.
    if candidate_offset < candidate_content_start
        && vertical_offset_advances(origin_offset, candidate_content_start, context.direction)
    {
        return Some(candidate_content_start);
    }

    let paragraph_break = [Side::Before, Side::After]
        .into_iter()
        .filter_map(|side| root.leaf_at(candidate_offset, side))
        .find(|leaf| {
            let range = leaf.range();
            leaf.kind() == SyntaxKind::Parbreak
                && range.start < candidate_offset
                && candidate_offset < range.end
        })?;
    let range = paragraph_break.range();
    if document_paragraph_break_is_at_content_block_boundary(&paragraph_break)
        || (context.direction == DocumentTargetDirection::Up && range.start == 0)
    {
        return None;
    }

    let crosses_break = match context.direction {
        DocumentTargetDirection::Up => origin_offset >= range.end,
        DocumentTargetDirection::Down => origin_offset <= range.start,
        DocumentTargetDirection::Left | DocumentTargetDirection::Right => false,
    };
    if !crosses_break {
        return None;
    }

    let (origin_line_start, origin_line_end) = source_line_bounds(source.text(), origin_offset);
    let origin_content_start = source_line_navigation_content_start(
        root,
        origin_line_start,
        origin_line_end,
        origin_offset,
    )
    .min(origin_offset);
    let origin_column = source.text()[origin_content_start..origin_offset]
        .encode_utf16()
        .count();
    let destination_boundary = match context.direction {
        DocumentTargetDirection::Up => range.start,
        DocumentTargetDirection::Down => range.end,
        DocumentTargetDirection::Left | DocumentTargetDirection::Right => return None,
    };
    let (destination_line_start, destination_line_end) =
        source_line_bounds(source.text(), destination_boundary);
    let destination_content_start =
        source_line_content_start(root, destination_line_start, destination_line_end);
    let destination_offset = source_offset_at_utf16_column(
        source.text(),
        destination_content_start,
        destination_line_end,
        origin_column,
    );

    (destination_offset != candidate_offset).then_some(destination_offset)
}

fn vertical_offset_advances(
    origin_offset: usize,
    destination_offset: usize,
    direction: DocumentTargetDirection,
) -> bool {
    match direction {
        DocumentTargetDirection::Up => destination_offset < origin_offset,
        DocumentTargetDirection::Down => destination_offset > origin_offset,
        DocumentTargetDirection::Left | DocumentTargetDirection::Right => false,
    }
}

fn source_line_content_start(root: &LinkedNode, line_start: usize, line_end: usize) -> usize {
    if let Some(delimiter_start) = block_raw_delimiter_start_on_line(root, line_start, line_end) {
        return delimiter_start;
    }

    let mut content_start = line_start;
    loop {
        let Some(leading_leaf) = root.leaf_at(content_start, Side::After) else {
            return content_start;
        };
        let range = leading_leaf.range();
        // Typst owns leading indentation either as Space or as the tail of
        // the Parbreak immediately before this source line.
        let is_leading_space = leading_leaf.kind() == SyntaxKind::Space
            && range.start <= content_start
            && content_start < range.end;
        let is_indentation_owned_by_paragraph_break = leading_leaf.kind() == SyntaxKind::Parbreak
            && range.start <= content_start
            && content_start < range.end;
        if (!is_leading_space && !is_indentation_owned_by_paragraph_break) || range.end > line_end {
            return content_start;
        }
        content_start = range.end;
    }
}

fn block_raw_delimiter_start_on_line(
    root: &LinkedNode,
    line_start: usize,
    line_end: usize,
) -> Option<usize> {
    let mut leaf = root.leaf_at(line_start, Side::After)?;
    loop {
        let range = leaf.range();
        if range.start > line_end {
            return None;
        }
        if leaf.kind() == SyntaxKind::RawDelim
            && line_start <= range.start
            && range.start <= line_end
            && leaf
                .parent()
                .and_then(|parent| parent.get().cast::<ast::Raw>())
                .is_some_and(|raw| raw.block())
        {
            return Some(range.start);
        }
        if range.end > line_end && leaf.kind() != SyntaxKind::RawTrimmed {
            return None;
        }
        leaf = leaf.next_leaf()?;
    }
}

fn source_line_navigation_content_start(
    root: &LinkedNode,
    line_start: usize,
    line_end: usize,
    probe_offset: usize,
) -> usize {
    let indentation_end = source_line_content_start(root, line_start, line_end);
    let Some(mut current) = root
        .leaf_at(probe_offset, Side::Before)
        .or_else(|| root.leaf_at(probe_offset, Side::After))
    else {
        return indentation_end;
    };

    let mut content_start = indentation_end;
    loop {
        if current.kind() == SyntaxKind::Markup
            && current.parent_kind() == Some(SyntaxKind::ContentBlock)
        {
            let range = current.range();
            if line_start <= range.start && range.start <= probe_offset {
                content_start = content_start.max(range.start);
            }
        }
        let Some(parent) = current.parent().cloned() else {
            break;
        };
        current = parent;
    }
    content_start
}

pub(crate) fn document_paragraph_break_is_at_content_block_boundary(
    paragraph_break: &LinkedNode,
) -> bool {
    let paragraph_range = paragraph_break.range();
    let mut current = paragraph_break.parent().cloned();
    while let Some(node) = current {
        if node.kind() == SyntaxKind::Markup && node.parent_kind() == Some(SyntaxKind::ContentBlock)
        {
            let body_range = node.range();
            return paragraph_range.start <= body_range.start
                || paragraph_range.end >= body_range.end;
        }
        current = node.parent().cloned();
    }
    false
}

fn source_offset_at_utf16_column(
    source: &str,
    line_start: usize,
    line_end: usize,
    column: usize,
) -> usize {
    let mut offset = line_start;
    let mut current_column = 0;
    while offset < line_end && current_column < column {
        let Some(character) = source[offset..line_end].chars().next() else {
            break;
        };
        current_column += character.len_utf16();
        offset += character.len_utf8();
    }
    offset
}

pub(crate) fn document_paragraph_break_deletion_target(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    caret_offset: usize,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    if context.selected_start_offset != context.selected_end_offset {
        return Ok(None);
    }

    let side = match context.direction {
        DocumentTargetDirection::Left => Side::Before,
        DocumentTargetDirection::Right => Side::After,
        DocumentTargetDirection::Up | DocumentTargetDirection::Down => return Ok(None),
    };
    let Some(paragraph_break) = root.leaf_at(caret_offset, side) else {
        return Ok(None);
    };
    let range = paragraph_break.range();
    let owns_caret = match context.direction {
        DocumentTargetDirection::Left => range.start < caret_offset && caret_offset <= range.end,
        DocumentTargetDirection::Right => range.start <= caret_offset && caret_offset < range.end,
        DocumentTargetDirection::Up | DocumentTargetDirection::Down => false,
    };
    if paragraph_break.kind() != SyntaxKind::Parbreak || !owns_caret {
        return Ok(None);
    }
    let deletion_range = match context.direction {
        DocumentTargetDirection::Left => {
            paragraph_break_deletion_start(source.text(), range.start, caret_offset)..caret_offset
        }
        DocumentTargetDirection::Right => {
            caret_offset..paragraph_break_deletion_end(source.text(), caret_offset, range.end)
        }
        DocumentTargetDirection::Up | DocumentTargetDirection::Down => unreachable!(),
    };

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: SourceRange {
            file_path: file_path.to_owned(),
            start: position_for_offset(source, file_path, deletion_range.start)?,
            end: position_for_offset(source, file_path, deletion_range.end)?,
        },
        text_edit_range: None,
        inline_markups: Vec::new(),
        open_ended: false,
        placeholder_anchor: false,
        text_input_planning: false,
    }))
}

fn paragraph_break_deletion_start(
    source: &str,
    paragraph_break_start: usize,
    caret_offset: usize,
) -> usize {
    let newline_ends = newline_end_offsets(source, paragraph_break_start, caret_offset);
    if newline_ends.is_empty() {
        return paragraph_break_start;
    }
    if newline_ends.len() <= 2 {
        return paragraph_break_start;
    }

    // Typst greedily owns every adjacent blank source line as one Parbreak.
    // Preserve the earlier complete break and expose at most the trailing
    // two newline boundaries so consecutive default Enter edits remain reachable.
    let preserved_newline_count = newline_ends.len().saturating_sub(2).max(2);
    newline_ends[preserved_newline_count - 1]
}

fn paragraph_break_deletion_end(
    source: &str,
    caret_offset: usize,
    paragraph_break_end: usize,
) -> usize {
    let newline_ends = newline_end_offsets(source, caret_offset, paragraph_break_end);
    if newline_ends.len() <= 2 {
        return paragraph_break_end;
    }

    newline_ends[1]
}

fn newline_end_offsets(source: &str, start: usize, end: usize) -> Vec<usize> {
    let Some(text) = source.get(start..end) else {
        return Vec::new();
    };
    let mut newline_ends = Vec::new();
    let mut characters = text.char_indices().peekable();
    while let Some((offset, character)) = characters.next() {
        if !is_newline(character) {
            continue;
        }

        let mut end = offset + character.len_utf8();
        if character == '\r'
            && let Some(&(next_offset, '\n')) = characters.peek()
        {
            characters.next();
            end = next_offset + '\n'.len_utf8();
        }
        newline_ends.push(start + end);
    }
    newline_ends
}
