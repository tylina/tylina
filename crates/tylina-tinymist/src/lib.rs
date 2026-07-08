use std::{collections::BTreeSet, ops::Range, path::Path};

mod document;
mod error;
mod rendered;
mod session;
mod source;
#[cfg(test)]
mod tests;
mod types;
mod workspace;
mod world;

pub use error::SourceMappingError;
pub use session::{CompiledMappingSnapshot, TinymistSourceMapper, TinymistSourceSession};
pub use types::*;
pub use workspace::MemoryWorkspace;
pub use world::{TylinaCompilerFeat, TylinaPathAccess};

use document::{
    block_equation_target_range_for_node, collapsed_source_range,
    document_deletion_target_for_context, document_structure_entry_target_for_context,
    document_target_for_semantic_node, document_target_leaf_at,
    document_target_semantic_node_for_node, label_attach_target_node_before_offset,
    non_text_document_target_range_for_node,
};
use rendered::{
    find_source_range_bounds_in_frame, rendered_selection_boxes_for_source_range,
    selection_ladder_ranges_for_source_range,
};
use source::*;
use tinymist_query::jump_from_click;
use tinymist_std::typst::TypstDocument;
use tinymist_world::debug_loc::SourceSpanOffset;
use typst::{
    World,
    layout::{Abs, Frame, FrameItem, Point, Size},
    syntax::{FileId, LinkedNode, Side, Source, Span, SyntaxKind},
    text::TextItem,
    visualize::Geometry,
};
use typst_svg::SvgOptions;

#[derive(Debug, Clone, Copy)]
struct MarkupLineMarker {
    text_start: usize,
    has_text: bool,
}

#[derive(Debug)]
struct SpanResolution {
    file_path: String,
    point_offset: usize,
    element_start_offset: usize,
    element_end_offset: usize,
    is_text_like: bool,
}

impl CompiledMappingSnapshot {
    pub fn success_document(&self) -> Result<TypstDocument, SourceMappingError> {
        self.artifact
            .success_doc()
            .ok_or_else(|| SourceMappingError::new("compiled artifact has no document"))
    }

    pub fn render_svg_pages(&self) -> Result<Vec<RenderedSvgPage>, SourceMappingError> {
        let doc = self.paged_document()?;
        let options = SvgOptions {
            render_bleed: false,
            pretty: false,
        };

        Ok(doc
            .pages()
            .iter()
            .enumerate()
            .map(|(page_index, page)| RenderedSvgPage {
                page_index,
                page_size: PageSize {
                    width: page.frame.width().to_pt(),
                    height: page.frame.height().to_pt(),
                },
                svg: typst_svg::svg(page, &options),
            })
            .collect())
    }

