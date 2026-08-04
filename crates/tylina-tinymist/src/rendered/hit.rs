use std::collections::HashSet;

use tinymist_world::debug_loc::SourceSpanOffset;
use typst::{
    World,
    layout::{Frame, FrameItem, Point, Rect, Size, Transform},
    syntax::{FileId, SyntaxKind},
    visualize::FillRule,
};

use crate::rendered::text_caret_bottom_y;

#[derive(Debug, Clone, Copy)]
struct PhysicalPoint {
    x: f64,
    y: f64,
}

impl PhysicalPoint {
    fn from_typst(point: Point) -> Self {
        Self {
            x: point.x.to_pt(),
            y: point.y.to_pt(),
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct NearestHit {
    vertical_distance_squared: f64,
    distance_squared: f64,
    kind_priority: u8,
    start: SourceSpanOffset,
    end: SourceSpanOffset,
}

pub(crate) fn nearest_source_span_offsets<W: World>(
    world: &W,
    frame: &Frame,
    click: Point,
    allowed_source_ids: Option<&HashSet<FileId>>,
) -> Option<(SourceSpanOffset, SourceSpanOffset)> {
    if !click.x.to_pt().is_finite() || !click.y.to_pt().is_finite() {
        return None;
    }

    let mut nearest = None;
    find_nearest_in_frame(
        world,
        frame,
        click,
        PhysicalPoint::from_typst(click),
        Transform::identity(),
        allowed_source_ids,
        &mut nearest,
    );
    nearest.map(|hit| (hit.start, hit.end))
}

pub(crate) fn exact_source_span_offsets<W: World>(
    world: &W,
    frame: &Frame,
    click: Point,
    allowed_source_ids: Option<&HashSet<FileId>>,
) -> Option<(SourceSpanOffset, SourceSpanOffset)> {
    if !click.x.to_pt().is_finite() || !click.y.to_pt().is_finite() {
        return None;
    }

    let physical_click = PhysicalPoint::from_typst(click);
    find_exact_in_frame(
        world,
        frame,
        click,
        physical_click,
        Transform::identity(),
        allowed_source_ids,
        ExactHitKind::Text,
    )
    .or_else(|| {
        find_exact_in_frame(
            world,
            frame,
            click,
            physical_click,
            Transform::identity(),
            allowed_source_ids,
            ExactHitKind::NonText,
        )
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ExactHitKind {
    Text,
    NonText,
}

fn find_exact_in_frame<W: World>(
    world: &W,
    frame: &Frame,
    local_click: Point,
    physical_click: PhysicalPoint,
    transform: Transform,
    allowed_source_ids: Option<&HashSet<FileId>>,
    hit_kind: ExactHitKind,
) -> Option<(SourceSpanOffset, SourceSpanOffset)> {
    for &(mut pos, ref item) in frame.items().rev() {
        match item {
            FrameItem::Group(group) => {
                let relative_click = local_click - pos;
                if group
                    .clip
                    .as_ref()
                    .is_some_and(|clip| !clip.contains(FillRule::NonZero, relative_click))
                {
                    continue;
                }
                let Some(inverse) = group.transform.invert() else {
                    continue;
                };
                let child_click = relative_click.transform_inf(inverse);
                let child_transform = transform
                    .pre_concat(Transform::translate(pos.x, pos.y))
                    .pre_concat(group.transform);
                if let Some(hit) = find_exact_in_frame(
                    world,
                    &group.frame,
                    child_click,
                    physical_click,
                    child_transform,
                    allowed_source_ids,
                    hit_kind,
                ) {
                    return Some(hit);
                }
            }
            FrameItem::Text(text) => {
                if hit_kind != ExactHitKind::Text {
                    continue;
                }
                let caret_bottom = text_caret_bottom_y(text, pos.y);
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let rect = transformed_rect(
                        Point::new(pos.x, caret_bottom - text.size),
                        Size::new(width, text.size),
                        transform,
                    );
                    if point_is_inside_convex_quad(physical_click, rect) {
                        let (span, span_offset) = glyph.span;
                        let Some(id) = span.id() else {
                            pos.x += width;
                            continue;
                        };
                        if allowed_source_ids.is_some_and(|allowed| !allowed.contains(&id)) {
                            pos.x += width;
                            continue;
                        }
                        let source = world.source(id).ok()?;
                        let node = source.find(span)?;
                        let is_text =
                            matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText);
                        let start_offset = if is_text { usize::from(span_offset) } else { 0 };
                        let end_offset = if is_text {
                            start_offset + glyph.range().len()
                        } else {
                            0
                        };
                        let start_edge = transformed_segment(
                            Point::new(pos.x, caret_bottom - text.size),
                            Point::new(pos.x, caret_bottom),
                            transform,
                        );
                        let end_x = pos.x + width;
                        let end_edge = transformed_segment(
                            Point::new(end_x, caret_bottom - text.size),
                            Point::new(end_x, caret_bottom),
                            transform,
                        );
                        let start_distance =
                            distance_squared_to_segment(physical_click, start_edge.0, start_edge.1);
                        let end_distance =
                            distance_squared_to_segment(physical_click, end_edge.0, end_edge.1);
                        let offset = if end_distance < start_distance {
                            end_offset
                        } else {
                            start_offset
                        };
                        let hit = SourceSpanOffset { span, offset };
                        return Some((hit, hit));
                    }
                    pos.x += width;
                }
            }
            FrameItem::Shape(shape, span) => {
                if hit_kind != ExactHitKind::NonText {
                    continue;
                }
                if point_is_inside_convex_quad(
                    physical_click,
                    transformed_layout_rect(pos, shape.bbox(true), transform),
                ) && span_is_allowed_and_resolved(world, *span, allowed_source_ids)
                {
                    let hit = SourceSpanOffset {
                        span: *span,
                        offset: 0,
                    };
                    return Some((hit, hit));
                }
            }
            FrameItem::Image(_, size, span) => {
                if hit_kind != ExactHitKind::NonText {
                    continue;
                }
                if point_is_inside_convex_quad(
                    physical_click,
                    transformed_rect(pos, *size, transform),
                ) && span_is_allowed_and_resolved(world, *span, allowed_source_ids)
                {
                    let hit = SourceSpanOffset {
                        span: *span,
                        offset: 0,
                    };
                    return Some((hit, hit));
                }
            }
            FrameItem::Link(..) | FrameItem::Tag(..) => {}
        }
    }
    None
}

fn span_is_allowed_and_resolved<W: World>(
    world: &W,
    span: typst::syntax::Span,
    allowed_source_ids: Option<&HashSet<FileId>>,
) -> bool {
    let Some(id) = span.id() else {
        return false;
    };
    if allowed_source_ids.is_some_and(|allowed| !allowed.contains(&id)) {
        return false;
    }
    world
        .source(id)
        .is_ok_and(|source| source.find(span).is_some())
}

fn find_nearest_in_frame<W: World>(
    world: &W,
    frame: &Frame,
    local_click: Point,
    physical_click: PhysicalPoint,
    transform: Transform,
    allowed_source_ids: Option<&HashSet<FileId>>,
    nearest: &mut Option<NearestHit>,
) {
    for &(mut pos, ref item) in frame.items().rev() {
        match item {
            FrameItem::Group(group) => {
                let relative_click = local_click - pos;
                if let Some(clip) = &group.clip
                    && !clip.contains(FillRule::NonZero, relative_click)
                {
                    // A clipped group cannot safely contribute a nearest target when the
                    // pointer is outside its visible region. Conservatively leave it out.
                    continue;
                }
                let Some(inverse) = group.transform.invert() else {
                    continue;
                };
                let child_click = relative_click.transform_inf(inverse);
                let child_transform = transform
                    .pre_concat(Transform::translate(pos.x, pos.y))
                    .pre_concat(group.transform);
                find_nearest_in_frame(
                    world,
                    &group.frame,
                    child_click,
                    physical_click,
                    child_transform,
                    allowed_source_ids,
                    nearest,
                );
            }
            FrameItem::Text(text) => {
                let caret_bottom = text_caret_bottom_y(text, pos.y);
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let (span, span_offset) = glyph.span;
                    let Some(id) = span.id() else {
                        pos.x += width;
                        continue;
                    };
                    if allowed_source_ids.is_some_and(|allowed| !allowed.contains(&id)) {
                        pos.x += width;
                        continue;
                    }
                    let Ok(source) = world.source(id) else {
                        pos.x += width;
                        continue;
                    };
                    let Some(node) = source.find(span) else {
                        pos.x += width;
                        continue;
                    };

                    let rect = transformed_rect(
                        Point::new(pos.x, caret_bottom - text.size),
                        Size::new(width, text.size),
                        transform,
                    );
                    let distance_squared = distance_squared_to_quad(physical_click, rect);
                    let is_text = matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText);
                    let start_offset = if is_text { usize::from(span_offset) } else { 0 };
                    let end_offset = if is_text {
                        start_offset + glyph.range().len()
                    } else {
                        0
                    };
                    let start_edge = transformed_segment(
                        Point::new(pos.x, caret_bottom - text.size),
                        Point::new(pos.x, caret_bottom),
                        transform,
                    );
                    let end_x = pos.x + width;
                    let end_edge = transformed_segment(
                        Point::new(end_x, caret_bottom - text.size),
                        Point::new(end_x, caret_bottom),
                        transform,
                    );
                    let start_distance =
                        distance_squared_to_segment(physical_click, start_edge.0, start_edge.1);
                    let end_distance =
                        distance_squared_to_segment(physical_click, end_edge.0, end_edge.1);
                    let offset = if end_distance < start_distance {
                        end_offset
                    } else {
                        start_offset
                    };
                    consider_hit(
                        nearest,
                        NearestHit {
                            vertical_distance_squared: vertical_distance_squared_to_quad(
                                physical_click,
                                rect,
                            ),
                            distance_squared,
                            kind_priority: 0,
                            start: SourceSpanOffset { span, offset },
                            end: SourceSpanOffset { span, offset },
                        },
                    );
                    pos.x += width;
                }
            }
            FrameItem::Shape(shape, span) => {
                let bounds = transformed_layout_rect(pos, shape.bbox(true), transform);
                consider_non_text_hit(
                    world,
                    *span,
                    bounds,
                    physical_click,
                    allowed_source_ids,
                    nearest,
                );
            }
            FrameItem::Image(_, size, span) => {
                let bounds = transformed_rect(pos, *size, transform);
                consider_non_text_hit(
                    world,
                    *span,
                    bounds,
                    physical_click,
                    allowed_source_ids,
                    nearest,
                );
            }
            _ => {}
        }
    }
}

fn consider_non_text_hit<W: World>(
    world: &W,
    span: typst::syntax::Span,
    bounds: [PhysicalPoint; 4],
    physical_click: PhysicalPoint,
    allowed_source_ids: Option<&HashSet<FileId>>,
    nearest: &mut Option<NearestHit>,
) {
    let Some(id) = span.id() else {
        return;
    };
    if allowed_source_ids.is_some_and(|allowed| !allowed.contains(&id)) {
        return;
    }
    let Ok(source) = world.source(id) else {
        return;
    };
    if source.find(span).is_none() {
        return;
    }

    consider_hit(
        nearest,
        NearestHit {
            vertical_distance_squared: vertical_distance_squared_to_quad(physical_click, bounds),
            distance_squared: distance_squared_to_quad(physical_click, bounds),
            kind_priority: 1,
            start: SourceSpanOffset { span, offset: 0 },
            end: SourceSpanOffset { span, offset: 0 },
        },
    );
}

fn consider_hit(nearest: &mut Option<NearestHit>, candidate: NearestHit) {
    if !candidate.vertical_distance_squared.is_finite() || !candidate.distance_squared.is_finite() {
        return;
    }
    if nearest.as_ref().is_none_or(|current| {
        candidate
            .vertical_distance_squared
            .total_cmp(&current.vertical_distance_squared)
            .then_with(|| {
                candidate
                    .distance_squared
                    .total_cmp(&current.distance_squared)
            })
            .then_with(|| candidate.kind_priority.cmp(&current.kind_priority))
            .is_lt()
    }) {
        *nearest = Some(candidate);
    }
}

fn transformed_rect(origin: Point, size: Size, transform: Transform) -> [PhysicalPoint; 4] {
    transformed_layout_rect(origin, Rect::from_pos_size(Point::zero(), size), transform)
}

fn transformed_layout_rect(origin: Point, rect: Rect, transform: Transform) -> [PhysicalPoint; 4] {
    let start = origin + rect.min;
    let end = origin + rect.max;
    [
        Point::new(start.x, start.y),
        Point::new(end.x, start.y),
        Point::new(end.x, end.y),
        Point::new(start.x, end.y),
    ]
    .map(|point| PhysicalPoint::from_typst(point.transform(transform)))
}

fn transformed_segment(
    start: Point,
    end: Point,
    transform: Transform,
) -> (PhysicalPoint, PhysicalPoint) {
    (
        PhysicalPoint::from_typst(start.transform(transform)),
        PhysicalPoint::from_typst(end.transform(transform)),
    )
}

fn distance_squared_to_quad(point: PhysicalPoint, quad: [PhysicalPoint; 4]) -> f64 {
    if point_is_inside_convex_quad(point, quad) {
        return 0.0;
    }

    (0..4)
        .map(|index| distance_squared_to_segment(point, quad[index], quad[(index + 1) % 4]))
        .fold(f64::INFINITY, f64::min)
}

fn vertical_distance_squared_to_quad(point: PhysicalPoint, quad: [PhysicalPoint; 4]) -> f64 {
    let min_y = quad
        .iter()
        .map(|corner| corner.y)
        .fold(f64::INFINITY, f64::min);
    let max_y = quad
        .iter()
        .map(|corner| corner.y)
        .fold(f64::NEG_INFINITY, f64::max);
    let distance = if point.y < min_y {
        min_y - point.y
    } else if point.y > max_y {
        point.y - max_y
    } else {
        0.0
    };
    distance * distance
}

fn point_is_inside_convex_quad(point: PhysicalPoint, quad: [PhysicalPoint; 4]) -> bool {
    let twice_area = (0..4)
        .map(|index| {
            let start = quad[index];
            let end = quad[(index + 1) % 4];
            start.x * end.y - end.x * start.y
        })
        .sum::<f64>();
    if twice_area.abs() <= f64::EPSILON {
        return false;
    }

    let mut positive = false;
    let mut negative = false;
    for index in 0..4 {
        let start = quad[index];
        let end = quad[(index + 1) % 4];
        let cross =
            (end.x - start.x) * (point.y - start.y) - (end.y - start.y) * (point.x - start.x);
        positive |= cross > f64::EPSILON;
        negative |= cross < -f64::EPSILON;
        if positive && negative {
            return false;
        }
    }
    true
}

fn distance_squared_to_segment(
    point: PhysicalPoint,
    start: PhysicalPoint,
    end: PhysicalPoint,
) -> f64 {
    let dx = end.x - start.x;
    let dy = end.y - start.y;
    let length_squared = dx * dx + dy * dy;
    if length_squared <= f64::EPSILON {
        return squared_distance(point, start);
    }
    let projection =
        (((point.x - start.x) * dx + (point.y - start.y) * dy) / length_squared).clamp(0.0, 1.0);
    squared_distance(
        point,
        PhysicalPoint {
            x: start.x + projection * dx,
            y: start.y + projection * dy,
        },
    )
}

fn squared_distance(left: PhysicalPoint, right: PhysicalPoint) -> f64 {
    let dx = left.x - right.x;
    let dy = left.y - right.y;
    dx * dx + dy * dy
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn degenerate_rendered_bounds_do_not_contain_the_whole_page() {
        let vertical_line = [
            PhysicalPoint { x: 10.0, y: 10.0 },
            PhysicalPoint { x: 10.0, y: 10.0 },
            PhysicalPoint { x: 10.0, y: 20.0 },
            PhysicalPoint { x: 10.0, y: 20.0 },
        ];

        assert_eq!(
            distance_squared_to_quad(PhysicalPoint { x: 15.0, y: 15.0 }, vertical_line),
            25.0,
        );
    }

    #[test]
    fn rendered_bounds_use_the_complete_frame_transform() {
        use typst::layout::{Abs, Angle};

        let transform = Transform::translate(Abs::pt(100.0), Abs::pt(50.0))
            .pre_concat(Transform::rotate(Angle::deg(90.0)));
        let rect = transformed_rect(
            Point::new(Abs::zero(), Abs::zero()),
            Size::new(Abs::pt(10.0), Abs::pt(20.0)),
            transform,
        );
        let transformed_center =
            PhysicalPoint::from_typst(Point::new(Abs::pt(5.0), Abs::pt(10.0)).transform(transform));

        assert_eq!(distance_squared_to_quad(transformed_center, rect), 0.0);
        assert!(
            distance_squared_to_quad(PhysicalPoint { x: 5.0, y: 10.0 }, rect) > 1.0,
            "the untransformed local center must not hit the rendered rectangle",
        );
    }
}
