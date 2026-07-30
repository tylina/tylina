use std::ops::Range;

use tinymist_std::typst::TypstDocument;
use typst::{
    layout::{Abs, Frame, FrameItem, Point, Size},
    syntax::{FileId, LinkedNode, Side, Source, Span, SyntaxKind, ast},
    visualize::Geometry,
};

use crate::{
    rendered::{RenderedSourceCoverage, text_caret_bottom_y},
    source::{
        normalize_source_range, range_contains_range, range_intersects, selection_probe_offset,
        source_range_with_leading_code_marker,
    },
    types::{DocumentSelectAllScope, RenderedSelectionBox},
};

#[derive(Debug, Clone, Copy)]
pub(crate) struct RenderedBounds {
    pub(crate) min_x: f64,
    pub(crate) min_y: f64,
    pub(crate) max_x: f64,
    pub(crate) max_y: f64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SourceSelectionLadderRange {
    pub(crate) range: Range<usize>,
    pub(crate) select_all_scope: Option<DocumentSelectAllScope>,
    pub(crate) clipboard_text: Option<String>,
}

impl RenderedBounds {
    fn from_rect(origin: Point, size: Size) -> Self {
        let min_x = origin.x.to_pt();
        let min_y = origin.y.to_pt();
        let max_x = (origin.x + size.x).to_pt();
        let max_y = (origin.y + size.y).to_pt();

        Self {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    fn include(&mut self, other: Self) {
        self.min_x = self.min_x.min(other.min_x);
        self.min_y = self.min_y.min(other.min_y);
        self.max_x = self.max_x.max(other.max_x);
        self.max_y = self.max_y.max(other.max_y);
    }

    pub(crate) fn height(self) -> f64 {
        self.max_y - self.min_y
    }

    fn width(self) -> f64 {
        self.max_x - self.min_x
    }
}

pub(crate) fn find_source_range_bounds_in_frame(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
    origin: Point,
) -> Option<RenderedBounds> {
    let mut bounds: Option<RenderedBounds> = None;

    for &(pos, ref item) in frame.items() {
        let item_origin = origin + pos;
        let item_bounds = match item {
            FrameItem::Group(group) => find_source_range_bounds_in_frame(
                &group.frame,
                source_id,
                source,
                source_range,
                item_origin,
            ),
            FrameItem::Shape(shape, span) => {
                let Geometry::Rect(size) = shape.geometry else {
                    continue;
                };
                rendered_bounds_for_span(*span, size, item_origin, source_id, source, source_range)
            }
            FrameItem::Image(_, size, span) => {
                rendered_bounds_for_span(*span, *size, item_origin, source_id, source, source_range)
            }
            FrameItem::Text(text) => {
                let mut text_bounds: Option<RenderedBounds> = None;
                let mut cursor = item_origin;
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let (span, _) = glyph.span;
                    if span.id() == Some(source_id)
                        && let Some(node) = source.find(span)
                        && range_contains_range(source_range, &node.range())
                    {
                        let glyph_bounds = RenderedBounds::from_rect(
                            Point::new(cursor.x, cursor.y - text.size),
                            Size::new(width, text.size),
                        );
                        if let Some(existing_bounds) = &mut text_bounds {
                            existing_bounds.include(glyph_bounds);
                        } else {
                            text_bounds = Some(glyph_bounds);
                        }
                    }
                    cursor.x += width;
                }
                text_bounds
            }
            _ => None,
        };

        if let Some(item_bounds) = item_bounds {
            if let Some(existing_bounds) = &mut bounds {
                existing_bounds.include(item_bounds);
            } else {
                bounds = Some(item_bounds);
            }
        }
    }

    bounds
}

fn rendered_bounds_for_span(
    span: Span,
    size: Size,
    origin: Point,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
) -> Option<RenderedBounds> {
    if span.id() != Some(source_id) {
        return None;
    }

    let node = source.find(span)?;
    if !range_contains_range(source_range, &node.range()) {
        return None;
    }

    Some(RenderedBounds::from_rect(origin, size))
}

pub(crate) fn selection_ladder_ranges_for_source_range(
    source: &Source,
    start_offset: usize,
    end_offset: usize,
) -> Vec<SourceSelectionLadderRange> {
    let source_len = source.text().len();
    let selection = normalize_source_range(start_offset, end_offset, source_len);
    let root = LinkedNode::new(source.root());
    let probe_offset = selection_probe_offset(source.text(), &selection);
    let Some(node) =
        selection_ladder_leaf_at(&root, probe_offset, selection.start == selection.end)
    else {
        return Vec::new();
    };

    let raw_block = block_raw_ancestor(&node);
    let mut ranges = Vec::new();
    if let Some(raw_node) = raw_block.as_ref()
        && let Some(content) = raw_block_content_selection(raw_node)
        && should_include_selection_ladder_range(&content.range, &selection)
    {
        ranges.push(content);
    }

    let mut current = raw_block.or(Some(node));
    while let Some(current_node) = current {
        let range = source_range_with_leading_code_marker(source.text(), current_node.range());
        if should_include_selection_ladder_range(&range, &selection) {
            ranges.push(SourceSelectionLadderRange {
                range,
                select_all_scope: is_block_raw_node(&current_node)
                    .then_some(DocumentSelectAllScope::Structure),
                clipboard_text: None,
            });
        }
        current = current_node.parent().cloned();
    }

    ranges.sort_by(|left, right| {
        left.range
            .len()
            .cmp(&right.range.len())
            .then_with(|| left.range.start.cmp(&right.range.start))
            .then_with(|| left.range.end.cmp(&right.range.end))
    });
    ranges.dedup_by(|left, right| {
        left.range.start == right.range.start && left.range.end == right.range.end
    });
    ranges
}

fn selection_fallback_ranges_for_source_range(
    source: &Source,
    start_offset: usize,
    end_offset: usize,
) -> Vec<Range<usize>> {
    let selection = normalize_source_range(start_offset, end_offset, source.text().len());
    let root = LinkedNode::new(source.root());
    let probe_offset = selection_probe_offset(source.text(), &selection);
    let Some(node) =
        selection_ladder_leaf_at(&root, probe_offset, selection.start == selection.end)
    else {
        return Vec::new();
    };

    let mut ranges = Vec::new();
    let mut current = Some(node);
    while let Some(candidate) = current {
        let range = source_range_with_leading_code_marker(source.text(), candidate.range());
        if should_include_selection_ladder_range(&range, &selection) {
            ranges.push(range);
        }
        current = candidate.parent().cloned();
    }
    ranges.sort_by(|left, right| {
        left.len()
            .cmp(&right.len())
            .then_with(|| left.start.cmp(&right.start))
            .then_with(|| left.end.cmp(&right.end))
    });
    ranges.dedup();
    ranges
}

fn block_raw_ancestor<'a>(node: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    let mut current = Some(node.clone());
    while let Some(candidate) = current {
        if is_block_raw_node(&candidate) {
            return Some(candidate);
        }
        current = candidate.parent().cloned();
    }
    None
}

fn raw_block_content_selection(raw_node: &LinkedNode<'_>) -> Option<SourceSelectionLadderRange> {
    raw_node.get().cast::<ast::Raw>()?;
    let lines = raw_node
        .children()
        .filter(|child| child.kind() == SyntaxKind::Text)
        .collect::<Vec<_>>();
    let first = lines.first()?.range();
    let last = lines.last()?.range();
    let clipboard_text = lines
        .iter()
        .map(|line| line.get().leaf_text().as_str())
        .collect::<Vec<_>>()
        .join("\n");

    Some(SourceSelectionLadderRange {
        range: first.start..last.end,
        select_all_scope: Some(DocumentSelectAllScope::Content),
        clipboard_text: Some(clipboard_text),
    })
}

fn is_block_raw_node(node: &LinkedNode<'_>) -> bool {
    node.kind() == SyntaxKind::Raw && node.get().cast::<ast::Raw>().is_some_and(|raw| raw.block())
}

fn selection_ladder_leaf_at<'a>(
    root: &'a LinkedNode<'a>,
    probe_offset: usize,
    is_collapsed: bool,
) -> Option<LinkedNode<'a>> {
    if is_collapsed {
        return root
            .leaf_at(probe_offset, Side::After)
            .or_else(|| root.leaf_at(probe_offset, Side::Before));
    }

    root.leaf_at(probe_offset, Side::Before)
        .or_else(|| root.leaf_at(probe_offset, Side::After))
}

