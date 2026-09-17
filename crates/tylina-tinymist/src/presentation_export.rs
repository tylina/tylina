mod background;
mod images;
mod math;
mod math_group;
mod paragraph;
mod text;
mod text_container;

use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;
use typst::{
    foundations::Smart,
    introspection::Location,
    layout::{Frame, FrameItem, Point, Size, Transform},
    model::Destination,
    text::TextItem,
    visualize::{Geometry, Paint, Shape},
};
use typst_layout::Page;
use typst_svg::SvgOptions;

pub use self::background::PresentationPageBackground;
use self::{
    background::extract_page_background,
    images::{editable_image_element, editable_image_group_element, frame_contains_only_images},
    math::{EquationKey, analyze_math_equations},
    math_group::{EditableBounds, MathGroupKey, record_math_group, transformed_text_bounds},
    paragraph::merge_native_paragraph,
    text::{TextLayoutTracker, editable_paragraph_line, editable_text_element},
    text_container::{SourceTextKey, source_text_key},
};
use crate::{CompiledMappingSnapshot, SourceMappingError};

const MAX_PRESENTATION_PAGES: usize = 1_000;
const MAX_PRESENTATION_ELEMENTS: usize = 100_000;
const MAX_PRESENTATION_FALLBACK_LAYERS: usize = 512;
const MAX_PAGE_BACKGROUND_BYTES: usize = 16 * 1024 * 1024;
const MAX_TOTAL_BACKGROUND_BYTES: usize = 64 * 1024 * 1024;
const MAX_FALLBACK_PIXELS: f64 = 4_000_000.0;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresentationExportModel {
    pub pages: Vec<PresentationPageModel>,
    pub fonts: Vec<String>,
    pub editable_text_count: usize,
    pub editable_shape_count: usize,
    pub fallback_text_count: usize,
    pub fallback_shape_count: usize,
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresentationPageModel {
    pub page_index: usize,
    pub width: f64,
    pub height: f64,
    pub background: Option<PresentationPageBackground>,
    pub fallback_layers: Vec<PresentationFallbackLayer>,
    pub elements: Vec<PresentationEditableElement>,
    pub vector_groups: Vec<PresentationVectorGroup>,
    pub fallback_text_count: usize,
    pub fallback_shape_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresentationFallbackLayer {
    pub kind: &'static str,
    pub paint_order: usize,
    pub svg: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresentationVectorGroup {
    pub id: String,
    pub kind: &'static str,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresentationTextBox {
    pub id: String,
    pub paragraph_id: String,
    pub line_index: usize,
    pub x: f64,
    pub width: f64,
    pub alignment: PresentationTextAlignment,
    pub reflow: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_spacing: Option<f64>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PresentationTextAlignment {
    Left,
    Center,
    Right,
    Justify,
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PresentationEditableElement {
    Text {
        paint_order: usize,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        text: String,
        font_family: String,
        font_size: f64,
        baseline: f64,
        color: String,
        bold: bool,
        italic: bool,
        rtl: bool,
        text_box: Option<PresentationTextBox>,
    },
    Rectangle {
        paint_order: usize,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        fill_color: String,
    },
    Image {
        paint_order: usize,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        media_type: &'static str,
        data_base64: String,
        alt_text: String,
    },
    Link {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        url: String,
    },
    SlideLink {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        page_index: usize,
    },
}

#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
enum FallbackReason {
    Clipped,
    ComplexPaint,
    MathFont,
    NonHorizontalGlyphs,
    NonUniformTransform,
    OffPage,
    StretchedFont,
    TextStroke,
    ShapeClipped,
    ShapeComplexPaint,
    ShapeOffPage,
    ShapeStroke,
    ShapeTransform,
    ShapeUnsupportedGeometry,
    ImageClipped,
    ImageOffPage,
    ImageTransform,
    ImageElementBudget,
    ImageRender,
    ShapeElementBudget,
    ElementBudget,
}

struct PageExtraction {
    links: Vec<PresentationEditableElement>,
    fonts: BTreeSet<String>,
    fallback_text_count: usize,
    fallback_shape_count: usize,
    fallback_reasons: BTreeMap<FallbackReason, usize>,
    math_groups: Vec<(MathGroupKey, EditableBounds)>,
    page_size: Size,
}

enum ExtractedPaintLayer {
    Fallback(Frame),
    Editable(PresentationEditableElement),
}

impl CompiledMappingSnapshot {
    pub fn presentation_export_model(&self) -> Result<PresentationExportModel, SourceMappingError> {
        let document = self.paged_document()?;
        if document.pages().is_empty() {
            return Err(SourceMappingError::new(
                "PPTX export requires at least one page",
            ));
        }
        if document.pages().len() > MAX_PRESENTATION_PAGES {
            return Err(SourceMappingError::new(format!(
                "PPTX export exceeds the {MAX_PRESENTATION_PAGES}-page budget"
            )));
        }

        let mut pages = Vec::with_capacity(document.pages().len());
        let mut fonts = BTreeSet::new();
        let mut fallback_reasons = BTreeMap::new();
        let mut editable_text_count = 0;
        let mut editable_shape_count = 0;
        let mut fallback_text_count = 0;
        let mut fallback_shape_count = 0;
        let mut element_count = 0;
        let mut total_background_bytes = 0;
        let mut text_layout_tracker = TextLayoutTracker::default();
        let options = SvgOptions {
            render_bleed: false,
            pretty: false,
        };

        for (page_index, page) in document.pages().iter().enumerate() {
            text_layout_tracker.start_page();
            let background = extract_page_background(page, &options);
            let math_equations = analyze_math_equations(&page.frame, self.artifact.world());
            let mut extraction = PageExtraction {
                links: vec![],
                fonts: BTreeSet::new(),
                fallback_text_count: 0,
                fallback_shape_count: 0,
                fallback_reasons: BTreeMap::new(),
                math_groups: vec![],
                page_size: page.frame.size(),
            };
            let mut paint_layers = filter_frame_for_presentation(
                &page.frame,
                Transform::identity(),
                false,
                &|destination| match destination {
                    Destination::Position(position) => Some(position.page.get() - 1),
                    Destination::Location(location) => document
                        .introspector()
                        .position(*location)
                        .map(|position| position.page.get() - 1),
                    Destination::Url(_) => None,
                },
                document.pages().len(),
                page,
                &|text| math_equations.editable_key(self.artifact.world(), text),
                &|text| math_equations.complex_key(self.artifact.world(), text),
                &|location| math_equations.location_is_complex(location),
                &|text| source_text_key(self.artifact.world(), text),
                &mut extraction,
                &mut element_count,
                &mut text_layout_tracker,
                0,
            );
            text_layout_tracker
                .finalize_page_text_containers(&mut paint_layers, extraction.page_size);
            let fallback_layer_count = paint_layers
                .iter()
                .filter(|layer| matches!(layer, ExtractedPaintLayer::Fallback(_)))
                .count();
            if fallback_layer_count > MAX_PRESENTATION_FALLBACK_LAYERS {
                return Err(SourceMappingError::new(format!(
                    "PPTX page {} exceeds the {MAX_PRESENTATION_FALLBACK_LAYERS}-fallback-layer budget",
                    page_index + 1
                )));
            }

            let mut fallback_layers = Vec::with_capacity(fallback_layer_count);
            let mut elements = Vec::new();
            let mut page_background_bytes = background
                .as_ref()
                .map_or(0, PresentationPageBackground::encoded_len);
            for (paint_order, layer) in paint_layers.into_iter().enumerate() {
                match layer {
                    ExtractedPaintLayer::Fallback(frame) => {
                        let mut background_page = page.clone();
                        background_page.frame = frame;
                        background_page.fill = Smart::Custom(None);
                        background_page.bleed = Default::default();
                        let svg = typst_svg::svg(&background_page, &options);
                        page_background_bytes += svg.len();
                        fallback_layers.push(PresentationFallbackLayer {
                            kind: "fallback",
                            paint_order,
                            svg,
                        });
                    }
                    ExtractedPaintLayer::Editable(mut element) => {
                        set_element_paint_order(&mut element, paint_order);
                        elements.push(element);
                    }
                }
            }
            elements.extend(extraction.links);
            let image_bytes = elements
                .iter()
                .filter_map(|element| match element {
                    PresentationEditableElement::Image { data_base64, .. } => {
                        Some(data_base64.len())
                    }
                    _ => None,
                })
                .sum::<usize>();
            page_background_bytes += image_bytes;
            if page_background_bytes > MAX_PAGE_BACKGROUND_BYTES {
                return Err(SourceMappingError::new(format!(
                    "PPTX background for page {} exceeds the {MAX_PAGE_BACKGROUND_BYTES}-byte budget",
                    page_index + 1
                )));
            }
            total_background_bytes += page_background_bytes;
            if total_background_bytes > MAX_TOTAL_BACKGROUND_BYTES {
                return Err(SourceMappingError::new(format!(
                    "PPTX backgrounds exceed the {MAX_TOTAL_BACKGROUND_BYTES}-byte budget"
                )));
            }

            editable_text_count += elements
                .iter()
                .filter(|element| matches!(element, PresentationEditableElement::Text { .. }))
                .count();
            editable_shape_count += elements
                .iter()
                .filter(|element| {
                    matches!(
                        element,
                        PresentationEditableElement::Rectangle { .. }
                            | PresentationEditableElement::Image { .. }
                    )
                })
                .count();
            fallback_text_count += extraction.fallback_text_count;
            fallback_shape_count += extraction.fallback_shape_count;
            fonts.extend(extraction.fonts);
            for (reason, count) in extraction.fallback_reasons {
                *fallback_reasons.entry(reason).or_insert(0) += count;
            }
            let vector_groups = extraction
                .math_groups
                .iter()
                .enumerate()
                .map(|(index, (_, bounds))| PresentationVectorGroup {
                    id: format!("formula-{}", index + 1),
                    kind: "math",
                    x: bounds.x,
                    y: bounds.y,
                    width: bounds.width,
                    height: bounds.height,
                })
                .collect();
            pages.push(PresentationPageModel {
                page_index,
                width: page.frame.width().to_pt(),
                height: page.frame.height().to_pt(),
                background,
                fallback_layers,
                elements,
                vector_groups,
                fallback_text_count: extraction.fallback_text_count,
                fallback_shape_count: extraction.fallback_shape_count,
            });
        }

        Ok(PresentationExportModel {
            pages,
            fonts: fonts.into_iter().collect(),
            editable_text_count,
            editable_shape_count,
            fallback_text_count,
            fallback_shape_count,
            warnings: fallback_reasons
                .into_iter()
                .map(|(reason, count)| fallback_warning(reason, count))
                .collect(),
        })
    }
}

#[allow(clippy::too_many_arguments)]
fn filter_frame_for_presentation(
    frame: &Frame,
    transform: Transform,
    clipped: bool,
    resolve_internal_page: &impl Fn(&Destination) -> Option<usize>,
    page_count: usize,
    page_template: &Page,
    editable_math: &impl Fn(&TextItem) -> Option<EquationKey>,
    complex_math: &impl Fn(&TextItem) -> Option<EquationKey>,
    equation_is_complex: &impl Fn(Location) -> bool,
    source_text: &impl Fn(&TextItem) -> Option<SourceTextKey>,
    extraction: &mut PageExtraction,
    element_count: &mut usize,
    text_layout_tracker: &mut TextLayoutTracker,
    depth: usize,
) -> Vec<ExtractedPaintLayer> {
    let mut layers = vec![];
    for (position, item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                text_layout_tracker.break_source_text_run();
                let paragraph_line =
                    text_layout_tracker
                        .claim_paragraph_line(depth)
                        .and_then(|identity| {
                            editable_paragraph_line(
                                group,
                                *position,
                                transform,
                                clipped,
                                extraction.page_size,
                                editable_math,
                                equation_is_complex,
                                identity,
                            )
                        });
                if let Some(elements) = paragraph_line {
                    let child_transform = transform
                        .pre_concat(Transform::translate(position.x, position.y))
                        .pre_concat(group.transform);
                    collect_link_overlays(
                        &group.frame,
                        child_transform,
                        clipped || group.clip.is_some(),
                        resolve_internal_page,
                        page_count,
                        extraction.page_size,
                        &mut extraction.links,
                        element_count,
                    );
                    if elements.len() <= MAX_PRESENTATION_ELEMENTS.saturating_sub(*element_count) {
                        for element in &elements {
                            if let PresentationEditableElement::Text { font_family, .. } = element {
                                extraction.fonts.insert(font_family.clone());
                            }
                        }
                        *element_count += elements.len();
                        layers.extend(elements.into_iter().map(ExtractedPaintLayer::Editable));
                    } else {
                        for _ in &elements {
                            record_text_fallback(extraction, FallbackReason::ElementBudget);
                        }
                        push_fallback_item(&mut layers, frame, *position, item.clone());
                    }
                    continue;
                }
                if text_layout_tracker.active_complex_equation_id().is_none()
                    && group.clip.is_some()
                    && frame_contains_only_images(&group.frame)
                {
                    match editable_image_group_element(
                        group,
                        *position,
                        transform,
                        extraction.page_size,
                        page_template,
                    ) {
                        Ok(element) if *element_count < MAX_PRESENTATION_ELEMENTS => {
                            layers.push(ExtractedPaintLayer::Editable(element));
                            *element_count += 1;
                            continue;
                        }
                        Ok(_) => {
                            record_shape_fallback(extraction, FallbackReason::ImageElementBudget);
                            push_fallback_item(&mut layers, frame, *position, item.clone());
                            continue;
                        }
                        Err(_) => {}
                    }
                }
                let child_transform = transform
                    .pre_concat(Transform::translate(position.x, position.y))
                    .pre_concat(group.transform);
                let child_layers = filter_frame_for_presentation(
                    &group.frame,
                    child_transform,
                    clipped || group.clip.is_some(),
                    resolve_internal_page,
                    page_count,
                    page_template,
                    editable_math,
                    complex_math,
                    equation_is_complex,
                    source_text,
                    extraction,
                    element_count,
                    text_layout_tracker,
                    depth + 1,
                );
                for child_layer in child_layers {
                    match child_layer {
                        ExtractedPaintLayer::Fallback(child_frame) => {
                            let mut background_group = group.clone();
                            background_group.frame = child_frame;
                            push_fallback_item(
                                &mut layers,
                                frame,
                                *position,
                                FrameItem::Group(background_group),
                            );
                        }
                        ExtractedPaintLayer::Editable(element) => {
                            layers.push(ExtractedPaintLayer::Editable(element));
                        }
                    }
                }
            }
            FrameItem::Text(text) => {
                if let Some(container_id) = text_layout_tracker
                    .active_complex_equation_id()
                    .map(str::to_owned)
                {
                    text_layout_tracker.break_source_text_run();
                    if let Some(bounds) =
                        transformed_text_bounds(text, *position, transform, extraction.page_size)
                    {
                        record_math_group(
                            &mut extraction.math_groups,
                            MathGroupKey::Container(container_id),
                            bounds,
                        );
                    }
                    record_text_fallback(extraction, FallbackReason::MathFont);
                    push_fallback_item(&mut layers, frame, *position, item.clone());
                    continue;
                }
                let editable_math_key = editable_math(text);
                match editable_text_element(
                    text,
                    *position,
                    transform,
                    clipped,
                    extraction.page_size,
                    editable_math_key.is_some(),
                    text_layout_tracker.inside_equation(),
                ) {
                    Ok(mut element) if *element_count < MAX_PRESENTATION_ELEMENTS => {
                        if let PresentationEditableElement::Text {
                            x,
                            width,
                            rtl,
                            text_box,
                            ..
                        } = &mut element
                        {
                            *text_box = text_layout_tracker.semantic_text_box(
                                *rtl,
                                *x,
                                *width,
                                editable_math_key.is_some(),
                                source_text(text),
                                depth,
                            );
                        }
                        if let PresentationEditableElement::Text { font_family, .. } = &element {
                            extraction.fonts.insert(font_family.clone());
                        }
                        layers.push(ExtractedPaintLayer::Editable(element));
                        *element_count += 1;
                    }
                    Ok(_) => {
                        text_layout_tracker.break_source_text_run();
                        record_text_fallback(extraction, FallbackReason::ElementBudget);
                        push_fallback_item(&mut layers, frame, *position, item.clone());
                    }
                    Err(reason) => {
                        text_layout_tracker.break_source_text_run();
                        let math_group = if reason == FallbackReason::MathFont {
                            complex_math(text).zip(transformed_text_bounds(
                                text,
                                *position,
                                transform,
                                extraction.page_size,
                            ))
                        } else {
                            None
                        };
                        if let Some((key, bounds)) = math_group {
                            record_math_group(
                                &mut extraction.math_groups,
                                MathGroupKey::Source(key),
                                bounds,
                            );
                        }
                        record_text_fallback(extraction, reason);
                        push_fallback_item(&mut layers, frame, *position, item.clone());
                    }
                }
            }
            FrameItem::Shape(shape, span) if span.id().is_some() => {
                text_layout_tracker.break_source_text_run();
                if text_layout_tracker.active_complex_equation_id().is_some() {
                    record_shape_fallback(extraction, FallbackReason::ShapeUnsupportedGeometry);
                    push_fallback_item(&mut layers, frame, *position, item.clone());
                    continue;
                }
                match editable_rectangle_element(
                    shape,
                    *position,
                    transform,
                    clipped,
                    extraction.page_size,
                ) {
                    Ok(element) if *element_count < MAX_PRESENTATION_ELEMENTS => {
                        layers.push(ExtractedPaintLayer::Editable(element));
                        *element_count += 1;
                    }
                    Ok(_) => {
                        record_shape_fallback(extraction, FallbackReason::ShapeElementBudget);
                        push_fallback_item(&mut layers, frame, *position, item.clone());
                    }
                    Err(reason) => {
                        record_shape_fallback(extraction, reason);
                        push_fallback_item(&mut layers, frame, *position, item.clone());
                    }
                }
            }
            FrameItem::Image(image, size, span) => {
                text_layout_tracker.break_source_text_run();
                if text_layout_tracker.active_complex_equation_id().is_some() {
                    record_shape_fallback(extraction, FallbackReason::ImageRender);
                    push_fallback_item(&mut layers, frame, *position, item.clone());
                    continue;
                }
                match editable_image_element(
                    image,
                    *size,
                    *span,
                    *position,
                    transform,
                    clipped,
                    extraction.page_size,
                    page_template,
                ) {
                    Ok(element) if *element_count < MAX_PRESENTATION_ELEMENTS => {
                        layers.push(ExtractedPaintLayer::Editable(element));
                        *element_count += 1;
                    }
                    Ok(_) => {
                        record_shape_fallback(extraction, FallbackReason::ImageElementBudget);
                        push_fallback_item(&mut layers, frame, *position, item.clone());
                    }
                    Err(reason) => {
                        record_shape_fallback(extraction, reason);
                        push_fallback_item(&mut layers, frame, *position, item.clone());
                    }
                }
            }
            FrameItem::Link(destination, size)
                if !clipped
                    && axis_aligned_positive(transform)
                    && *element_count < MAX_PRESENTATION_ELEMENTS =>
            {
                text_layout_tracker.break_source_text_run();
                if let Some(element) = editable_link_element(
                    destination,
                    *size,
                    *position,
                    transform,
                    extraction.page_size,
                    resolve_internal_page,
                    page_count,
                ) {
                    extraction.links.push(element);
                    *element_count += 1;
                }
            }
            FrameItem::Link(..) => text_layout_tracker.break_source_text_run(),
            FrameItem::Tag(tag) => {
                let completed =
                    text_layout_tracker.observe_tag(tag, depth, layers.len(), equation_is_complex);
                if let Some(paragraph) = completed.paragraph {
                    merge_native_paragraph(&mut layers, paragraph, element_count);
                }
            }
            _ => {
                text_layout_tracker.break_source_text_run();
                push_fallback_item(&mut layers, frame, *position, item.clone());
            }
        }
    }
    layers
}

#[allow(clippy::too_many_arguments)]
fn collect_link_overlays(
    frame: &Frame,
    transform: Transform,
    clipped: bool,
    resolve_internal_page: &impl Fn(&Destination) -> Option<usize>,
    page_count: usize,
    page_size: Size,
    links: &mut Vec<PresentationEditableElement>,
    element_count: &mut usize,
) {
    if *element_count >= MAX_PRESENTATION_ELEMENTS {
        return;
    }
    for (position, item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                let child_transform = transform
                    .pre_concat(Transform::translate(position.x, position.y))
                    .pre_concat(group.transform);
                collect_link_overlays(
                    &group.frame,
                    child_transform,
                    clipped || group.clip.is_some(),
                    resolve_internal_page,
                    page_count,
                    page_size,
                    links,
                    element_count,
                );
            }
            FrameItem::Link(destination, size)
                if !clipped
                    && axis_aligned_positive(transform)
                    && *element_count < MAX_PRESENTATION_ELEMENTS =>
            {
                if let Some(element) = editable_link_element(
                    destination,
                    *size,
                    *position,
                    transform,
                    page_size,
                    resolve_internal_page,
                    page_count,
                ) {
                    links.push(element);
                    *element_count += 1;
                }
            }
            _ => {}
        }
        if *element_count >= MAX_PRESENTATION_ELEMENTS {
            return;
        }
    }
}

fn push_fallback_item(
    layers: &mut Vec<ExtractedPaintLayer>,
    frame: &Frame,
    position: Point,
    item: FrameItem,
) {
    if let Some(ExtractedPaintLayer::Fallback(background)) = layers.last_mut() {
        background.push(position, item);
        return;
    }
    let mut background = empty_frame_like(frame);
    background.push(position, item);
    layers.push(ExtractedPaintLayer::Fallback(background));
}

fn empty_frame_like(frame: &Frame) -> Frame {
    let mut empty = Frame::new(frame.size(), frame.kind());
    if frame.has_baseline() {
        empty.set_baseline(frame.baseline());
    }
    empty
}

fn editable_rectangle_element(
    shape: &Shape,
    position: Point,
    transform: Transform,
    clipped: bool,
    page_size: Size,
) -> Result<PresentationEditableElement, FallbackReason> {
    if clipped {
        return Err(FallbackReason::ShapeClipped);
    }
    if !axis_aligned_positive(transform) {
        return Err(FallbackReason::ShapeTransform);
    }
    let Geometry::Rect(size) = shape.geometry else {
        return Err(FallbackReason::ShapeUnsupportedGeometry);
    };
    if shape.stroke.is_some() {
        return Err(FallbackReason::ShapeStroke);
    }
    let Some(Paint::Solid(fill)) = &shape.fill else {
        return Err(FallbackReason::ShapeComplexPaint);
    };
    let fill_color = fill.to_hex().to_string();
    if fill_color.len() != 7 {
        return Err(FallbackReason::ShapeComplexPaint);
    }

    let origin = position.transform_inf(transform);
    let x = origin.x.to_pt();
    let y = origin.y.to_pt();
    let width = size.x.to_pt() * transform.sx.get();
    let height = size.y.to_pt() * transform.sy.get();
    if !valid_page_bounds(x, y, width, height, page_size) {
        return Err(FallbackReason::ShapeOffPage);
    }

    Ok(PresentationEditableElement::Rectangle {
        paint_order: 0,
        x,
        y,
        width,
        height,
        fill_color,
    })
}

fn set_element_paint_order(element: &mut PresentationEditableElement, paint_order: usize) {
    match element {
        PresentationEditableElement::Text {
            paint_order: order, ..
        }
        | PresentationEditableElement::Rectangle {
            paint_order: order, ..
        }
        | PresentationEditableElement::Image {
            paint_order: order, ..
        } => *order = paint_order,
        PresentationEditableElement::Link { .. }
        | PresentationEditableElement::SlideLink { .. } => {
            unreachable!("links are not presentation paint layers")
        }
    }
}

fn editable_link_bounds(
    position: Point,
    size: Size,
    transform: Transform,
    page_size: Size,
) -> Option<EditableBounds> {
    let origin = position.transform_inf(transform);
    let x = origin.x.to_pt();
    let y = origin.y.to_pt();
    let width = size.x.to_pt() * transform.sx.get();
    let height = size.y.to_pt() * transform.sy.get();
    valid_page_bounds(x, y, width, height, page_size).then_some(EditableBounds {
        x,
        y,
        width,
        height,
    })
}

fn editable_link_element(
    destination: &Destination,
    size: Size,
    position: Point,
    transform: Transform,
    page_size: Size,
    resolve_internal_page: &impl Fn(&Destination) -> Option<usize>,
    page_count: usize,
) -> Option<PresentationEditableElement> {
    let bounds = editable_link_bounds(position, size, transform, page_size)?;
    match destination {
        Destination::Url(url) => Some(PresentationEditableElement::Link {
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height,
            url: url.to_string(),
        }),
        Destination::Position(_) | Destination::Location(_) => resolve_internal_page(destination)
            .filter(|page_index| *page_index < page_count)
            .map(|page_index| PresentationEditableElement::SlideLink {
                x: bounds.x,
                y: bounds.y,
                width: bounds.width,
                height: bounds.height,
                page_index,
            }),
    }
}

fn uniform_positive_transform(transform: Transform) -> bool {
    axis_aligned_positive(transform) && (transform.sx.get() - transform.sy.get()).abs() <= 0.000_001
}

fn axis_aligned_positive(transform: Transform) -> bool {
    transform.kx.get().abs() <= f64::EPSILON
        && transform.ky.get().abs() <= f64::EPSILON
        && transform.sx.get() > 0.0
        && transform.sy.get() > 0.0
}

fn valid_page_bounds(x: f64, y: f64, width: f64, height: f64, page_size: Size) -> bool {
    [x, y, width, height].into_iter().all(f64::is_finite)
        && width > 0.0
        && height > 0.0
        && x >= 0.0
        && y >= 0.0
        && x + width <= page_size.x.to_pt() + 0.01
        && y + height <= page_size.y.to_pt() + 0.01
}

fn record_text_fallback(extraction: &mut PageExtraction, reason: FallbackReason) {
    extraction.fallback_text_count += 1;
    *extraction.fallback_reasons.entry(reason).or_insert(0) += 1;
}

fn record_shape_fallback(extraction: &mut PageExtraction, reason: FallbackReason) {
    extraction.fallback_shape_count += 1;
    *extraction.fallback_reasons.entry(reason).or_insert(0) += 1;
}

fn fallback_warning(reason: FallbackReason, count: usize) -> String {
    let (unit, detail) = match reason {
        FallbackReason::Clipped => ("text run(s)", "clipped text"),
        FallbackReason::ComplexPaint => ("text run(s)", "transparent, gradient, or tiled text"),
        FallbackReason::MathFont => ("text run(s)", "mathematical text"),
        FallbackReason::NonHorizontalGlyphs => ("text run(s)", "vertical text"),
        FallbackReason::NonUniformTransform => {
            ("text run(s)", "rotated, reflected, or stretched text")
        }
        FallbackReason::OffPage => ("text run(s)", "text crossing a page boundary"),
        FallbackReason::StretchedFont => ("text run(s)", "condensed or expanded font text"),
        FallbackReason::TextStroke => ("text run(s)", "outlined text"),
        FallbackReason::ShapeClipped => ("shape(s)", "clipped shape"),
        FallbackReason::ShapeComplexPaint => (
            "shape(s)",
            "transparent, gradient, tiled, or unfilled shape",
        ),
        FallbackReason::ShapeOffPage => ("shape(s)", "shape crossing a page boundary"),
        FallbackReason::ShapeStroke => ("shape(s)", "shape with a stroke"),
        FallbackReason::ShapeTransform => ("shape(s)", "rotated, reflected, or skewed shape"),
        FallbackReason::ShapeUnsupportedGeometry => ("shape(s)", "non-rectangular shape"),
        FallbackReason::ImageClipped => ("image(s)", "clipped image content"),
        FallbackReason::ImageOffPage => ("image(s)", "image crossing a page boundary"),
        FallbackReason::ImageTransform => ("image(s)", "rotated, reflected, or skewed image"),
        FallbackReason::ImageElementBudget => {
            ("image(s)", "image beyond the editable-element budget")
        }
        FallbackReason::ImageRender => ("image(s)", "image that could not be rendered"),
        FallbackReason::ShapeElementBudget => {
            ("shape(s)", "shape beyond the editable-element budget")
        }
        FallbackReason::ElementBudget => ("text run(s)", "text beyond the editable-element budget"),
    };
    format!("Kept {count} {unit} of {detail} in the vector background for visual fidelity.")
}
