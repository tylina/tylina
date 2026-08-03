use std::collections::HashSet;

use tinymist_std::typst::TypstDocument;
use tinymist_world::debug_loc::SourceSpanOffset;
use typst::{
    World,
    layout::{Abs, Frame, FrameItem, Point, Size, Transform},
    syntax::{FileId, Source},
    visualize::Geometry,
};
use typst_layout::PagedDocument;

use crate::{
    rendered::{nearest_source_span_offsets, text_caret_bottom_y},
    types::{
        DocumentTargetDirection, DocumentVisualNavigationGranularity, PagePoint,
        RenderedPositionKind, RenderedVisualNavigationOrigin,
    },
};

#[derive(Debug, Clone, Copy)]
struct VisualBand {
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
    has_text: bool,
}

impl VisualBand {
    fn center(self) -> f64 {
        (self.top + self.bottom) / 2.0
    }

    fn height(self) -> f64 {
        self.bottom - self.top
    }

    fn merge(&mut self, other: Self) {
        self.left = self.left.min(other.left);
        self.right = self.right.max(other.right);
        self.top = self.top.min(other.top);
        self.bottom = self.bottom.max(other.bottom);
        self.has_text |= other.has_text;
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct VisualNavigationHit {
    pub(crate) start: SourceSpanOffset,
    pub(crate) end: SourceSpanOffset,
    pub(crate) use_end: bool,
    pub(crate) origin_position: PagePoint,
    pub(crate) position: PagePoint,
    pub(crate) preferred_x: f64,
}

pub(crate) fn visual_navigation_hit<W: World>(
    world: &W,
    document: &TypstDocument,
    origin: RenderedVisualNavigationOrigin,
    preferred_x: Option<f64>,
    direction: DocumentTargetDirection,
    granularity: DocumentVisualNavigationGranularity,
    allowed_source_ids: Option<&HashSet<FileId>>,
) -> Option<VisualNavigationHit> {
    let TypstDocument::Paged(document) = document else {
        return None;
    };
    let origin_page = document.pages().get(origin.page_index)?;
    let origin_lines = visual_lines_in_frame(world, &origin_page.frame, allowed_source_ids);
    let origin_center = origin.y - origin.height / 2.0;
    let origin_line_index = origin_lines
        .iter()
        .enumerate()
        .min_by(|(_, left), (_, right)| {
            vertical_distance_to_band(origin_center, **left)
                .total_cmp(&vertical_distance_to_band(origin_center, **right))
        })
        .map(|(index, _)| index)?;

    let (page_index, line, x, use_end, retained_preferred_x) = match granularity {
        DocumentVisualNavigationGranularity::Character => {
            let (page_index, line) = adjacent_visual_line(
                world,
                document,
                origin.page_index,
                origin_line_index,
                &origin_lines,
                direction,
                allowed_source_ids,
            )?;
            let x = preferred_x.filter(|x| x.is_finite()).unwrap_or(origin.x);
            (page_index, line, x, false, x)
        }
        DocumentVisualNavigationGranularity::VisualLine => {
            let line = origin_lines[origin_line_index];
            match direction {
                DocumentTargetDirection::Left => {
                    (origin.page_index, line, line.left, false, line.left)
                }
                DocumentTargetDirection::Right => {
                    (origin.page_index, line, line.right, true, line.right)
                }
                DocumentTargetDirection::Up | DocumentTargetDirection::Down => return None,
            }
        }
        DocumentVisualNavigationGranularity::Document => {
            let (page_index, line, use_end) = match direction {
                DocumentTargetDirection::Up => {
                    first_visual_line(world, document, allowed_source_ids)
                        .map(|(page_index, line)| (page_index, line, false))?
                }
                DocumentTargetDirection::Down => {
                    last_visual_line(world, document, allowed_source_ids)
                        .map(|(page_index, line)| (page_index, line, true))?
                }
                DocumentTargetDirection::Left | DocumentTargetDirection::Right => return None,
            };
            let x = if use_end { line.right } else { line.left };
            (page_index, line, x, use_end, x)
        }
    };
    let click = Point::new(Abs::pt(x), Abs::pt(line.center()));
    let page = &document.pages()[page_index];
    let (start, end) = nearest_source_span_offsets(world, &page.frame, click, allowed_source_ids)?;

    Some(VisualNavigationHit {
        start,
        end,
        use_end,
        origin_position: PagePoint {
            page_index: origin.page_index,
            x: origin.x,
            y: origin_lines[origin_line_index].bottom,
            height: origin_lines[origin_line_index].height(),
            kind: if origin_lines[origin_line_index].has_text {
                RenderedPositionKind::Text
            } else {
                RenderedPositionKind::Element
            },
            occurrence_id: None,
            caret_affinity: None,
        },
        position: PagePoint {
            page_index,
            x,
            y: line.bottom,
            height: line.height(),
            kind: if line.has_text {
                RenderedPositionKind::Text
            } else {
                RenderedPositionKind::Element
            },
            occurrence_id: None,
            caret_affinity: None,
        },
        preferred_x: retained_preferred_x,
    })
}

fn adjacent_visual_line<W: World>(
    world: &W,
    document: &PagedDocument,
    origin_page_index: usize,
    origin_line_index: usize,
    origin_lines: &[VisualBand],
    direction: DocumentTargetDirection,
    allowed_source_ids: Option<&HashSet<FileId>>,
) -> Option<(usize, VisualBand)> {
    match direction {
        DocumentTargetDirection::Down => {
            if let Some(line) = origin_lines.get(origin_line_index + 1) {
                Some((origin_page_index, *line))
            } else {
                ((origin_page_index + 1)..document.pages().len()).find_map(|page_index| {
                    visual_lines_in_frame(
                        world,
                        &document.pages()[page_index].frame,
                        allowed_source_ids,
                    )
                    .into_iter()
                    .next()
                    .map(|line| (page_index, line))
                })
            }
        }
        DocumentTargetDirection::Up => {
            if origin_line_index > 0 {
                Some((origin_page_index, origin_lines[origin_line_index - 1]))
            } else {
                (0..origin_page_index).rev().find_map(|page_index| {
                    visual_lines_in_frame(
                        world,
                        &document.pages()[page_index].frame,
                        allowed_source_ids,
                    )
                    .into_iter()
                    .next_back()
                    .map(|line| (page_index, line))
                })
            }
        }
        DocumentTargetDirection::Left | DocumentTargetDirection::Right => None,
    }
}

fn first_visual_line<W: World>(
    world: &W,
    document: &PagedDocument,
    allowed_source_ids: Option<&HashSet<FileId>>,
) -> Option<(usize, VisualBand)> {
    document
        .pages()
        .iter()
        .enumerate()
        .find_map(|(page_index, page)| {
            visual_lines_in_frame(world, &page.frame, allowed_source_ids)
                .into_iter()
                .next()
                .map(|line| (page_index, line))
        })
}

fn last_visual_line<W: World>(
    world: &W,
    document: &PagedDocument,
    allowed_source_ids: Option<&HashSet<FileId>>,
) -> Option<(usize, VisualBand)> {
    document
        .pages()
        .iter()
        .enumerate()
        .rev()
        .find_map(|(page_index, page)| {
            visual_lines_in_frame(world, &page.frame, allowed_source_ids)
                .into_iter()
                .next_back()
                .map(|line| (page_index, line))
        })
}

pub(crate) fn rendered_text_path_stays_on_adjacent_rows(
    document: &TypstDocument,
    source: &Source,
    origin_offset: usize,
    destination_offset: usize,
    origin_position: PagePoint,
    destination_position: PagePoint,
) -> bool {
    let TypstDocument::Paged(document) = document else {
        return false;
    };
    let path_start = origin_offset.min(destination_offset);
    let path_end = origin_offset.max(destination_offset);
    if path_start == path_end {
        return false;
    }

    let first_page = origin_position
        .page_index
        .min(destination_position.page_index);
    let last_page = origin_position
        .page_index
        .max(destination_position.page_index);
    !document
        .pages()
        .iter()
        .enumerate()
        .skip(first_page)
        .take(last_page - first_page + 1)
        .any(|(page_index, page)| {
            frame_has_intermediate_text_row(
                &page.frame,
                Transform::identity(),
                source,
                path_start,
                path_end,
                page_index,
                origin_position,
                destination_position,
            )
        })
}

#[allow(clippy::too_many_arguments)]
fn frame_has_intermediate_text_row(
    frame: &Frame,
    transform: Transform,
    source: &Source,
    path_start: usize,
    path_end: usize,
    page_index: usize,
    origin_position: PagePoint,
    destination_position: PagePoint,
) -> bool {
    for &(mut pos, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                let child_transform = transform
                    .pre_concat(Transform::translate(pos.x, pos.y))
                    .pre_concat(group.transform);
                if frame_has_intermediate_text_row(
                    &group.frame,
                    child_transform,
                    source,
                    path_start,
                    path_end,
                    page_index,
                    origin_position,
                    destination_position,
                ) {
                    return true;
                }
            }
            FrameItem::Text(text) => {
                let bottom = text_caret_bottom_y(text, pos.y);
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let (span, span_offset) = glyph.span;
                    if span.id() != Some(source.id()) {
                        pos.x += width;
                        continue;
                    }
                    let Some(node) = source.find(span) else {
                        pos.x += width;
                        continue;
                    };
                    let glyph_start = node.range().start + usize::from(span_offset);
                    let glyph_end = glyph_start + glyph.range().len();
                    let intersects_path = path_start < glyph_end && glyph_start < path_end;
                    if intersects_path
                        && let Some(band) = transformed_band(
                            Point::new(pos.x, bottom - text.size),
                            Size::new(width, text.size),
                            transform,
                            true,
                        )
                        && !position_contains_band(page_index, band, origin_position)
                        && !position_contains_band(page_index, band, destination_position)
                    {
                        return true;
                    }
                    pos.x += width;
                }
            }
            FrameItem::Shape(_, _)
            | FrameItem::Image(_, _, _)
            | FrameItem::Link(_, _)
            | FrameItem::Tag(_) => {}
        }
    }

    false
}

