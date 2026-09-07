use std::{
    collections::{HashSet, hash_map::DefaultHasher},
    hash::{Hash, Hasher},
    ops::{ControlFlow, Range},
};

use tinymist_std::typst::TypstDocument;
use tinymist_world::debug_loc::SourceSpanOffset;
use typst::{
    World,
    foundations::{Content, Value},
    introspection::{Location, Tag},
    layout::{Frame, FrameItem, Point, Rect, Transform},
    syntax::{FileId, Source, Span},
    visualize::{ImageElem, ImageKind},
};

use crate::{
    rendered::{RenderedBounds, RenderedClip, text_caret_bottom_y},
    source::{range_contains_range, source_range_with_leading_code_marker},
};

#[derive(Debug, Clone)]
struct TaggedRegion {
    span: Span,
    fingerprint: SemanticContentFingerprint,
    bounds: RenderedBounds,
    visual_bounds: Vec<RenderedBounds>,
    has_owned_visual: bool,
    has_multiple_visual_rows: bool,
    has_non_text_visual: bool,
    depth: usize,
}

impl TaggedRegion {
    fn contains_visual(&self, point: Point) -> bool {
        self.visual_bounds
            .iter()
            .any(|bounds| bounds.contains(point))
    }

    fn contains_semantic_surface(&self, point: Point) -> bool {
        self.contains_visual(point)
            || ((self.has_multiple_visual_rows || self.has_non_text_visual)
                && self.bounds.contains(point))
    }
}

#[derive(Debug)]
struct ActiveTag {
    location: Location,
    span: Span,
    fingerprint: SemanticContentFingerprint,
    bounds: Option<RenderedBounds>,
    visual_bounds: Vec<RenderedBounds>,
    has_owned_visual: bool,
    has_non_text_visual: bool,
    depth: usize,
}

#[derive(Debug)]
pub(crate) struct TaggedDocumentIndex {
    pages: Vec<Vec<TaggedRegion>>,
}

impl TaggedDocumentIndex {
    pub(crate) fn new(document: &TypstDocument) -> Self {
        let TypstDocument::Paged(document) = document else {
            return Self { pages: Vec::new() };
        };
        Self::new_paged(document)
    }

    pub(crate) fn new_paged(document: &typst_layout::PagedDocument) -> Self {
        let mut active = Vec::new();
        let mut pages = Vec::with_capacity(document.pages().len());
        for page in document.pages() {
            let mut regions = Vec::new();
            collect_tagged_regions(
                &page.frame,
                Transform::identity(),
                RenderedClip::Unbounded,
                &mut active,
                &mut regions,
            );
            regions.extend(active.iter_mut().filter_map(take_active_tag_region));
            pages.push(regions);
        }
        Self { pages }
    }

    fn page_regions(&self, page_index: usize) -> &[TaggedRegion] {
        self.pages.get(page_index).map_or(&[], Vec::as_slice)
    }

    pub(crate) fn has_semantic_output_for(
        &self,
        fingerprints: &[SemanticContentFingerprint],
    ) -> bool {
        !fingerprints.is_empty()
            && self.pages.iter().flatten().any(|region| {
                region.has_owned_visual
                    && fingerprints.iter().any(|fingerprint| {
                        fingerprint.match_distance(&region.fingerprint).is_some()
                    })
            })
    }

    pub(crate) fn has_direct_output_for_source_range(
        &self,
        source: &Source,
        source_range: &Range<usize>,
    ) -> bool {
        self.pages
            .iter()
            .flatten()
            .any(|region| tagged_region_directly_matches_source_range(region, source, source_range))
    }