    pub fn rendered_positions_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<Vec<PagePoint>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };

        let positions = rendered_caret_positions_for_source_offset(&doc, &source, source_offset);

        Ok(positions)
    }

    pub fn rendered_selection_boxes_for_source_range(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<Vec<RenderedSelectionBox>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };

        let boxes =
            rendered_selection_boxes_for_source_range(&doc, &source, start_offset, end_offset);

        Ok(boxes)
    }

    pub fn selection_ladder_for_source_range(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<Vec<SourceRange>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let file_path = path_for_id(world, source.id())?;

        let mut ranges = Vec::new();
        for range in selection_ladder_ranges_for_source_range(&source, start_offset, end_offset) {
            ranges.push(SourceRange {
                file_path: file_path.clone(),
                start: position_for_offset(&source, &file_path, range.start)?,
                end: position_for_offset(&source, &file_path, range.end)?,
            });
        }

        Ok(ranges)
    }

    pub fn document_target_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<Option<DocumentTarget>, SourceMappingError> {
        self.document_target_for_source_offset_with_context(file_path, source_offset, None)
    }

    pub fn document_target_for_source_offset_with_context(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
        context: Option<DocumentTargetContext>,
    ) -> Result<Option<DocumentTarget>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };
        let file_path = path_for_id(world, source.id())?;
        let source_offset = nearest_char_boundary(source.text(), source_offset);
        let root = LinkedNode::new(source.root());
        if let Some(context) = context {
            if context.intent == Some(DocumentTargetIntent::Delete) {
                if let Some(target) =
                    document_deletion_target_for_context(&source, &file_path, &doc, &root, context)?
                {
                    return Ok(Some(target));
                }
            }

            if let Some(target) =
                document_structure_entry_target_for_context(&source, &file_path, &root, context)?
            {
                return Ok(Some(target));
            }
        }

        let Some(leaf) = document_target_leaf_at(&root, source_offset) else {
            return Ok(None);
        };

        if leaf.kind() == SyntaxKind::Text
            && has_exact_rendered_text_caret_for_source_offset(&doc, &source, source_offset)
        {
            return Ok(Some(DocumentTarget {
                kind: DocumentTargetKind::Text,
                range: collapsed_source_range(&source, &file_path, source_offset)?,
            }));
        }

        let Some(target_node) = document_target_semantic_node_for_node(&leaf) else {
            return Ok(None);
        };
        document_target_for_semantic_node(
            &source,
            &file_path,
            &doc,
            &target_node,
            source_offset,
            false,
            true,
        )
    }

    pub fn label_attach_target_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<Option<DocumentTarget>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };
        let file_path = path_for_id(world, source.id())?;
        let source_offset = nearest_char_boundary(source.text(), source_offset);
        let root = LinkedNode::new(source.root());
        let Some(target_node) =
            label_attach_target_node_before_offset(source.text(), &root, source_offset)
        else {
            return Ok(None);
        };
        let Some(target) = document_target_for_semantic_node(
            &source,
            &file_path,
            &doc,
            &target_node,
            source_offset,
            true,
            false,
        )?
        else {
            return Ok(None);
        };

        if target.kind == DocumentTargetKind::InvisibleSource {
            return Ok(None);
        }

        Ok(Some(target))
    }

    pub fn probe_point_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<PagePoint, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let doc = self.paged_document()?;

        for (page_index, page) in doc.pages().iter().enumerate() {
            if let Some((x, y, height)) = probe_frame_for_source_offset(
                &page.frame,
                source.id(),
                &source,
                source_offset,
                Point::new(Abs::zero(), Abs::zero()),
            ) {
                return Ok(PagePoint {
                    page_index,
                    x,
                    y,
                    height,
                    kind: RenderedPositionKind::Text,
                });
            }
        }

        Err(SourceMappingError::new(format!(
            "source offset has no rendered point: {source_offset}"
        )))
    }

    pub fn font_families_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<Vec<String>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let doc = self.paged_document()?;
        let mut families = BTreeSet::new();

        for page in doc.pages().iter() {
            collect_font_families_for_source_offset(
                &page.frame,
                source.id(),
                &source,
                source_offset,
                &mut families,
            );
        }

        Ok(families.into_iter().collect())
    }

    pub fn resolve_source_range_at_point(
        &self,
        hit: PageHit,
    ) -> Result<Option<SourceRange>, SourceMappingError> {
        let world = self.artifact.world();
        let doc = self.paged_document()?;
        let Some(page) = doc.pages().get(hit.page_index) else {
            return Ok(None);
        };

        let click = Point::new(Abs::pt(hit.x), Abs::pt(hit.y));
        let Some((start, end)) = jump_from_click(world, &page.frame, click) else {
            return Ok(None);
        };

        let start = self.resolve_span_offset(start)?;
        let end = self.resolve_span_offset(end)?;
        if start.file_path != end.file_path {
            return Ok(None);
        }

        let mut start_offset = start.point_offset;
        let mut end_offset = end.point_offset;
        if !start.is_text_like
            && !end.is_text_like
            && start.element_start_offset == end.element_start_offset
            && start.element_end_offset == end.element_end_offset
            && start.element_start_offset < start.element_end_offset
        {
            start_offset = start.element_start_offset;
            end_offset = start.element_end_offset;
        }

        if start_offset > end_offset {
            std::mem::swap(&mut start_offset, &mut end_offset);
        }

        let source = self
            .artifact
            .world()
            .source_by_path(Path::new(&start.file_path))
            .map_err(|err| {
                SourceMappingError::new(format!("failed to resolve mapped source: {err}"))
            })?;

        let file_path = start.file_path;
        let start = position_for_offset(&source, &file_path, start_offset)?;
        let end = position_for_offset(&source, &file_path, end_offset)?;

        Ok(Some(SourceRange {
            file_path,
            start,
            end,
        }))
    }

    fn paged_document(
        &self,
    ) -> Result<std::sync::Arc<typst_layout::PagedDocument>, SourceMappingError> {
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };
        match doc {
            TypstDocument::Paged(doc) => Ok(doc),
            TypstDocument::Html(_) => Err(SourceMappingError::new(
                "source mapping requires a paged Typst document",
            )),
        }
    }

    fn resolve_span_offset(
        &self,
        span_offset: SourceSpanOffset,
    ) -> Result<SpanResolution, SourceMappingError> {
        let world = self.artifact.world();
        let span = span_offset.span;
        let Some(file_id) = span.id() else {
            return Err(SourceMappingError::new("span has no source file id"));
        };
        let source = world.source(file_id).map_err(|err| {
            SourceMappingError::new(format!("failed to resolve span source: {err}"))
        })?;
        let node = source
            .find(span)
            .ok_or_else(|| SourceMappingError::new("span is not present in its source"))?;
        let range = node.range();
        let block_equation_target_range = block_equation_target_range_for_node(&node);
        let special_range =
            block_equation_target_range.or_else(|| non_text_document_target_range_for_node(&node));
        let is_text_like = special_range.is_none()
            && matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText);
        let point_offset = if span_offset.offset <= range.len() {
            range.start + span_offset.offset
        } else {
            range.start
        };
        let file_path = path_for_id(world, file_id)?;
        let element_range = special_range
            .unwrap_or_else(|| source_range_with_leading_code_marker(source.text(), range));

        Ok(SpanResolution {
            file_path,
            point_offset,
            element_start_offset: element_range.start,
            element_end_offset: element_range.end,
            is_text_like,
        })
    }
}

