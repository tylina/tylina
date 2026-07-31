use std::ops::Range;

use tinymist_std::typst::TypstDocument;
use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast};

use super::caret::find_exact_caret_in_frame;
use crate::types::{DocumentTargetDirection, PagePoint, RenderedPositionKind};

#[derive(Debug, Clone)]
pub(crate) struct RenderedBlockRawLine {
    pub(crate) source_range: Range<usize>,
    pub(crate) position: PagePoint,
}

#[derive(Debug, Clone, Copy)]
struct RawLineStep {
    x: f64,
    y: f64,
    height: f64,
}

pub(crate) fn rendered_block_raw_blank_caret_positions(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    let Some(lines) = block_raw_text_lines_for_offset(source, cursor) else {
        return Vec::new();
    };
    let Some(index) = lines
        .iter()
        .position(|line| line.range().is_empty() && line.range().start == cursor)
    else {
        return Vec::new();
    };
    rendered_raw_line_position(document, &lines, index)
        .into_iter()
        .collect()
}

pub(crate) fn has_rendered_block_raw_blank_caret_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> bool {
    !rendered_block_raw_blank_caret_positions(document, source, cursor).is_empty()
}

pub(crate) fn rendered_block_raw_adjacent_line(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
    direction: DocumentTargetDirection,
) -> Option<RenderedBlockRawLine> {
    let lines = block_raw_text_lines_for_offset(source, cursor)?;
    let current_index = lines
        .iter()
        .position(|line| line.range().start <= cursor && cursor <= line.range().end)?;
    let destination_index = match direction {
        DocumentTargetDirection::Up => current_index.checked_sub(1)?,
        DocumentTargetDirection::Down => current_index.checked_add(1)?,
        DocumentTargetDirection::Left | DocumentTargetDirection::Right => return None,
    };
    let destination = lines.get(destination_index)?;
    Some(RenderedBlockRawLine {
        source_range: destination.range(),
        position: rendered_raw_line_position(document, &lines, destination_index)?,
    })
}

fn block_raw_text_lines_for_offset(source: &Source, cursor: usize) -> Option<Vec<LinkedNode<'_>>> {
    let raw = block_raw_node_for_offset(source, cursor)?;
    let lines = raw
        .children()
        .filter(|child| child.kind() == SyntaxKind::Text)
        .collect::<Vec<_>>();
    lines
        .iter()
        .any(|line| line.range().start <= cursor && cursor <= line.range().end)
        .then_some(lines)
}

fn block_raw_node_for_offset<'a>(source: &'a Source, cursor: usize) -> Option<LinkedNode<'a>> {
    let root = LinkedNode::new(source.root());
    [Side::Before, Side::After]
        .into_iter()
        .filter_map(|side| root.leaf_at(cursor, side))
        .find_map(|leaf| {
            let mut current = Some(leaf);
            while let Some(node) = current {
                if node.kind() == SyntaxKind::Raw
                    && node.get().cast::<ast::Raw>().is_some_and(|raw| raw.block())
                {
                    return Some(node);
                }
                current = node.parent().cloned();
            }
            None
        })
}

fn exact_line_start_position(document: &TypstDocument, line: &LinkedNode<'_>) -> Option<PagePoint> {
    if line.range().is_empty() {
        return None;
    }
    let TypstDocument::Paged(document) = document else {
        return None;
    };

    document
        .pages()
        .iter()
        .enumerate()
        .find_map(|(page_index, page)| {
            find_exact_caret_in_frame(&page.frame, line.span(), 0).map(|(point, height)| {
                PagePoint {
                    page_index,
                    x: point.x.to_pt(),
                    y: point.y.to_pt(),
                    height: height.to_pt(),
                    kind: RenderedPositionKind::Text,
                }
            })
        })
}

fn rendered_raw_line_position(
    document: &TypstDocument,
    lines: &[LinkedNode<'_>],
    index: usize,
) -> Option<PagePoint> {
    let line = lines.get(index)?;
    if !line.range().is_empty() {
        return exact_line_start_position(document, line);
    }

    let before = previous_rendered_raw_line(document, lines, index);
    let after = next_rendered_raw_line(document, lines, index + 1);
    let (origin, step) = match (before, after) {
        (Some(before), Some(after)) => (before, raw_line_step(before, after)?),
        (Some(before), None) => {
            let previous = previous_rendered_raw_line(document, lines, before.0)?;
            (before, raw_line_step(previous, before)?)
        }
        (None, Some(after)) => {
            let next = next_rendered_raw_line(document, lines, after.0 + 1)?;
            (after, raw_line_step(after, next)?)
        }
        (None, None) => return None,
    };
    raw_line_position(origin.1, step, index as isize - origin.0 as isize)
}

fn previous_rendered_raw_line(
    document: &TypstDocument,
    lines: &[LinkedNode<'_>],
    before: usize,
) -> Option<(usize, PagePoint)> {
    (0..before).rev().find_map(|index| {
        exact_line_start_position(document, &lines[index]).map(|position| (index, position))
    })
}

fn next_rendered_raw_line(
    document: &TypstDocument,
    lines: &[LinkedNode<'_>],
    after: usize,
) -> Option<(usize, PagePoint)> {
    (after..lines.len()).find_map(|index| {
        exact_line_start_position(document, &lines[index]).map(|position| (index, position))
    })
}

fn raw_line_step(start: (usize, PagePoint), end: (usize, PagePoint)) -> Option<RawLineStep> {
    let count = end.0.checked_sub(start.0)? as f64;
    if count <= 0.0 || start.1.page_index != end.1.page_index {
        return None;
    }
    let step_y = (end.1.y - start.1.y) / count;
    let step_x = (end.1.x - start.1.x) / count;
    let step_height = (end.1.height - start.1.height) / count;
    let minimum_text_height = start.1.height.min(end.1.height);
    if !step_x.is_finite()
        || !step_y.is_finite()
        || !step_height.is_finite()
        || step_y <= 0.0
        || minimum_text_height <= 0.0
        || step_y < minimum_text_height * 0.75
    {
        return None;
    }
    Some(RawLineStep {
        x: step_x,
        y: step_y,
        height: step_height,
    })
}

fn raw_line_position(origin: PagePoint, step: RawLineStep, count: isize) -> Option<PagePoint> {
    let count = count as f64;
    let position = PagePoint {
        page_index: origin.page_index,
        x: origin.x + step.x * count,
        y: origin.y + step.y * count,
        height: origin.height + step.height * count,
        kind: RenderedPositionKind::Text,
    };
    if position.x.is_finite()
        && position.y.is_finite()
        && position.height.is_finite()
        && position.height > 0.0
    {
        Some(position)
    } else {
        None
    }
}
