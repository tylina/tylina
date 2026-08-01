use std::ops::Range;

use tinymist_std::typst::TypstDocument;
use typst::{
    layout::{Frame, FrameItem, Point, Rect, Size, Transform},
    syntax::{FileId, LinkedNode, Side, Source, Span, SyntaxKind, ast},
};

use crate::{
    document::{
        attached_label_source_owner_node, document_target_semantic_node_for_node,
        document_target_source_range,
    },
    rendered::{
        RenderedBounds, RenderedClip, RenderedSourceCoverage, SemanticContentFingerprint,
        TaggedDocumentIndex, tagged_region_bounds_for_source_range_in_frame,
        tagged_region_bounds_for_source_range_in_page, text_caret_bottom_y,
    },
    source::{
        normalize_source_range, range_contains_range, range_intersects, selection_probe_offset,
    },
    types::{DocumentSelectAllScope, RenderedSelectionBox},
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SourceSelectionLadderRange {
    pub(crate) range: Range<usize>,
    pub(crate) select_all_scope: Option<DocumentSelectAllScope>,
    pub(crate) clipboard_text: Option<String>,
}

pub(crate) fn find_source_range_bounds_in_frame(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
    origin: Point,
) -> Option<RenderedBounds> {
    let mut item_bounds = Vec::new();
    collect_source_range_bounds_in_frame(
        frame,
        SourceRangeBoundsQuery {
            source_id,
            source,
            source_range,
            mode: SourceRangeBoundsMode::Exact,
        },
        Transform::translate(origin.x, origin.y),
        RenderedClip::Unbounded,
        &mut item_bounds,
    );
    item_bounds.extend(tagged_region_bounds_for_source_range_in_frame(
        frame,
        source,
        source_range,
        &[],
    ));
    item_bounds.into_iter().reduce(|mut combined, bounds| {
        combined.include(bounds);
        combined
    })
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

    let attached_label_owner = attached_label_source_owner_node(&node);
    if let Some(owner) = document_target_semantic_node_for_node(&node) {
        let range = document_target_source_range(&owner);
        if should_include_selection_ladder_range(&range, &selection) {
            ranges.push(SourceSelectionLadderRange {
                range,
                select_all_scope: None,
                clipboard_text: None,
            });
        }
    }

    let mut current = raw_block.or(attached_label_owner).or(Some(node));
    while let Some(current_node) = current {
        let range = document_target_source_range(&current_node);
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
            .then_with(|| {
                right
                    .select_all_scope
                    .is_some()
                    .cmp(&left.select_all_scope.is_some())
            })
    });
    ranges.dedup_by(|left, right| {
        left.range.start == right.range.start && left.range.end == right.range.end
    });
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
    tagged_document: &TaggedDocumentIndex,
    semantic_fingerprints: &[SemanticContentFingerprint],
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
    let page_filter = rendered_coverage.page_filter(&range);
    let pages = paged_doc.pages();

    let mut boxes = Vec::new();
    if let Some((start_page, end_page)) = page_filter {
        let end_page = end_page.min(pages.len().saturating_sub(1));
        for (page_index, page) in pages
            .iter()
            .enumerate()
            .take(end_page.saturating_add(1))
            .skip(start_page)
        {
            boxes.extend(selection_boxes_for_page(
                page_index,
                &page.frame,
                source,
                &range,
                tagged_document,
                semantic_fingerprints,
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
                tagged_document,
                semantic_fingerprints,
            ));
        }
    } else {
        for (page_index, page) in pages.iter().enumerate() {
            boxes.extend(selection_boxes_for_page(
                page_index,
                &page.frame,
                source,
                &range,
                tagged_document,
                semantic_fingerprints,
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
    tagged_document: &TaggedDocumentIndex,
    semantic_fingerprints: &[SemanticContentFingerprint],
) -> Vec<RenderedSelectionBox> {
    let mut item_bounds = source_range_bounds_in_frame(
        frame,
        source.id(),
        source,
        range,
        SourceRangeBoundsMode::Exact,
    );
    item_bounds.extend(tagged_region_bounds_for_source_range_in_page(
        tagged_document,
        page_index,
        source,
        range,
        semantic_fingerprints,
    ));
    if item_bounds.is_empty() {
        item_bounds = source_range_bounds_in_frame(
            frame,
            source.id(),
            source,
            range,
            SourceRangeBoundsMode::ContainingSpanFallback,
        );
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
        SourceRangeBoundsQuery {
            source_id,
            source,
            source_range,
            mode,
        },
        Transform::identity(),
        RenderedClip::Unbounded,
        &mut bounds,
    );
    bounds
}

#[derive(Clone, Copy)]
struct SourceRangeBoundsQuery<'a> {
    source_id: FileId,
    source: &'a Source,
    source_range: &'a Range<usize>,
    mode: SourceRangeBoundsMode,
}

fn collect_source_range_bounds_in_frame(
    frame: &Frame,
    query: SourceRangeBoundsQuery<'_>,
    transform: Transform,
    clip: RenderedClip,
    bounds: &mut Vec<RenderedBounds>,
) {
    for &(pos, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                let child_transform = transform
                    .pre_concat(Transform::translate(pos.x, pos.y))
                    .pre_concat(group.transform);
                let child_clip = group.clip.as_ref().map_or(clip, |curve| {
                    clip.intersect(RenderedBounds::from_transformed_rect(
                        Point::zero(),
                        curve.bbox(None),
                        child_transform,
                    ))
                });
                collect_source_range_bounds_in_frame(
                    &group.frame,
                    query,
                    child_transform,
                    child_clip,
                    bounds,
                );
            }
            FrameItem::Shape(shape, span) => {
                if let Some(rendered_bounds) = clip.apply(RenderedBounds::from_transformed_rect(
                    pos,
                    shape.bbox(true),
                    transform,
                )) {
                    collect_box_bounds_for_span(*span, rendered_bounds, query, bounds);
                }
            }
            FrameItem::Image(_, size, span) => {
                if let Some(rendered_bounds) = clip.apply(RenderedBounds::from_transformed_rect(
                    pos,
                    Rect::from_pos_size(Point::zero(), *size),
                    transform,
                )) {
                    collect_box_bounds_for_span(*span, rendered_bounds, query, bounds);
                }
            }
            FrameItem::Text(text) => {
                let mut cursor = pos;
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let (span, span_offset) = glyph.span;
                    if span.id() == Some(query.source_id)
                        && let Some(node) = query.source.find(span)
                    {
                        let node_range = node.range();
                        let glyph_start = node_range.start + usize::from(span_offset);
                        let glyph_end = glyph_start + glyph.range().len();
                        if range_intersects(query.source_range, &(glyph_start..glyph_end))
                            || query
                                .mode
                                .matches_containing_span(&node_range, query.source_range)
                        {
                            let bottom_y = text_caret_bottom_y(text, cursor.y);
                            if let Some(rendered_bounds) =
                                clip.apply(RenderedBounds::from_transformed_rect(
                                    Point::new(cursor.x, bottom_y - text.size),
                                    Rect::from_pos_size(Point::zero(), Size::new(width, text.size)),
                                    transform,
                                ))
                            {
                                bounds.push(rendered_bounds);
                            }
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
    rendered_bounds: RenderedBounds,
    query: SourceRangeBoundsQuery<'_>,
    bounds: &mut Vec<RenderedBounds>,
) {
    if span.id() != Some(query.source_id) {
        return;
    }

    let Some(node) = query.source.find(span) else {
        return;
    };
    let node_range = node.range();
    if range_contains_range(query.source_range, &node_range)
        || query
            .mode
            .matches_containing_span(&node_range, query.source_range)
    {
        bounds.push(rendered_bounds);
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