fn should_include_selection_ladder_range(range: &Range<usize>, selection: &Range<usize>) -> bool {
    range.start < range.end
        && range_contains_range(range, selection)
        && (range.start < selection.start || selection.end < range.end)
}

pub(crate) fn rendered_selection_boxes_for_source_range(
    document: &TypstDocument,
    source: &Source,
    rendered_coverage: &RenderedSourceCoverage,
    start_offset: usize,
    end_offset: usize,
) -> Vec<RenderedSelectionBox> {
    let TypstDocument::Paged(paged_doc) = document else {
        return Vec::new();
    };

    let range = if start_offset <= end_offset {
        start_offset..end_offset
    } else {
        end_offset..start_offset
    };
    if range.start == range.end {
        return Vec::new();
    }
    let fallback_ranges =
        selection_fallback_ranges_for_source_range(source, range.start, range.end);
    let page_filter = rendered_coverage.page_filter(&range);
    let pages = paged_doc.pages();

    let mut boxes = Vec::new();
    if let Some((start_page, end_page)) = page_filter {
        let end_page = end_page.min(pages.len().saturating_sub(1));
        for page_index in start_page..=end_page {
            boxes.extend(selection_boxes_for_page(
                page_index,
                &pages[page_index].frame,
                source,
                &range,
                &fallback_ranges,
            ));
        }
        if !boxes.is_empty() {
            sort_selection_boxes(&mut boxes);
            return boxes;
        }

        for (page_index, page) in pages.iter().enumerate() {
            if page_index >= start_page && page_index <= end_page {
                continue;
            }
            boxes.extend(selection_boxes_for_page(
                page_index,
                &page.frame,
                source,
                &range,
                &fallback_ranges,
            ));
        }
    } else {
        for (page_index, page) in pages.iter().enumerate() {
            boxes.extend(selection_boxes_for_page(
                page_index,
                &page.frame,
                source,
                &range,
                &fallback_ranges,
            ));
        }
    }

    sort_selection_boxes(&mut boxes);
    boxes
}

