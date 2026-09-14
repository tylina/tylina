use std::{collections::BTreeSet, ops::Range};

use tinymist_std::typst::TypstDocument;
use typst::{
    layout::{Abs, Frame, FrameItem, Point, Size},
    syntax::{FileId, LinkedNode, Side, Source, Span, SyntaxKind},
    text::TextItem,
    visualize::Geometry,
};

use crate::{
    document::non_text_document_target_range_for_node,
    rendered::find_source_range_bounds_in_frame,
    source::{
        nearest_char_boundary, range_contains_offset, source_line_bounds,
        source_range_with_leading_code_marker,
    },
    types::{PagePoint, RenderedCaretAffinity, RenderedPositionKind},
};

#[derive(Debug, Clone, Copy)]
struct MarkupLineMarker {
    text_start: usize,
    has_text: bool,
}

#[derive(Debug, Clone, Copy)]
struct RenderedCaretCandidate {
    point: Point,
    height: Abs,
    occurrence_id: usize,
    affinity: RenderedCaretAffinity,
}

#[derive(Debug, Clone, Copy)]
enum TextCaretProjection {
    Offset(usize),
    SpanStart,
    SpanEnd,
}

#[derive(Debug, Default)]
struct CaretOccurrenceState {
    occurrence_id: usize,
    maximum_span_end: Option<usize>,
}

impl CaretOccurrenceState {
    fn register_text_item(&mut self, minimum_start: usize, maximum_end: usize) -> usize {
        if self
            .maximum_span_end
            .is_some_and(|previous_end| minimum_start < previous_end)
        {
            self.occurrence_id += 1;
            self.maximum_span_end = Some(maximum_end);
        } else {
            self.maximum_span_end = Some(
                self.maximum_span_end
                    .map_or(maximum_end, |previous_end| previous_end.max(maximum_end)),
            );
        }
        self.occurrence_id
    }
}

pub(crate) fn rendered_caret_positions_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    fn is_jumpable_text(node: &LinkedNode) -> bool {
        matches!(
            node.kind(),
            SyntaxKind::Text | SyntaxKind::MathText | SyntaxKind::Link
        ) || (node.kind() == SyntaxKind::Escape && node_ancestor_has_kind(node, SyntaxKind::Markup))
    }

    let raw_positions = super::raw::rendered_block_raw_caret_positions(document, source, cursor);
    if !raw_positions.is_empty() {
        return raw_positions;
    }

    let root = LinkedNode::new(source.root());
    let Some(node) = root
        .leaf_at(cursor, Side::Before)
        .filter(is_jumpable_text)
        .or_else(|| root.leaf_at(cursor, Side::After).filter(is_jumpable_text))
    else {
        let positions =
            rendered_markup_marker_positions_for_source_offset(document, source, cursor);
        if !positions.is_empty() {
            return positions;
        }

        let mut positions = rendered_element_positions_for_source_offset(document, source, cursor);
        if is_markup_escape_caret(source, cursor) {
            for position in &mut positions {
                position.kind = RenderedPositionKind::Text;
            }
        }
        return positions;
    };

    let span = node.span();
    let projection = text_caret_projection(&node, cursor);

    let TypstDocument::Paged(paged_doc) = document else {
        return Vec::new();
    };

    let mut positions = Vec::new();
    let mut closest_page = 0;
    let mut closest_point = Point::default();
    let mut closest_height = Abs::zero();
    let mut closest_distance = u64::MAX;

    for (page_index, page) in paged_doc.pages().iter().enumerate() {
        let mut page_distance = closest_distance;
        let mut page_closest_point = closest_point;
        let mut page_closest_height = closest_height;
        let mut occurrence_state = CaretOccurrenceState::default();

        for candidate in find_carets_in_frame(
            &page.frame,
            span,
            projection,
            &mut page_distance,
            &mut page_closest_point,
            &mut page_closest_height,
            &mut occurrence_state,
        ) {
            positions.push(PagePoint {
                page_index,
                x: candidate.point.x.to_pt(),
                y: candidate.point.y.to_pt(),
                height: candidate.height.to_pt(),
                kind: RenderedPositionKind::Text,
                occurrence_id: Some(candidate.occurrence_id),
                caret_affinity: Some(candidate.affinity),
            });
        }

        if page_distance != closest_distance {
            closest_page = page_index;
            closest_point = page_closest_point;
            closest_height = page_closest_height;
            closest_distance = page_distance;
        }
    }

    if positions.is_empty() && closest_distance != u64::MAX {
        positions.push(PagePoint {
            page_index: closest_page,
            x: closest_point.x.to_pt(),
            y: closest_point.y.to_pt(),
            height: closest_height.to_pt(),
            kind: RenderedPositionKind::Text,
            occurrence_id: None,
            caret_affinity: None,
        });
    }

    if positions.is_empty() {
        return rendered_element_positions_for_source_offset(document, source, cursor);
    }

    positions
}

