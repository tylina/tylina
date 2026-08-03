use std::ops::Range;

use tinymist_std::typst::TypstDocument;
use typst::{
    layout::{Frame, FrameItem, Point},
    syntax::{LinkedNode, Side, Source, Span, SyntaxKind, ast},
    text::TextItem,
};

use super::caret::{find_exact_caret_in_frame, text_caret_bottom_y};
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

#[derive(Debug, Clone, Copy)]
struct RenderedRawTextRun<'a> {
    origin: Point,
    text: &'a TextItem,
    reported_start: usize,
    reported_end: usize,
}

#[derive(Debug, Clone, Copy)]
struct PositionedRawTextRun<'a> {
    run: RenderedRawTextRun<'a>,
    source_start: usize,
    source_end: usize,
}

#[derive(Debug, Default)]
struct RawVisualOccurrence<'a> {
    runs: Vec<PositionedRawTextRun<'a>>,
    source_end: usize,
}

pub(crate) fn rendered_block_raw_caret_positions(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    let Some(lines) = block_raw_text_lines_for_offset(source, cursor) else {
        return Vec::new();
    };
    if let Some(index) = lines
        .iter()
        .position(|line| line.range().is_empty() && line.range().start == cursor)
    {
        return rendered_raw_line_position(document, &lines, index)
            .into_iter()
            .collect();
    }
    let Some(line) = lines.iter().find(|line| {
        !line.range().is_empty() && line.range().start <= cursor && cursor <= line.range().end
    }) else {
        return Vec::new();
    };
    let line_range = line.range();
    let line_offset = cursor.saturating_sub(line_range.start);
    let TypstDocument::Paged(document) = document else {
        return Vec::new();
    };

    document
        .pages()
        .iter()
        .enumerate()
        .flat_map(|(page_index, page)| {
            rendered_raw_text_caret_positions_in_frame(
                &page.frame,
                line.span(),
                line_range.len(),
                line_offset,
                page_index,
            )
        })
        .collect()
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

pub(crate) fn nearest_rendered_block_raw_line_caret(
    document: &TypstDocument,
    source: &Source,
    line: &RenderedBlockRawLine,
    preferred_x: f64,
) -> Option<(usize, PagePoint)> {
    let lines = block_raw_text_lines_for_offset(source, line.source_range.start)?;
    let source_line = lines
        .iter()
        .find(|candidate| candidate.range() == line.source_range)?;
    if source_line.range().is_empty() {
        return Some((line.source_range.start, line.position));
    }
    let TypstDocument::Paged(document) = document else {
        return None;
    };
    let page = document.pages().get(line.position.page_index)?;
    let occurrences =
        raw_visual_occurrences_in_frame(&page.frame, source_line.span(), line.source_range.len());
    let occurrence = occurrences.iter().min_by(|left, right| {
        raw_occurrence_distance(left, source_line.span(), line.position).total_cmp(
            &raw_occurrence_distance(right, source_line.span(), line.position),
        )
    })?;

    nearest_raw_visual_occurrence_caret(
        occurrence,
        source,
        source_line.span(),
        &line.source_range,
        line.position.page_index,
        preferred_x,
    )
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
                    occurrence_id: None,
                    caret_affinity: None,
                }
            })
        })
}

fn rendered_raw_text_caret_positions_in_frame(
    frame: &Frame,
    span: Span,
    source_len: usize,
    source_offset: usize,
    page_index: usize,
) -> Vec<PagePoint> {
    raw_visual_occurrences_in_frame(frame, span, source_len)
        .iter()
        .filter_map(|occurrence| {
            raw_visual_occurrence_caret(occurrence, span, source_offset, page_index)
        })
        .collect()
}

fn raw_visual_occurrences_in_frame(
    frame: &Frame,
    span: Span,
    source_len: usize,
) -> Vec<RawVisualOccurrence<'_>> {
    let mut rendered_runs = Vec::new();
    collect_rendered_raw_text_runs(frame, span, Point::zero(), &mut rendered_runs);

    let mut occurrences: Vec<RawVisualOccurrence<'_>> = Vec::new();
    for run in rendered_runs {
        let continues = occurrences.last().is_some_and(|occurrence| {
            occurrence.source_end < source_len
                && occurrence
                    .runs
                    .last()
                    .is_some_and(|previous| raw_text_runs_are_adjacent(previous.run, run))
        });
        if !continues {
            occurrences.push(RawVisualOccurrence::default());
        }

        let occurrence = occurrences
            .last_mut()
            .expect("a raw text run always creates an occurrence");
        // Typst syntax highlighting can reset token-local span offsets inside
        // one raw line. Exact frame adjacency proves that these runs continue
        // the same AST Text child before we rebase them onto canonical slots.
        let source_start = if occurrence.runs.is_empty() {
            run.reported_start
        } else {
            run.reported_start.max(occurrence.source_end)
        };
        let source_end = source_start + run.reported_end.saturating_sub(run.reported_start);
        occurrence.runs.push(PositionedRawTextRun {
            run,
            source_start,
            source_end,
        });
        occurrence.source_end = source_end;
    }

    occurrences
}