fn selection_boxes_for_page(
    page_index: usize,
    frame: &Frame,
    source: &Source,
    range: &Range<usize>,
    fallback_ranges: &[Range<usize>],
) -> Vec<RenderedSelectionBox> {
    let mut item_bounds = source_range_bounds_in_frame(
        frame,
        source.id(),
        source,
        range,
        SourceRangeBoundsMode::Exact,
    );
    if item_bounds.is_empty() {
        item_bounds = source_range_bounds_in_frame(
            frame,
            source.id(),
            source,
            range,
            SourceRangeBoundsMode::ContainingSpanFallback,
        );
    }
    if item_bounds.is_empty() {
        for fallback_range in fallback_ranges {
            item_bounds = source_range_bounds_in_frame(
                frame,
                source.id(),
                source,
                fallback_range,
                SourceRangeBoundsMode::Exact,
            );
            if item_bounds.is_empty() {
                item_bounds = source_range_bounds_in_frame(
                    frame,
                    source.id(),
                    source,
                    fallback_range,
                    SourceRangeBoundsMode::ContainingSpanFallback,
                );
            }
            if !item_bounds.is_empty() {
                break;
            }
        }
    }

    group_bounds_into_selection_boxes(page_index, item_bounds)
}

fn sort_selection_boxes(boxes: &mut [RenderedSelectionBox]) {
    boxes.sort_by(|left, right| {
        left.page_index
            .cmp(&right.page_index)
            .then_with(|| left.y.total_cmp(&right.y))
            .then_with(|| left.x.total_cmp(&right.x))
    });
}

fn source_range_bounds_in_frame(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
    mode: SourceRangeBoundsMode,
) -> Vec<RenderedBounds> {
    let mut bounds = Vec::new();
    collect_source_range_bounds_in_frame(
        frame,
        source_id,
        source,
        source_range,
        Point::new(Abs::zero(), Abs::zero()),
        mode,
        &mut bounds,
    );
    bounds
}