fn is_markup_escape_caret(source: &Source, cursor: usize) -> bool {
    let root = LinkedNode::new(source.root());
    [
        root.leaf_at(cursor, Side::Before),
        root.leaf_at(cursor, Side::After),
    ]
    .into_iter()
    .flatten()
    .any(|node| {
        node.kind() == SyntaxKind::Escape
            && node.range().start <= cursor
            && cursor <= node.range().end
            && node_ancestor_has_kind(&node, SyntaxKind::Markup)
    })
}

fn node_ancestor_has_kind(node: &LinkedNode, kind: SyntaxKind) -> bool {
    let mut current = node.parent();
    while let Some(candidate) = current {
        if candidate.kind() == kind {
            return true;
        }
        current = candidate.parent();
    }
    false
}

fn text_caret_projection(node: &LinkedNode, cursor: usize) -> TextCaretProjection {
    if node.kind() != SyntaxKind::Escape {
        return TextCaretProjection::Offset(cursor.saturating_sub(node.offset()));
    }

    if cursor > node.range().start {
        TextCaretProjection::SpanEnd
    } else {
        TextCaretProjection::SpanStart
    }
}

pub(crate) fn has_exact_rendered_text_caret_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> bool {
    fn is_jumpable_text(node: &LinkedNode) -> bool {
        matches!(
            node.kind(),
            SyntaxKind::Text | SyntaxKind::MathText | SyntaxKind::Link
        ) || (node.kind() == SyntaxKind::Escape && node_ancestor_has_kind(node, SyntaxKind::Markup))
    }

    if !super::raw::rendered_block_raw_caret_positions(document, source, cursor).is_empty() {
        return true;
    }

    let root = LinkedNode::new(source.root());
    let Some(node) = root
        .leaf_at(cursor, Side::Before)
        .filter(is_jumpable_text)
        .or_else(|| root.leaf_at(cursor, Side::After).filter(is_jumpable_text))
    else {
        return false;
    };

    let TypstDocument::Paged(paged_doc) = document else {
        return false;
    };

    let span = node.span();
    let projection = text_caret_projection(&node, cursor);
    paged_doc
        .pages()
        .iter()
        .any(|page| find_exact_projected_caret_in_frame(&page.frame, span, projection).is_some())
}

pub(super) fn find_exact_caret_in_frame(
    frame: &Frame,
    span: Span,
    offset: usize,
) -> Option<(Point, Abs)> {
    find_exact_projected_caret_in_frame(frame, span, TextCaretProjection::Offset(offset))
}

fn find_exact_projected_caret_in_frame(
    frame: &Frame,
    span: Span,
    projection: TextCaretProjection,
) -> Option<(Point, Abs)> {
    for &(mut pos, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                if let Some((point, height)) =
                    find_exact_projected_caret_in_frame(&group.frame, span, projection)
                {
                    return Some((point + pos, height));
                }
            }
            FrameItem::Text(text) => {
                let offset = projected_text_item_offset(text, span, projection);
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    if glyph.span.0 == span {
                        let glyph_start = glyph.span.1 as usize;
                        let glyph_end = glyph_start + glyph.range().len();
                        if (glyph_start..=glyph_end).contains(&offset) {
                            let mut point =
                                cursor_point_for_glyph(pos, width, glyph_start, glyph_end, offset);
                            point.y = text_caret_bottom_y(text, pos.y);
                            return Some((point, text.size));
                        }
                    }

                    pos.x += width;
                }
            }
            _ => {}
        }
    }

    None
}

fn rendered_markup_marker_positions_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    let Some(marker) = markup_line_marker_for_source_offset(source, cursor) else {
        return Vec::new();
    };

    if !marker.has_text {
        return Vec::new();
    }

    rendered_caret_positions_for_source_offset(document, source, marker.text_start)
}

fn markup_line_marker_for_source_offset(
    source: &Source,
    cursor: usize,
) -> Option<MarkupLineMarker> {
    let source_text = source.text();
    let cursor = nearest_char_boundary(source_text, cursor);
    let (line_start, line_end) = source_line_bounds(source_text, cursor);
    let marker = markup_line_marker_at(source, line_start, line_end)?;
    if cursor >= marker.text_start {
        return None;
    }

    Some(marker)
}