    pub(crate) fn selection_needs_semantic_geometry(
        &self,
        source: &Source,
        source_range: &Range<usize>,
        fingerprints: &[SemanticContentFingerprint],
    ) -> bool {
        self.pages.iter().any(|regions| {
            // Selection already prefers direct source spans on each physical page.
            // A semantic index is needed only if equivalence could add geometry.
            !regions.iter().any(|region| {
                tagged_region_directly_matches_source_range(region, source, source_range)
            }) && regions.iter().any(|region| {
                fingerprints.iter().any(|fingerprint| {
                    fingerprint
                        .selection_match_distance(&region.fingerprint, source, source_range)
                        .is_some()
                })
            })
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct SemanticContentFingerprint(pub(crate) Vec<u64>, Vec<Span>);

impl SemanticContentFingerprint {
    pub(crate) fn is_owned_by_source_range(&self, source: &Source, range: &Range<usize>) -> bool {
        let mut has_owned_span = false;
        for span in &self.1 {
            if span.id() != Some(source.id()) {
                continue;
            }
            let Some(node) = source.find(*span) else {
                return false;
            };
            if !range_contains_range(range, &node.range()) {
                return false;
            }
            has_owned_span = true;
        }
        has_owned_span
    }

    fn selection_match_distance(
        &self,
        realized: &Self,
        source: &Source,
        range: &Range<usize>,
    ) -> Option<usize> {
        // A package can add atoms with foreign spans around source-backed content.
        // Such atoms alone cannot identify this selection on another page.
        if self.is_owned_by_source_range(source, range)
            && !realized.1.iter().any(|span| {
                span.id() == Some(source.id())
                    && source
                        .find(*span)
                        .is_some_and(|node| range_contains_range(range, &node.range()))
            })
        {
            return None;
        }
        self.match_distance(realized)
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub(crate) fn match_distance(&self, realized: &Self) -> Option<usize> {
        if self.is_empty() || realized.is_empty() {
            return None;
        }
        if self.0.len() == 1 && realized.0.len() != 1 {
            return None;
        }
        (contains_atom_subsequence(&realized.0, &self.0)
            || contains_atom_subsequence(&self.0, &realized.0))
        .then_some(self.0.len().abs_diff(realized.0.len()))
    }
}

fn contains_atom_subsequence(haystack: &[u64], needle: &[u64]) -> bool {
    if needle.is_empty() {
        return false;
    }
    let mut remaining = needle.iter();
    let Some(mut expected) = remaining.next() else {
        return false;
    };
    for atom in haystack {
        if atom != expected {
            continue;
        }
        let Some(next) = remaining.next() else {
            return true;
        };
        expected = next;
    }
    false
}

pub(crate) fn semantic_content_fingerprint(content: &Content) -> SemanticContentFingerprint {
    let mut atoms = Vec::new();
    let mut spans = Vec::new();
    let _ = content.traverse(&mut |nested| -> ControlFlow<()> {
        if nested.span().is_detached() {
            return ControlFlow::Continue(());
        }
        let fields = nested.fields();
        if fields
            .iter()
            .any(|(_, value)| value_contains_content(value))
        {
            return ControlFlow::Continue(());
        }
        let mut hasher = DefaultHasher::new();
        nested.elem().hash(&mut hasher);
        nested.span().hash(&mut hasher);
        for (_, value) in fields {
            hash_non_content_value(&value, &mut hasher);
        }
        atoms.push(hasher.finish());
        spans.push(nested.span());
        if let Some(image) = nested.to_packed::<ImageElem>() {
            atoms.push(semantic_span_atom(nested.span()));
            atoms.push(semantic_image_atom(
                nested.span(),
                &image.source.derived.data,
            ));
        }
        ControlFlow::Continue(())
    });
    SemanticContentFingerprint(atoms, spans)
}

fn semantic_span_atom(span: Span) -> u64 {
    let mut hasher = DefaultHasher::new();
    "tylina-semantic-span".hash(&mut hasher);
    span.hash(&mut hasher);
    hasher.finish()
}

fn semantic_image_atom(span: Span, data: &impl Hash) -> u64 {
    let mut hasher = DefaultHasher::new();
    "tylina-semantic-image".hash(&mut hasher);
    span.hash(&mut hasher);
    data.hash(&mut hasher);
    hasher.finish()
}

fn semantic_frame_visual_fingerprint(
    item: &FrameItem,
) -> Option<(Span, SemanticContentFingerprint)> {
    match item {
        FrameItem::Image(image, _, span) if !span.is_detached() => {
            let mut atoms = vec![semantic_span_atom(*span)];
            let data = match image.kind() {
                ImageKind::Raster(image) => Some(image.data()),
                ImageKind::Svg(image) => Some(image.data()),
                ImageKind::Pdf(_) => None,
            };
            if let Some(data) = data {
                atoms.push(semantic_image_atom(*span, data));
            }
            Some((*span, SemanticContentFingerprint(atoms, vec![*span])))
        }
        _ => None,
    }
}

fn value_contains_content(value: &Value) -> bool {
    match value {
        Value::Content(_) => true,
        Value::Array(array) => array.iter().any(value_contains_content),
        Value::Dict(dict) => dict.iter().any(|(_, value)| value_contains_content(value)),
        Value::Args(args) => args
            .items
            .iter()
            .any(|argument| value_contains_content(&argument.value.v)),
        _ => false,
    }
}

fn hash_non_content_value(value: &Value, hasher: &mut DefaultHasher) {
    std::mem::discriminant(value).hash(hasher);
    match value {
        Value::Content(_) => {}
        Value::Array(array) => {
            array.len().hash(hasher);
            for value in array.iter() {
                hash_non_content_value(value, hasher);
            }
        }
        Value::Dict(dict) => {
            dict.len().hash(hasher);
            for (_, value) in dict.iter() {
                hash_non_content_value(value, hasher);
            }
        }
        _ => value.hash(hasher),
    }
}

pub(crate) fn tagged_source_span_offset_at_point<W: World>(
    world: &W,
    index: &TaggedDocumentIndex,
    page_index: usize,
    point: Point,
    allowed_source_ids: Option<&HashSet<FileId>>,
) -> Option<SourceSpanOffset> {
    index
        .page_regions(page_index)
        .iter()
        .filter(|region| region.contains_visual(point))
        .filter_map(|region| {
            let id = region.span.id()?;
            if allowed_source_ids.is_some_and(|allowed| !allowed.contains(&id)) {
                return None;
            }
            let source = world.source(id).ok()?;
            let source_range = source.find(region.span)?.range();
            Some((region, source_range.len()))
        })
        .min_by(|(left, left_source_len), (right, right_source_len)| {
            left.bounds
                .area()
                .total_cmp(&right.bounds.area())
                .then_with(|| left_source_len.cmp(right_source_len))
                .then_with(|| right.depth.cmp(&left.depth))
        })
        .map(|(region, _)| SourceSpanOffset {
            span: region.span,
            offset: 0,
        })
}

pub(crate) fn tagged_content_fingerprints_at_point(
    index: &TaggedDocumentIndex,
    page_index: usize,
    point: Point,
) -> Vec<SemanticContentFingerprint> {
    let mut regions = index
        .page_regions(page_index)
        .iter()
        .filter(|region| region.contains_semantic_surface(point))
        .collect::<Vec<_>>();
    regions.sort_by(|left, right| {
        right
            .contains_visual(point)
            .cmp(&left.contains_visual(point))
            .then_with(|| left.bounds.area().total_cmp(&right.bounds.area()))
            .then_with(|| right.depth.cmp(&left.depth))
    });
    let mut fingerprints = Vec::new();
    for region in regions {
        if !region.fingerprint.is_empty() && !fingerprints.contains(&region.fingerprint) {
            fingerprints.push(region.fingerprint.clone());
        }
    }
    fingerprints
}

pub(crate) fn tagged_region_bounds_for_source_range_in_page(
    index: &TaggedDocumentIndex,
    page_index: usize,
    source: &Source,
    source_range: &Range<usize>,
    semantic_fingerprints: &[SemanticContentFingerprint],
) -> Vec<RenderedBounds> {
    tagged_region_bounds_for_source_range(
        index.page_regions(page_index),
        source,
        source_range,
        semantic_fingerprints,
    )
}

pub(crate) fn tagged_region_bounds_for_source_range_in_frame(
    frame: &Frame,
    source: &Source,
    source_range: &Range<usize>,
    semantic_fingerprints: &[SemanticContentFingerprint],
) -> Vec<RenderedBounds> {
    let regions = tagged_regions_in_frame(frame);
    tagged_region_bounds_for_source_range(&regions, source, source_range, semantic_fingerprints)
}

fn tagged_region_bounds_for_source_range(
    regions: &[TaggedRegion],
    source: &Source,
    source_range: &Range<usize>,
    semantic_fingerprints: &[SemanticContentFingerprint],
) -> Vec<RenderedBounds> {
    let mut direct_bounds = Vec::new();
    let mut semantic_matches = Vec::new();
    for region in regions {
        let direct_match =
            tagged_region_directly_matches_source_range(region, source, source_range);
        if direct_match {
            direct_bounds.push(region.bounds);
            continue;
        }
        if let Some(distance) = semantic_fingerprints
            .iter()
            .filter_map(|fingerprint| {
                fingerprint.selection_match_distance(&region.fingerprint, source, source_range)
            })
            .min()
        {
            semantic_matches.push((distance, region.bounds));
        }
    }
    if !direct_bounds.is_empty() {
        return direct_bounds;
    }
    let Some(best_distance) = semantic_matches.iter().map(|(distance, _)| *distance).min() else {
        return direct_bounds;
    };
    direct_bounds.extend(
        semantic_matches
            .into_iter()
            .filter_map(|(distance, bounds)| (distance == best_distance).then_some(bounds)),
    );
    direct_bounds
}

fn tagged_region_directly_matches_source_range(
    region: &TaggedRegion,
    source: &Source,
    source_range: &Range<usize>,
) -> bool {
    region.span.id() == Some(source.id())
        && source.find(region.span).is_some_and(|node| {
            let range = source_range_with_leading_code_marker(source.text(), node.range());
            range_contains_range(source_range, &range)
        })
}

fn tagged_regions_in_frame(frame: &Frame) -> Vec<TaggedRegion> {
    let mut active = Vec::new();
    let mut regions = Vec::new();
    collect_tagged_regions(
        frame,
        Transform::identity(),
        RenderedClip::Unbounded,
        &mut active,
        &mut regions,
    );
    regions.extend(active.into_iter().filter_map(finish_active_tag));
    regions
}

fn collect_tagged_regions(
    frame: &Frame,
    transform: Transform,
    clip: RenderedClip,
    active: &mut Vec<ActiveTag>,
    regions: &mut Vec<TaggedRegion>,
) {
    for &(pos, ref item) in frame.items() {
        match item {
            FrameItem::Tag(Tag::Start(content, _)) => active.push(ActiveTag {
                location: content
                    .location()
                    .expect("frame start tags must be located"),
                span: content.span(),
                fingerprint: semantic_content_fingerprint(content),
                bounds: None,
                visual_bounds: Vec::new(),
                has_owned_visual: false,
                has_non_text_visual: false,
                depth: active.len(),
            }),
            FrameItem::Tag(Tag::End(location, ..)) => {
                let Some(index) = active
                    .iter()
                    .rposition(|candidate| candidate.location == *location)
                else {
                    continue;
                };
                let closed = active.remove(index);
                if let Some(region) = finish_active_tag(closed) {
                    regions.push(region);
                }
            }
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
                collect_tagged_regions(&group.frame, child_transform, child_clip, active, regions);
            }
            FrameItem::Text(text) => {
                let mut cursor = pos;
                let bottom_y = text_caret_bottom_y(text, pos.y);
                let mut text_bounds: Option<RenderedBounds> = None;
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let bounds = RenderedBounds::from_transformed_rect(
                        Point::new(cursor.x, bottom_y - text.size),
                        Rect::from_pos_size(
                            Point::zero(),
                            typst::layout::Size::new(width, text.size),
                        ),
                        transform,
                    );
                    if let Some(bounds) = clip.apply(bounds) {
                        if let Some(existing) = &mut text_bounds {
                            existing.include(bounds);
                        } else {
                            text_bounds = Some(bounds);
                        }
                    }
                    cursor.x += width;
                }
                include_visual_bounds(active, text_bounds, false);
            }
            FrameItem::Shape(shape, _) => {
                let bounds =
                    RenderedBounds::from_transformed_rect(pos, shape.bbox(true), transform);
                let bounds = clip.apply(bounds);
                include_visual_bounds(active, bounds, true);
            }
            FrameItem::Image(_, size, _) => {
                let bounds = RenderedBounds::from_transformed_rect(
                    pos,
                    Rect::from_pos_size(Point::zero(), *size),
                    transform,
                );
                let bounds = clip.apply(bounds);
                include_visual_bounds(active, bounds, true);
                include_frame_visual_region(item, bounds, active.len(), regions);
            }
            FrameItem::Link(..) => {}
        }
    }
}

fn include_frame_visual_region(
    item: &FrameItem,
    bounds: Option<RenderedBounds>,
    depth: usize,
    regions: &mut Vec<TaggedRegion>,
) {
    let Some(bounds) = bounds else {
        return;
    };
    let Some((span, fingerprint)) = semantic_frame_visual_fingerprint(item) else {
        return;
    };
    if let Some(region) = tagged_region(span, fingerprint, bounds, vec![bounds], true, true, depth)
    {
        regions.push(region);
    }
}

fn include_visual_bounds(
    active: &mut [ActiveTag],
    bounds: Option<RenderedBounds>,
    is_non_text: bool,
) {
    let Some(bounds) = bounds else {
        return;
    };
    let owner_index = active.len().checked_sub(1);
    for (index, tag) in active.iter_mut().enumerate() {
        if let Some(existing) = &mut tag.bounds {
            existing.include(bounds);
        } else {
            tag.bounds = Some(bounds);
        }
        tag.visual_bounds.push(bounds);
        tag.has_owned_visual |= owner_index == Some(index);
        tag.has_non_text_visual |= is_non_text;
    }
}

fn finish_active_tag(tag: ActiveTag) -> Option<TaggedRegion> {
    tagged_region(
        tag.span,
        tag.fingerprint,
        tag.bounds?,
        tag.visual_bounds,
        tag.has_owned_visual,
        tag.has_non_text_visual,
        tag.depth,
    )
}

fn take_active_tag_region(tag: &mut ActiveTag) -> Option<TaggedRegion> {
    tagged_region(
        tag.span,
        tag.fingerprint.clone(),
        tag.bounds.take()?,
        std::mem::take(&mut tag.visual_bounds),
        std::mem::take(&mut tag.has_owned_visual),
        std::mem::take(&mut tag.has_non_text_visual),
        tag.depth,
    )
}

fn tagged_region(
    span: Span,
    fingerprint: SemanticContentFingerprint,
    bounds: RenderedBounds,
    visual_bounds: Vec<RenderedBounds>,
    has_owned_visual: bool,
    has_non_text_visual: bool,
    depth: usize,
) -> Option<TaggedRegion> {
    let has_multiple_visual_rows = has_multiple_visual_rows(&visual_bounds);
    Some(TaggedRegion {
        span,
        fingerprint,
        bounds,
        visual_bounds,
        has_owned_visual,
        has_multiple_visual_rows,
        has_non_text_visual,
        depth,
    })
}

fn has_multiple_visual_rows(bounds: &[RenderedBounds]) -> bool {
    let mut vertical_intervals = bounds
        .iter()
        .map(|bounds| (bounds.min_y, bounds.max_y))
        .collect::<Vec<_>>();
    vertical_intervals.sort_by(|left, right| left.0.total_cmp(&right.0));

    let Some((_, mut current_end)) = vertical_intervals.first().copied() else {
        return false;
    };
    for (start, end) in vertical_intervals.into_iter().skip(1) {
        if start > current_end {
            return true;
        }
        current_end = current_end.max(end);
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bounds(min_x: f64, min_y: f64, max_x: f64, max_y: f64) -> RenderedBounds {
        RenderedBounds {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    #[test]
    fn horizontal_gaps_do_not_turn_a_single_row_into_a_solid_semantic_surface() {
        assert!(!has_multiple_visual_rows(&[
            bounds(0.0, 0.0, 10.0, 10.0),
            bounds(30.0, 0.0, 40.0, 10.0),
        ]));
    }

    #[test]
    fn separate_rendered_rows_expose_their_shared_semantic_surface() {
        assert!(has_multiple_visual_rows(&[
            bounds(0.0, 0.0, 10.0, 10.0),
            bounds(0.0, 20.0, 10.0, 30.0),
        ]));
    }

    #[test]
    fn semantic_fingerprints_match_wrapped_and_realized_subcontent() {
        fn fingerprint(atoms: Vec<u64>) -> SemanticContentFingerprint {
            SemanticContentFingerprint(atoms, Vec::new())
        }

        let source = fingerprint(vec![2, 3]);
        assert_eq!(
            source.match_distance(&fingerprint(vec![1, 2, 3, 4])),
            Some(2),
        );
        assert_eq!(
            source.match_distance(&fingerprint(vec![1, 2, 9, 3, 4])),
            Some(3),
        );
        assert_eq!(source.match_distance(&fingerprint(vec![3])), Some(1),);
        assert_eq!(source.match_distance(&fingerprint(vec![2, 4])), None);
        assert_eq!(
            fingerprint(vec![2]).match_distance(&fingerprint(vec![1, 2, 3])),
            None
        );
    }
}
