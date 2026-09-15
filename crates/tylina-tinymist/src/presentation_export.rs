mod math;

use std::collections::{BTreeMap, BTreeSet};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use typst::{
    foundations::Smart,
    layout::{Frame, FrameItem, FrameKind, Point, Size, Transform},
    model::Destination,
    text::{FontFlags, FontStretch, FontStyle, TextItem},
    visualize::{ExchangeFormat, Geometry, Image, ImageKind, Paint, RasterFormat, Shape},
};
use typst_layout::Page;
use typst_svg::SvgOptions;

use self::math::{analyze_math_equations, EquationKey};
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
    pub vector_groups: Vec<PresentationVectorGroup>,
    pub fallback_text_count: usize,
    pub fallback_shape_count: usize,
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
        baseline: f64,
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
    Image {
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
    elements: Vec<PresentationEditableElement>,
    fonts: BTreeSet<String>,
    fallback_text_count: usize,
    fallback_shape_count: usize,
    fallback_reasons: BTreeMap<FallbackReason, usize>,
    math_groups: Vec<(EquationKey, EditableBounds)>,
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
            let math_equations = analyze_math_equations(&page.frame, self.artifact.world());
            let mut extraction = PageExtraction {
                elements: vec![],
                fonts: BTreeSet::new(),
                fallback_text_count: 0,
                fallback_shape_count: 0,
                fallback_reasons: BTreeMap::new(),
                math_groups: vec![],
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
                page,
                &|text| math_equations.is_editable(self.artifact.world(), text),
                &|text| math_equations.complex_key(self.artifact.world(), text),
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
            let image_bytes = extraction
                .elements
                .iter()
                .filter_map(|element| match element {
                    PresentationEditableElement::Image { data_base64, .. } => {
                        Some(data_base64.len())
                    }
                    _ => None,
                })
                .sum::<usize>();
            let page_background_bytes =
                non_text_svg.len() + non_text_png_base64.len() + image_bytes;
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
                non_text_svg,
                non_text_png_base64,
                elements: extraction.elements,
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

fn filter_frame_for_presentation(
    frame: &Frame,
    transform: Transform,
    clipped: bool,
    resolve_internal_page: &impl Fn(&Destination) -> Option<usize>,
    page_count: usize,
    page_template: &Page,
    editable_math: &impl Fn(&TextItem) -> bool,
    complex_math: &impl Fn(&TextItem) -> Option<EquationKey>,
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
                if group.clip.is_some() && frame_contains_only_images(&group.frame) {
                    match editable_image_group_element(
                        group,
                        *position,
                        transform,
                        extraction.page_size,
                        page_template,
                    ) {
                        Ok(element) if *element_count < MAX_PRESENTATION_ELEMENTS => {
                            extraction.elements.push(element);
                            *element_count += 1;
                            continue;
                        }
                        Ok(_) => {
                            record_shape_fallback(extraction, FallbackReason::ImageElementBudget);
                            background.push(*position, item.clone());
                            continue;
                        }
                        Err(_) => {}
                    }
                }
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
                    page_template,
                    editable_math,
                    complex_math,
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
                    editable_math(text),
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
                        if reason == FallbackReason::MathFont {
                            if let (Some(key), Some(bounds)) = (
                                complex_math(text),
                                transformed_text_bounds(
                                    text,
                                    *position,
                                    transform,
                                    extraction.page_size,
                                ),
                            ) {
                                record_math_group(extraction, key, bounds);
                            }
                        }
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
            FrameItem::Image(image, size, span) => {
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
                        extraction.elements.push(element);
                        *element_count += 1;
                    }
                    Ok(_) => {
                        record_shape_fallback(extraction, FallbackReason::ImageElementBudget);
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

#[allow(clippy::too_many_arguments)]
fn editable_image_element(
    image: &Image,
    size: Size,
    span: typst::syntax::Span,
    position: Point,
    transform: Transform,
    clipped: bool,
    page_size: Size,
    page_template: &Page,
) -> Result<PresentationEditableElement, FallbackReason> {
    if clipped {
        return Err(FallbackReason::ImageClipped);
    }
    if !axis_aligned_positive(transform) {
        return Err(FallbackReason::ImageTransform);
    }
    let origin = position.transform_inf(transform);
    let x = origin.x.to_pt();
    let y = origin.y.to_pt();
    let width = size.x.to_pt() * transform.sx.get();
    let height = size.y.to_pt() * transform.sy.get();
    if !valid_page_bounds(x, y, width, height, page_size) {
        return Err(FallbackReason::ImageOffPage);
    }

    let (media_type, data_base64) = if let Some(payload) = original_image_payload(image) {
        payload
    } else {
        let mut frame = Frame::new(size, FrameKind::Hard);
        frame.push(Point::zero(), FrameItem::Image(image.clone(), size, span));
        ("image/png", render_image_frame(page_template, frame)?)
    };

    Ok(PresentationEditableElement::Image {
        x,
        y,
        width,
        height,
        media_type,
        data_base64,
        alt_text: image.alt().unwrap_or_default().to_owned(),
    })
}

fn editable_image_group_element(
    group: &typst::layout::GroupItem,
    position: Point,
    transform: Transform,
    page_size: Size,
    page_template: &Page,
) -> Result<PresentationEditableElement, FallbackReason> {
    let group_transform = transform
        .pre_concat(Transform::translate(position.x, position.y))
        .pre_concat(group.transform);
    if !axis_aligned_positive(group_transform) {
        return Err(FallbackReason::ImageTransform);
    }
    let origin = Point::zero().transform_inf(group_transform);
    let size = group.frame.size();
    let x = origin.x.to_pt();
    let y = origin.y.to_pt();
    let width = size.x.to_pt() * group_transform.sx.get();
    let height = size.y.to_pt() * group_transform.sy.get();
    if !valid_page_bounds(x, y, width, height, page_size) {
        return Err(FallbackReason::ImageOffPage);
    }

    let mut isolated_group = group.clone();
    isolated_group.transform = Transform::identity();
    let mut frame = Frame::new(size, FrameKind::Hard);
    frame.push(Point::zero(), FrameItem::Group(isolated_group));
    Ok(PresentationEditableElement::Image {
        x,
        y,
        width,
        height,
        media_type: "image/png",
        data_base64: render_image_frame(page_template, frame)?,
        alt_text: first_image_alt(&group.frame).unwrap_or_default().to_owned(),
    })
}

fn original_image_payload(image: &Image) -> Option<(&'static str, String)> {
    let ImageKind::Raster(raster) = image.kind() else {
        return None;
    };
    if raster.exif_rotation().is_some() {
        return None;
    }
    let RasterFormat::Exchange(format) = raster.format() else {
        return None;
    };
    let media_type = match format {
        ExchangeFormat::Png => "image/png",
        ExchangeFormat::Jpg => "image/jpeg",
        ExchangeFormat::Gif => "image/gif",
        ExchangeFormat::Webp => return None,
    };
    Some((media_type, STANDARD.encode(raster.data())))
}

fn render_image_frame(page_template: &Page, frame: Frame) -> Result<String, FallbackReason> {
    let size = frame.size();
    let mut image_page = page_template.clone();
    image_page.frame = frame;
    image_page.fill = Smart::Custom(None);
    image_page.bleed = Default::default();
    let points = size.x.to_pt() * size.y.to_pt();
    let pixel_per_pt = (300.0_f64 / 72.0).min((MAX_FALLBACK_PIXELS / points).sqrt());
    let png = typst_render::render(
        &image_page,
        &typst_render::RenderOptions {
            pixel_per_pt: pixel_per_pt.into(),
            ..Default::default()
        },
    )
    .encode_png()
    .map_err(|_| FallbackReason::ImageRender)?;
    Ok(STANDARD.encode(png))
}

fn frame_contains_only_images(frame: &Frame) -> bool {
    let mut image_count = 0;
    for (_, item) in frame.items() {
        match item {
            FrameItem::Image(..) => image_count += 1,
            FrameItem::Group(group) if frame_contains_only_images(&group.frame) => {
                image_count += 1;
            }
            FrameItem::Tag(_) => {}
            _ => return false,
        }
    }
    image_count > 0
}

fn first_image_alt(frame: &Frame) -> Option<&str> {
    for (_, item) in frame.items() {
        match item {
            FrameItem::Image(image, ..) => return image.alt(),
            FrameItem::Group(group) => {
                if let Some(alt) = first_image_alt(&group.frame) {
                    return Some(alt);
                }
            }
            _ => {}
        }
    }
    None
}

fn editable_text_element(
    text: &TextItem,
    position: Point,
    transform: Transform,
    clipped: bool,
    page_size: Size,
    editable_math: bool,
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
    let is_math = info.flags.contains(FontFlags::MATH);
    if is_math && !editable_math {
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
        font_family: if is_math {
            "Cambria Math".into()
        } else {
            info.family.clone()
        },
        font_size: text.size.to_pt() * scale,
        baseline: baseline.y.to_pt(),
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

#[derive(Clone, Copy)]
struct EditableBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn transformed_text_bounds(
    text: &TextItem,
    position: Point,
    transform: Transform,
    page_size: Size,
) -> Option<EditableBounds> {
    let metrics = text.font.metrics();
    let left = position.x;
    let right = position.x + text.width();
    let top = position.y - metrics.ascender.at(text.size);
    let bottom = position.y - metrics.descender.at(text.size);
    let corners = [
        Point::new(left, top),
        Point::new(right, top),
        Point::new(right, bottom),
        Point::new(left, bottom),
    ];
    let transformed = corners.map(|point| point.transform_inf(transform));
    let padding = 0.5;
    let x = (transformed
        .iter()
        .map(|point| point.x.to_pt())
        .fold(f64::INFINITY, f64::min)
        - padding)
        .max(0.0);
    let y = (transformed
        .iter()
        .map(|point| point.y.to_pt())
        .fold(f64::INFINITY, f64::min)
        - padding)
        .max(0.0);
    let right = (transformed
        .iter()
        .map(|point| point.x.to_pt())
        .fold(f64::NEG_INFINITY, f64::max)
        + padding)
        .min(page_size.x.to_pt());
    let bottom = (transformed
        .iter()
        .map(|point| point.y.to_pt())
        .fold(f64::NEG_INFINITY, f64::max)
        + padding)
        .min(page_size.y.to_pt());
    (right > x && bottom > y).then_some(EditableBounds {
        x,
        y,
        width: right - x,
        height: bottom - y,
    })
}

fn record_math_group(extraction: &mut PageExtraction, key: EquationKey, bounds: EditableBounds) {
    if let Some((_, current)) = extraction
        .math_groups
        .iter_mut()
        .find(|(current, _)| *current == key)
    {
        let right = (current.x + current.width).max(bounds.x + bounds.width);
        let bottom = (current.y + current.height).max(bounds.y + bounds.height);
        current.x = current.x.min(bounds.x);
        current.y = current.y.min(bounds.y);
        current.width = right - current.x;
        current.height = bottom - current.y;
    } else {
        extraction.math_groups.push((key, bounds));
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