fn markup_line_marker_at(
    source: &Source,
    line_start: usize,
    line_end: usize,
) -> Option<MarkupLineMarker> {
    let source_text = source.text();
    let line = &source_text[line_start..line_end];
    let (marker_len, marker_kind) = line_marker_len_and_kind(line)?;

    let marker_end = line_start + marker_len;
    let root = LinkedNode::new(source.root());
    if root
        .leaf_at(marker_end, Side::Before)
        .is_none_or(|node| node.kind() != marker_kind || node.offset() != line_start)
    {
        return None;
    }

    let mut text_start = marker_end;
    while text_start < line_end {
        let character = source_text[text_start..line_end].chars().next()?;
        if !character.is_whitespace() {
            break;
        }
        text_start += character.len_utf8();
    }

    Some(MarkupLineMarker {
        text_start,
        has_text: text_start < line_end,
    })
}

fn line_marker_len_and_kind(line: &str) -> Option<(usize, SyntaxKind)> {
    let heading_marker_len = line.bytes().take_while(|byte| *byte == b'=').count();
    if heading_marker_len > 0 {
        return Some((heading_marker_len, SyntaxKind::HeadingMarker));
    }

    if line.starts_with("-") {
        return Some((1, SyntaxKind::ListMarker));
    }

    if line.starts_with("+") {
        return Some((1, SyntaxKind::EnumMarker));
    }

    None
}

fn rendered_element_positions_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    let TypstDocument::Paged(paged_doc) = document else {
        return Vec::new();
    };

    let mut positions = Vec::new();
    for (page_index, page) in paged_doc.pages().iter().enumerate() {
        if let Some((x, y, height)) = find_element_position_in_frame(
            &page.frame,
            source.id(),
            source,
            cursor,
            Point::new(Abs::zero(), Abs::zero()),
        ) {
            positions.push(PagePoint {
                page_index,
                x,
                y,
                height,
                kind: RenderedPositionKind::Element,
                occurrence_id: None,
                caret_affinity: None,
            });
        }
    }

    if positions.is_empty() {
        return rendered_document_target_edge_positions_for_source_offset(document, source, cursor);
    }

    positions
}

fn rendered_document_target_edge_positions_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    let Some(target_range) = document_target_range_for_source_offset(source, cursor) else {
        return Vec::new();
    };

    let TypstDocument::Paged(paged_doc) = document else {
        return Vec::new();
    };

    let use_start_edge =
        cursor.saturating_sub(target_range.start) <= target_range.end.saturating_sub(cursor);
    let mut positions = Vec::new();

    for (page_index, page) in paged_doc.pages().iter().enumerate() {
        if let Some(bounds) = find_source_range_bounds_in_frame(
            &page.frame,
            source.id(),
            source,
            &target_range,
            Point::new(Abs::zero(), Abs::zero()),
        ) {
            positions.push(PagePoint {
                page_index,
                x: if use_start_edge {
                    bounds.min_x
                } else {
                    bounds.max_x
                },
                y: bounds.max_y,
                height: bounds.height(),
                kind: RenderedPositionKind::Element,
                occurrence_id: None,
                caret_affinity: None,
            });
        }
    }

    positions
}

fn document_target_range_for_source_offset(source: &Source, cursor: usize) -> Option<Range<usize>> {
    let root = LinkedNode::new(source.root());
    document_target_range_at_offset(&root, cursor).or_else(|| {
        if source.text().as_bytes().get(cursor) == Some(&b'#') {
            document_target_range_at_offset(&root, cursor + 1)
        } else {
            None
        }
    })
}

fn document_target_range_at_offset(root: &LinkedNode, cursor: usize) -> Option<Range<usize>> {
    root.leaf_at(cursor, Side::Before)
        .and_then(|node| non_text_document_target_range_for_node(&node))
        .filter(|range| range_contains_offset(range, cursor))
        .or_else(|| {
            root.leaf_at(cursor, Side::After)
                .and_then(|node| non_text_document_target_range_for_node(&node))
                .filter(|range| range_contains_offset(range, cursor))
        })
}

fn find_element_position_in_frame(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_offset: usize,
    origin: Point,
) -> Option<(f64, f64, f64)> {
    for &(pos, ref item) in frame.items() {
        let item_origin = origin + pos;
        match item {
            FrameItem::Group(group) => {
                if let Some(point) = find_element_position_in_frame(
                    &group.frame,
                    source_id,
                    source,
                    source_offset,
                    item_origin,
                ) {
                    return Some(point);
                }
            }
            FrameItem::Shape(shape, span) => {
                let Geometry::Rect(size) = shape.geometry else {
                    continue;
                };
                if let Some(point) = element_point_for_source_offset(
                    *span,
                    size,
                    item_origin,
                    source_id,
                    source,
                    source_offset,
                ) {
                    return Some(point);
                }
            }
            FrameItem::Image(_, size, span) => {
                if let Some(point) = element_point_for_source_offset(
                    *span,
                    *size,
                    item_origin,
                    source_id,
                    source,
                    source_offset,
                ) {
                    return Some(point);
                }
            }
            _ => {}
        }
    }

    None
}