pub(crate) fn rendered_caret_positions_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    fn is_jumpable_text(node: &LinkedNode) -> bool {
        matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText)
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

        return rendered_element_positions_for_source_offset(document, source, cursor);
    };

    let span = node.span();
    let offset = cursor.saturating_sub(node.offset());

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

        if let Some((point, height)) = find_caret_in_frame(
            &page.frame,
            span,
            offset,
            &mut page_distance,
            &mut page_closest_point,
            &mut page_closest_height,
        ) {
            positions.push(PagePoint {
                page_index,
                x: point.x.to_pt(),
                y: point.y.to_pt(),
                height: height.to_pt(),
                kind: RenderedPositionKind::Text,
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
        });
    }

    if positions.is_empty() {
        return rendered_element_positions_for_source_offset(document, source, cursor);
    }

    positions
}

pub(crate) fn has_exact_rendered_text_caret_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> bool {
    fn is_jumpable_text(node: &LinkedNode) -> bool {
        matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText)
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
    let offset = cursor.saturating_sub(node.offset());
    paged_doc
        .pages()
        .iter()
        .any(|page| find_exact_caret_in_frame(&page.frame, span, offset).is_some())
}

fn find_exact_caret_in_frame(frame: &Frame, span: Span, offset: usize) -> Option<(Point, Abs)> {
    for &(mut pos, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                if let Some((point, height)) = find_exact_caret_in_frame(&group.frame, span, offset)
                {
                    return Some((point + pos, height));
                }
            }
            FrameItem::Text(text) => {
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
    if cursor > marker.text_start {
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

fn find_caret_in_frame(
    frame: &Frame,
    span: Span,
    offset: usize,
    min_distance: &mut u64,
    closest_point: &mut Point,
    closest_height: &mut Abs,
) -> Option<(Point, Abs)> {
    for &(mut pos, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                let mut group_distance = *min_distance;
                let mut group_closest_point = Point::default();
                let mut group_closest_height = Abs::zero();
                if let Some((point, height)) = find_caret_in_frame(
                    &group.frame,
                    span,
                    offset,
                    &mut group_distance,
                    &mut group_closest_point,
                    &mut group_closest_height,
                ) {
                    return Some((point + pos, height));
                }

                if group_distance < *min_distance {
                    *min_distance = group_distance;
                    *closest_point = group_closest_point + pos;
                    *closest_height = group_closest_height;
                }
            }
            FrameItem::Text(text) => {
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

                        let distance = if offset < glyph_start {
                            glyph_start - offset
                        } else {
                            offset - glyph_end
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
            }
            _ => {}
        }
    }

    None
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

fn probe_frame_for_source_offset(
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

fn collect_font_families_for_source_offset(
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