fn position_contains_band(page_index: usize, band: VisualBand, position: PagePoint) -> bool {
    page_index == position.page_index
        && bands_overlap(
            band,
            VisualBand {
                left: position.x,
                right: position.x,
                top: position.y - position.height,
                bottom: position.y,
                has_text: position.kind == RenderedPositionKind::Text,
            },
        )
}

fn visual_lines_in_frame<W: World>(
    world: &W,
    frame: &Frame,
    allowed_source_ids: Option<&HashSet<FileId>>,
) -> Vec<VisualBand> {
    let mut text_bands = Vec::new();
    let mut element_bands = Vec::new();
    collect_visual_bands(
        world,
        frame,
        Transform::identity(),
        allowed_source_ids,
        &mut text_bands,
        &mut element_bands,
    );

    let mut lines = merge_visual_bands(text_bands);
    for band in merge_visual_bands(element_bands) {
        if lines.iter().any(|line| bands_overlap(*line, band)) {
            continue;
        }
        lines.push(band);
    }
    lines.sort_by(|left, right| left.center().total_cmp(&right.center()));
    lines
}

fn collect_visual_bands<W: World>(
    world: &W,
    frame: &Frame,
    transform: Transform,
    allowed_source_ids: Option<&HashSet<FileId>>,
    text_bands: &mut Vec<VisualBand>,
    element_bands: &mut Vec<VisualBand>,
) {
    for &(pos, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                let transform = transform
                    .pre_concat(Transform::translate(pos.x, pos.y))
                    .pre_concat(group.transform);
                collect_visual_bands(
                    world,
                    &group.frame,
                    transform,
                    allowed_source_ids,
                    text_bands,
                    element_bands,
                );
            }
            FrameItem::Text(text) => {
                if !text.glyphs.iter().any(|glyph| {
                    glyph.span.0.id().is_some_and(|id| {
                        allowed_source_ids.is_none_or(|allowed| allowed.contains(&id))
                            && world
                                .source(id)
                                .ok()
                                .is_some_and(|source| source.find(glyph.span.0).is_some())
                    })
                }) {
                    continue;
                }
                let bottom = text_caret_bottom_y(text, pos.y);
                if let Some(band) = transformed_band(
                    Point::new(pos.x, bottom - text.size),
                    Size::new(text.width(), text.size),
                    transform,
                    true,
                ) {
                    text_bands.push(band);
                }
            }
            FrameItem::Shape(shape, span) => {
                let Geometry::Rect(size) = shape.geometry else {
                    continue;
                };
                if source_span_is_allowed(world, *span, allowed_source_ids)
                    && let Some(band) = transformed_band(pos, size, transform, false)
                {
                    element_bands.push(band);
                }
            }
            FrameItem::Image(_, size, span) => {
                if source_span_is_allowed(world, *span, allowed_source_ids)
                    && let Some(band) = transformed_band(pos, *size, transform, false)
                {
                    element_bands.push(band);
                }
            }
            FrameItem::Link(_, _) | FrameItem::Tag(_) => {}
        }
    }
}