fn element_point_for_source_offset(
    span: Span,
    size: Size,
    origin: Point,
    source_id: FileId,
    source: &Source,
    source_offset: usize,
) -> Option<(f64, f64, f64)> {
    if span.id() != Some(source_id) {
        return None;
    }

    let node = source.find(span)?;
    let range = source_range_with_leading_code_marker(source.text(), node.range());
    if source_offset < range.start || source_offset > range.end {
        return None;
    }

    let ratio = if range.end > range.start {
        (source_offset - range.start) as f64 / (range.end - range.start) as f64
    } else {
        0.0
    };
    let point = Point::new(origin.x + size.x * ratio, origin.y + size.y);

    Some((point.x.to_pt(), point.y.to_pt(), size.y.to_pt()))
}

fn find_carets_in_frame(
    frame: &Frame,
    span: Span,
    projection: TextCaretProjection,
    min_distance: &mut u64,
    closest_point: &mut Point,
    closest_height: &mut Abs,
    occurrence_state: &mut CaretOccurrenceState,
) -> Vec<RenderedCaretCandidate> {
    let mut positions = Vec::new();

    for &(mut pos, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                let mut group_distance = *min_distance;
                let mut group_closest_point = Point::default();
                let mut group_closest_height = Abs::zero();
                positions.extend(
                    find_carets_in_frame(
                        &group.frame,
                        span,
                        projection,
                        &mut group_distance,
                        &mut group_closest_point,
                        &mut group_closest_height,
                        occurrence_state,
                    )
                    .into_iter()
                    .map(|candidate| RenderedCaretCandidate {
                        point: candidate.point + pos,
                        ..candidate
                    }),
                );

                if group_distance < *min_distance {
                    *min_distance = group_distance;
                    *closest_point = group_closest_point + pos;
                    *closest_height = group_closest_height;
                }
            }
            FrameItem::Text(text) => {
                let span_range = text_item_span_range(text, span);
                let occurrence_id = span_range.map(|(minimum_start, maximum_end)| {
                    occurrence_state.register_text_item(minimum_start, maximum_end)
                });
                let offset = projected_offset_for_span_range(projection, span_range);
                let mut exact_position = None;
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    if glyph.span.0 == span {
                        let glyph_start = glyph.span.1 as usize;
                        let glyph_end = glyph_start + glyph.range().len();
                        if (glyph_start..=glyph_end).contains(&offset) {
                            let mut point =
                                cursor_point_for_glyph(pos, width, glyph_start, glyph_end, offset);
                            point.y = text_caret_bottom_y(text, pos.y);
                            exact_position.get_or_insert(RenderedCaretCandidate {
                                point,
                                height: text.size,
                                occurrence_id: occurrence_id.unwrap_or_default(),
                                affinity: rendered_caret_affinity(glyph_start, glyph_end, offset),
                            });
                        }

                        let distance = if offset < glyph_start {
                            glyph_start - offset
                        } else if offset > glyph_end {
                            offset - glyph_end
                        } else {
                            0
                        } as u64;
                        if distance < *min_distance {
                            *min_distance = distance;
                            *closest_point =
                                cursor_point_for_glyph(pos, width, glyph_start, glyph_end, offset);
                            closest_point.y = text_caret_bottom_y(text, pos.y);
                            *closest_height = text.size;
                        }
                    }

                    if glyph.span.0.id() == span.id() {
                        let glyph_num = glyph.span.0.into_raw();
                        let span_num = span.into_raw().get();
                        let distance = glyph_num.get().abs_diff(span_num);
                        if distance < *min_distance {
                            *min_distance = distance;
                            *closest_point = pos;
                            closest_point.y = text_caret_bottom_y(text, pos.y);
                            *closest_height = text.size;
                        }
                    }

                    pos.x += width;
                }

                if let Some(position) = exact_position {
                    positions.push(position);
                }
            }
            _ => {}
        }
    }

    positions
}

fn text_item_span_range(text: &TextItem, span: Span) -> Option<(usize, usize)> {
    text.glyphs
        .iter()
        .filter(|glyph| glyph.span.0 == span)
        .map(|glyph| {
            let start = glyph.span.1 as usize;
            (start, start + glyph.range().len())
        })
        .fold(None, |range, (start, end)| {
            Some(range.map_or((start, end), |(minimum_start, maximum_end)| {
                (minimum_start.min(start), maximum_end.max(end))
            }))
        })
}

