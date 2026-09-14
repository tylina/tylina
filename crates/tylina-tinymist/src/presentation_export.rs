use std::collections::{BTreeMap, BTreeSet};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::Serialize;
use typst::{
    layout::{Frame, FrameItem, Point, Size, Transform},
    model::Destination,
    text::{FontFlags, FontStretch, FontStyle, TextItem},
    visualize::{Geometry, Paint, Shape},
};
use typst_svg::SvgOptions;

use crate::{CompiledMappingSnapshot, SourceMappingError};

const MAX_PRESENTATION_PAGES: usize = 1_000;
const MAX_PRESENTATION_ELEMENTS: usize = 100_000;
const MAX_PAGE_BACKGROUND_BYTES: usize = 16 * 1024 * 1024;
const MAX_TOTAL_BACKGROUND_BYTES: usize = 64 * 1024 * 1024;
const MAX_FALLBACK_PIXELS: f64 = 4_000_000.0;
const FALLBACK_PIXEL_PER_POINT: f64 = 96.0 / 72.0;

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
    pub non_text_svg: String,
    pub non_text_png_base64: String,
    pub elements: Vec<PresentationEditableElement>,
    pub fallback_text_count: usize,
    pub fallback_shape_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PresentationEditableElement {
    Text {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        text: String,
        font_family: String,
        font_size: f64,
        color: String,
        bold: bool,
        italic: bool,
    },
    Rectangle {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        fill_color: String,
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
    ShapeElementBudget,
    ElementBudget,
}

struct PageExtraction {
    elements: Vec<PresentationEditableElement>,
    fonts: BTreeSet<String>,
    fallback_text_count: usize,
    fallback_shape_count: usize,
    fallback_reasons: BTreeMap<FallbackReason, usize>,
    page_size: Size,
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
        let options = SvgOptions {
            render_bleed: false,
            pretty: false,
        };

        for (page_index, page) in document.pages().iter().enumerate() {
            let mut extraction = PageExtraction {
                elements: vec![],
                fonts: BTreeSet::new(),
                fallback_text_count: 0,
                fallback_shape_count: 0,
                fallback_reasons: BTreeMap::new(),
                page_size: page.frame.size(),
            };
            let background_frame = filter_frame_for_presentation(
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
                &mut extraction,
                &mut element_count,
            );
            let mut background_page = page.clone();
            background_page.frame = background_frame;
            let non_text_svg = typst_svg::svg(&background_page, &options);
            let page_points =
                background_page.frame.width().to_pt() * background_page.frame.height().to_pt();
            let pixel_per_pt =
                FALLBACK_PIXEL_PER_POINT.min((MAX_FALLBACK_PIXELS / page_points).sqrt());
            let fallback = typst_render::render(
                &background_page,
                &typst_render::RenderOptions {
                    pixel_per_pt: pixel_per_pt.into(),
                    ..Default::default()
                },
            )
            .encode_png()
            .map_err(|error| {
                SourceMappingError::new(format!(
                    "failed to encode the PPTX vector fallback for page {}: {error}",
                    page_index + 1
                ))
            })?;
            let non_text_png_base64 = STANDARD.encode(fallback);
            let page_background_bytes = non_text_svg.len() + non_text_png_base64.len();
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

            editable_text_count += extraction
                .elements
                .iter()
                .filter(|element| matches!(element, PresentationEditableElement::Text { .. }))
                .count();
            editable_shape_count += extraction
                .elements
                .iter()
                .filter(|element| matches!(element, PresentationEditableElement::Rectangle { .. }))
                .count();
            fallback_text_count += extraction.fallback_text_count;
            fallback_shape_count += extraction.fallback_shape_count;
            fonts.extend(extraction.fonts);
            for (reason, count) in extraction.fallback_reasons {
                *fallback_reasons.entry(reason).or_insert(0) += count;
            }
            pages.push(PresentationPageModel {
                page_index,
                width: page.frame.width().to_pt(),
                height: page.frame.height().to_pt(),
                non_text_svg,
                non_text_png_base64,
                elements: extraction.elements,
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

fn filter_frame_for_presentation(
    frame: &Frame,
    transform: Transform,
    clipped: bool,
    resolve_internal_page: &impl Fn(&Destination) -> Option<usize>,
    page_count: usize,
    extraction: &mut PageExtraction,
    element_count: &mut usize,
) -> Frame {
    let mut background = Frame::new(frame.size(), frame.kind());
    if frame.has_baseline() {
        background.set_baseline(frame.baseline());
    }
    for (position, item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                let child_transform = transform
                    .pre_concat(Transform::translate(position.x, position.y))
                    .pre_concat(group.transform);
                let mut background_group = group.clone();
                background_group.frame = filter_frame_for_presentation(
                    &group.frame,
                    child_transform,
                    clipped || group.clip.is_some(),
                    resolve_internal_page,
                    page_count,
                    extraction,
                    element_count,
                );
                background.push(*position, FrameItem::Group(background_group));
            }
            FrameItem::Text(text) => {
                match editable_text_element(
                    text,
                    *position,
                    transform,
                    clipped,
                    extraction.page_size,
                ) {
                    Ok(element) if *element_count < MAX_PRESENTATION_ELEMENTS => {
                        if let PresentationEditableElement::Text { font_family, .. } = &element {
                            extraction.fonts.insert(font_family.clone());
                        }
                        extraction.elements.push(element);
                        *element_count += 1;
                    }
                    Ok(_) => {
                        record_text_fallback(extraction, FallbackReason::ElementBudget);
                        background.push(*position, item.clone());
                    }
                    Err(reason) => {
                        record_text_fallback(extraction, reason);
                        background.push(*position, item.clone());
                    }
                }
            }
            FrameItem::Shape(shape, span) if span.id().is_some() => {
                match editable_rectangle_element(
                    shape,
                    *position,
                    transform,
                    clipped,
                    extraction.page_size,
                ) {
                    Ok(element) if *element_count < MAX_PRESENTATION_ELEMENTS => {
                        extraction.elements.push(element);
                        *element_count += 1;
                    }
                    Ok(_) => {
                        record_shape_fallback(extraction, FallbackReason::ShapeElementBudget);
                        background.push(*position, item.clone());
                    }
                    Err(reason) => {
                        record_shape_fallback(extraction, reason);
                        background.push(*position, item.clone());
                    }
                }
            }
            FrameItem::Link(destination, size)
                if !clipped
                    && axis_aligned_positive(transform)
                    && *element_count < MAX_PRESENTATION_ELEMENTS =>
            {
                if let Some(bounds) =
                    editable_link_bounds(*position, *size, transform, extraction.page_size)
                {
                    let element = match destination {
                        Destination::Url(url) => Some(PresentationEditableElement::Link {
                            x: bounds.x,
                            y: bounds.y,
                            width: bounds.width,
                            height: bounds.height,
                            url: url.to_string(),
                        }),
                        Destination::Position(_) | Destination::Location(_) => {
                            resolve_internal_page(destination)
                                .filter(|page_index| *page_index < page_count)
                                .map(|page_index| PresentationEditableElement::SlideLink {
                                    x: bounds.x,
                                    y: bounds.y,
                                    width: bounds.width,
                                    height: bounds.height,
                                    page_index,
                                })
                        }
                    };
                    if let Some(element) = element {
                        extraction.elements.push(element);
                        *element_count += 1;
                    } else {
                        background.push(*position, item.clone());
                    }
                } else {
                    background.push(*position, item.clone());
                }
            }
            _ => background.push(*position, item.clone()),
        }
    }
    background
}

fn editable_text_element(
    text: &TextItem,
    position: Point,
    transform: Transform,
    clipped: bool,
    page_size: Size,
) -> Result<PresentationEditableElement, FallbackReason> {
    if clipped {
        return Err(FallbackReason::Clipped);
    }
    if !uniform_positive_transform(transform) {
        return Err(FallbackReason::NonUniformTransform);
    }
    if text.stroke.is_some() {
        return Err(FallbackReason::TextStroke);
    }
    let Paint::Solid(color) = &text.fill else {
        return Err(FallbackReason::ComplexPaint);
    };
    let color = color.to_hex().to_string();
    if color.len() != 7 {
        return Err(FallbackReason::ComplexPaint);
    }
    if text
        .glyphs
        .iter()
        .any(|glyph| glyph.y_advance.get().abs() > f64::EPSILON)
    {
        return Err(FallbackReason::NonHorizontalGlyphs);
    }
    let info = text.font.font().info();
    if info.flags.contains(FontFlags::MATH) {
        return Err(FallbackReason::MathFont);
    }
    if info.variant.stretch != FontStretch::NORMAL {
        return Err(FallbackReason::StretchedFont);
    }

    let scale = transform.sx.get();
    let baseline = position.transform_inf(transform);
    let ascent = text.font.metrics().ascender.at(text.size).to_pt() * scale;
    let descent = text.font.metrics().descender.at(text.size).to_pt() * scale;
    let x = baseline.x.to_pt();
    let y = baseline.y.to_pt() - ascent;
    let width = text.width().to_pt() * scale;
    let height = ascent - descent;
    if !valid_page_bounds(x, y, width, height, page_size) {
        return Err(FallbackReason::OffPage);
    }
    let variant = info.variant;
    Ok(PresentationEditableElement::Text {
        x,
        y,
        width,
        height,
        text: text.text.to_string(),
        font_family: info.family.clone(),
        font_size: text.size.to_pt() * scale,
        color,
        bold: variant.weight.to_number() >= 600,
        italic: matches!(variant.style, FontStyle::Italic | FontStyle::Oblique),
    })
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
        x,
        y,
        width,
        height,
        fill_color,
    })
}

struct EditableBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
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
        FallbackReason::ShapeElementBudget => {
            ("shape(s)", "shape beyond the editable-element budget")
        }
        FallbackReason::ElementBudget => ("text run(s)", "text beyond the editable-element budget"),
    };
    format!("Kept {count} {unit} of {detail} in the vector background for visual fidelity.")
}