fn collect_rendered_raw_text_runs<'a>(
    frame: &'a Frame,
    span: Span,
    origin: Point,
    runs: &mut Vec<RenderedRawTextRun<'a>>,
) {
    for &(position, ref item) in frame.items() {
        let item_origin = origin + position;
        match item {
            FrameItem::Group(group) => {
                collect_rendered_raw_text_runs(&group.frame, span, item_origin, runs);
            }
            FrameItem::Text(text) => {
                let mut reported_start = usize::MAX;
                let mut reported_end = 0;
                for glyph in &text.glyphs {
                    if glyph.span.0 != span {
                        continue;
                    }
                    let glyph_start = usize::from(glyph.span.1);
                    reported_start = reported_start.min(glyph_start);
                    reported_end = reported_end.max(glyph_start + glyph.range().len());
                }
                if reported_start != usize::MAX && reported_end > reported_start {
                    runs.push(RenderedRawTextRun {
                        origin: item_origin,
                        text,
                        reported_start,
                        reported_end,
                    });
                }
            }
            _ => {}
        }
    }
}

fn raw_text_runs_are_adjacent(
    previous: RenderedRawTextRun<'_>,
    next: RenderedRawTextRun<'_>,
) -> bool {
    let previous_end_x = previous.origin.x + previous.text.width();
    next.origin.x.approx_eq(previous_end_x) && next.origin.y.approx_eq(previous.origin.y)
}

fn raw_visual_occurrence_caret(
    occurrence: &RawVisualOccurrence<'_>,
    span: Span,
    source_offset: usize,
    page_index: usize,
) -> Option<PagePoint> {
    let positioned = occurrence
        .runs
        .iter()
        .find(|run| run.source_start <= source_offset && source_offset < run.source_end)
        .or_else(|| {
            occurrence
                .runs
                .last()
                .filter(|run| source_offset == run.source_end)
        })?;
    let run_offset = positioned.run.reported_start + source_offset - positioned.source_start;
    let mut point = positioned.run.origin;

    for glyph in &positioned.run.text.glyphs {
        let width = glyph.x_advance.at(positioned.run.text.size);
        if glyph.span.0 == span {
            let glyph_start = usize::from(glyph.span.1);
            let glyph_end = glyph_start + glyph.range().len();
            if (glyph_start..=glyph_end).contains(&run_offset) {
                let clamped = run_offset.clamp(glyph_start, glyph_end);
                let ratio = if glyph_end > glyph_start {
                    (clamped - glyph_start) as f64 / (glyph_end - glyph_start) as f64
                } else {
                    0.0
                };
                point.x += width * ratio;
                point.y = text_caret_bottom_y(positioned.run.text, point.y);
                return Some(PagePoint {
                    page_index,
                    x: point.x.to_pt(),
                    y: point.y.to_pt(),
                    height: positioned.run.text.size.to_pt(),
                    kind: RenderedPositionKind::Text,
                    occurrence_id: None,
                    caret_affinity: None,
                });
            }
        }
        point.x += width;
    }

    None
}

fn raw_occurrence_distance(
    occurrence: &RawVisualOccurrence<'_>,
    span: Span,
    line_start: PagePoint,
) -> f64 {
    let Some(position) = raw_visual_occurrence_caret(occurrence, span, 0, line_start.page_index)
    else {
        return f64::INFINITY;
    };
    let vertical = position.y - line_start.y;
    let horizontal = position.x - line_start.x;
    vertical * vertical * 16.0 + horizontal * horizontal
}

fn nearest_raw_visual_occurrence_caret(
    occurrence: &RawVisualOccurrence<'_>,
    source: &Source,
    span: Span,
    source_range: &Range<usize>,
    page_index: usize,
    preferred_x: f64,
) -> Option<(usize, PagePoint)> {
    let mut best: Option<(usize, PagePoint, f64)> = None;
    for positioned in &occurrence.runs {
        let mut point = positioned.run.origin;
        for glyph in &positioned.run.text.glyphs {
            let width = glyph.x_advance.at(positioned.run.text.size);
            if glyph.span.0 == span {
                let glyph_start = positioned.source_start
                    + usize::from(glyph.span.1).saturating_sub(positioned.run.reported_start);
                let glyph_end = glyph_start + glyph.range().len();
                for source_offset in glyph_start..=glyph_end.min(source_range.len()) {
                    let absolute_offset = source_range.start + source_offset;
                    if !source.text().is_char_boundary(absolute_offset) {
                        continue;
                    }
                    let ratio = if glyph_end > glyph_start {
                        (source_offset - glyph_start) as f64 / (glyph_end - glyph_start) as f64
                    } else {
                        0.0
                    };
                    let mut candidate_point = point;
                    candidate_point.x += width * ratio;
                    candidate_point.y = text_caret_bottom_y(positioned.run.text, candidate_point.y);
                    let candidate = PagePoint {
                        page_index,
                        x: candidate_point.x.to_pt(),
                        y: candidate_point.y.to_pt(),
                        height: positioned.run.text.size.to_pt(),
                        kind: RenderedPositionKind::Text,
                        occurrence_id: None,
                        caret_affinity: None,
                    };
                    let distance = (candidate.x - preferred_x).abs();
                    if best
                        .as_ref()
                        .is_none_or(|(_, _, best_distance)| distance < *best_distance)
                    {
                        best = Some((absolute_offset, candidate, distance));
                    }
                }
            }
            point.x += width;
        }
    }

    best.map(|(offset, position, _)| (offset, position))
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
        occurrence_id: None,
        caret_affinity: None,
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