fn source_span_is_allowed<W: World>(
    world: &W,
    span: typst::syntax::Span,
    allowed_source_ids: Option<&HashSet<FileId>>,
) -> bool {
    span.id().is_some_and(|id| {
        allowed_source_ids.is_none_or(|allowed| allowed.contains(&id))
            && world
                .source(id)
                .ok()
                .is_some_and(|source| source.find(span).is_some())
    })
}

fn transformed_band(
    origin: Point,
    size: Size,
    transform: Transform,
    has_text: bool,
) -> Option<VisualBand> {
    let end = Point::new(origin.x + size.x, origin.y + size.y);
    let points = [
        origin,
        Point::new(end.x, origin.y),
        end,
        Point::new(origin.x, end.y),
    ]
    .map(|point| point.transform(transform));
    let top = points
        .iter()
        .map(|point| point.y.to_pt())
        .fold(f64::INFINITY, f64::min);
    let bottom = points
        .iter()
        .map(|point| point.y.to_pt())
        .fold(f64::NEG_INFINITY, f64::max);
    let left = points
        .iter()
        .map(|point| point.x.to_pt())
        .fold(f64::INFINITY, f64::min);
    let right = points
        .iter()
        .map(|point| point.x.to_pt())
        .fold(f64::NEG_INFINITY, f64::max);
    (left.is_finite()
        && right.is_finite()
        && right >= left
        && top.is_finite()
        && bottom.is_finite()
        && bottom > top)
        .then_some(VisualBand {
            left,
            right,
            top,
            bottom,
            has_text,
        })
}

fn merge_visual_bands(mut bands: Vec<VisualBand>) -> Vec<VisualBand> {
    bands.sort_by(|left, right| left.center().total_cmp(&right.center()));
    let mut merged: Vec<VisualBand> = Vec::new();
    for band in bands {
        if let Some(line) = merged.last_mut()
            && bands_overlap(*line, band)
        {
            line.merge(band);
        } else {
            merged.push(band);
        }
    }
    merged
}

fn bands_overlap(left: VisualBand, right: VisualBand) -> bool {
    let overlap = left.bottom.min(right.bottom) - left.top.max(right.top);
    overlap > left.height().min(right.height()) * 0.25
}

fn vertical_distance_to_band(y: f64, band: VisualBand) -> f64 {
    if y < band.top {
        band.top - y
    } else if y > band.bottom {
        y - band.bottom
    } else {
        0.0
    }
}