fn collect_source_range_bounds_in_frame(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
    origin: Point,
    mode: SourceRangeBoundsMode,
    bounds: &mut Vec<RenderedBounds>,
) {
    for &(pos, ref item) in frame.items() {
        let item_origin = origin + pos;
        match item {
            FrameItem::Group(group) => {
                collect_source_range_bounds_in_frame(
                    &group.frame,
                    source_id,
                    source,
                    source_range,
                    item_origin,
                    mode,
                    bounds,
                );
            }
            FrameItem::Shape(shape, span) => {
                let Geometry::Rect(size) = shape.geometry else {
                    continue;
                };
                collect_box_bounds_for_span(
                    *span,
                    size,
                    item_origin,
                    source_id,
                    source,
                    source_range,
                    mode,
                    bounds,
                );
            }
            FrameItem::Image(_, size, span) => {
                collect_box_bounds_for_span(
                    *span,
                    *size,
                    item_origin,
                    source_id,
                    source,
                    source_range,
                    mode,
                    bounds,
                );
            }
            FrameItem::Text(text) => {
                let mut cursor = item_origin;
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let (span, span_offset) = glyph.span;
                    if span.id() == Some(source_id)
                        && let Some(node) = source.find(span)
                    {
                        let node_range = node.range();
                        let glyph_start = node_range.start + usize::from(span_offset);
                        let glyph_end = glyph_start + glyph.range().len();
                        if range_intersects(source_range, &(glyph_start..glyph_end))
                            || mode.matches_containing_span(&node_range, source_range)
                        {
                            let bottom_y = text_caret_bottom_y(text, cursor.y);
                            bounds.push(RenderedBounds::from_rect(
                                Point::new(cursor.x, bottom_y - text.size),
                                Size::new(width, text.size),
                            ));
                        }
                    }
                    cursor.x += width;
                }
            }
            _ => {}
        }
    }
}

fn collect_box_bounds_for_span(
    span: Span,
    size: Size,
    origin: Point,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
    mode: SourceRangeBoundsMode,
    bounds: &mut Vec<RenderedBounds>,
) {
    if span.id() != Some(source_id) {
        return;
    }

    let Some(node) = source.find(span) else {
        return;
    };
    let node_range = node.range();
    if range_intersects(source_range, &node_range)
        || mode.matches_containing_span(&node_range, source_range)
    {
        bounds.push(RenderedBounds::from_rect(origin, size));
    }
}

#[derive(Debug, Clone, Copy)]
enum SourceRangeBoundsMode {
    Exact,
    ContainingSpanFallback,
}

impl SourceRangeBoundsMode {
    fn matches_containing_span(
        self,
        node_range: &Range<usize>,
        source_range: &Range<usize>,
    ) -> bool {
        matches!(self, Self::ContainingSpanFallback)
            && range_contains_range(node_range, source_range)
    }
}

fn group_bounds_into_selection_boxes(
    page_index: usize,
    mut bounds: Vec<RenderedBounds>,
) -> Vec<RenderedSelectionBox> {
    bounds.sort_by(|left, right| {
        left.min_y
            .total_cmp(&right.min_y)
            .then_with(|| left.min_x.total_cmp(&right.min_x))
    });

    let mut rows: Vec<RenderedBounds> = Vec::new();
    for bound in bounds {
        if let Some(row) = rows
            .iter_mut()
            .find(|row| bounds_share_visual_row(**row, bound))
        {
            row.include(bound);
        } else {
            rows.push(bound);
        }
    }

    rows.into_iter()
        .filter(|row| row.width() > 0.0 && row.height() > 0.0)
        .map(|row| RenderedSelectionBox {
            page_index,
            x: row.min_x,
            y: row.max_y,
            width: row.width().max(2.0),
            height: row.height(),
        })
        .collect()
}

fn bounds_share_visual_row(left: RenderedBounds, right: RenderedBounds) -> bool {
    left.min_y <= right.max_y + 1.0 && right.min_y <= left.max_y + 1.0
}