fn projected_text_item_offset(
    text: &TextItem,
    span: Span,
    projection: TextCaretProjection,
) -> usize {
    projected_offset_for_span_range(projection, text_item_span_range(text, span))
}

fn projected_offset_for_span_range(
    projection: TextCaretProjection,
    span_range: Option<(usize, usize)>,
) -> usize {
    match (projection, span_range) {
        (TextCaretProjection::Offset(offset), _) => offset,
        (TextCaretProjection::SpanStart, Some((start, _))) => start,
        (TextCaretProjection::SpanEnd, Some((_, end))) => end,
        (TextCaretProjection::SpanStart, None) => 0,
        (TextCaretProjection::SpanEnd, None) => usize::MAX,
    }
}

fn rendered_caret_affinity(
    glyph_start: usize,
    glyph_end: usize,
    offset: usize,
) -> RenderedCaretAffinity {
    if glyph_start == glyph_end || (glyph_start < offset && offset < glyph_end) {
        RenderedCaretAffinity::Interior
    } else if offset <= glyph_start {
        RenderedCaretAffinity::Downstream
    } else {
        RenderedCaretAffinity::Upstream
    }
}

fn cursor_point_for_glyph(
    pos: Point,
    width: Abs,
    glyph_start: usize,
    glyph_end: usize,
    offset: usize,
) -> Point {
    if glyph_end <= glyph_start {
        return pos;
    }

    let clamped_offset = offset.clamp(glyph_start, glyph_end);
    let ratio = (clamped_offset - glyph_start) as f64 / (glyph_end - glyph_start) as f64;
    Point::new(pos.x + width * ratio, pos.y)
}

pub(crate) fn text_caret_bottom_y(text: &TextItem, baseline_y: Abs) -> Abs {
    text_visual_center_y(text, baseline_y)
        .map(|center_y| center_y + text.size / 2.0)
        .unwrap_or(baseline_y)
}

fn text_visual_center_y(text: &TextItem, baseline_y: Abs) -> Option<Abs> {
    let bbox = text.bbox();
    let top = bbox.min.y.min(bbox.max.y);
    let bottom = bbox.min.y.max(bbox.max.y);
    if !top.to_pt().is_finite() || !bottom.to_pt().is_finite() || bottom.to_pt() <= top.to_pt() {
        return None;
    }

    Some(baseline_y + (top + bottom) / 2.0)
}

pub(crate) fn probe_frame_for_source_offset(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_offset: usize,
    origin: Point,
) -> Option<(f64, f64, f64)> {
    for &(pos, ref item) in frame.items() {
        let item_origin = origin + pos;
        match item {
            FrameItem::Group(group) => {
                if let Some(point) = probe_frame_for_source_offset(
                    &group.frame,
                    source_id,
                    source,
                    source_offset,
                    item_origin,
                ) {
                    return Some(point);
                }
            }
            FrameItem::Text(text) => {
                let mut cursor = item_origin;
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let (span, span_offset) = glyph.span;
                    if span.id() == Some(source_id)
                        && let Some(node) = source.find(span)
                    {
                        let glyph_start = node.range().start + usize::from(span_offset);
                        let glyph_end = glyph_start + glyph.range().len();
                        if source_offset >= glyph_start && source_offset < glyph_end {
                            let x = (cursor.x + width / 2.0).to_pt();
                            let y = text_visual_center_y(text, cursor.y)
                                .unwrap_or(cursor.y - text.size / 2.0)
                                .to_pt();
                            return Some((x, y, text.size.to_pt()));
                        }
                    }
                    cursor.x += width;
                }
            }
            _ => {}
        }
    }

    None
}

pub(crate) fn collect_font_families_for_source_offset(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_offset: usize,
    families: &mut BTreeSet<String>,
) {
    for &(_, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                collect_font_families_for_source_offset(
                    &group.frame,
                    source_id,
                    source,
                    source_offset,
                    families,
                );
            }
            FrameItem::Text(text) => {
                for glyph in &text.glyphs {
                    let (span, span_offset) = glyph.span;
                    if span.id() == Some(source_id)
                        && let Some(node) = source.find(span)
                    {
                        let glyph_start = node.range().start + usize::from(span_offset);
                        let glyph_end = glyph_start + glyph.range().len();
                        if source_offset >= glyph_start && source_offset < glyph_end {
                            families.insert(text.font.font().info().family.to_string());
                        }
                    }
                }
            }
            _ => {}
        }
    }
}
