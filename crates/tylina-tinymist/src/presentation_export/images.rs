use base64::{engine::general_purpose::STANDARD, Engine as _};
use typst::{
    foundations::Smart,
    layout::{Frame, FrameItem, FrameKind, Point, Size, Transform},
    visualize::{ExchangeFormat, Image, ImageKind, RasterFormat},
};
use typst_layout::Page;

use super::{
    axis_aligned_positive, valid_page_bounds, FallbackReason, PresentationEditableElement,
    MAX_FALLBACK_PIXELS,
};

#[allow(clippy::too_many_arguments)]
pub(super) fn editable_image_element(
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
        paint_order: 0,
        x,
        y,
        width,
        height,
        media_type,
        data_base64,
        alt_text: image.alt().unwrap_or_default().to_owned(),
    })
}

pub(super) fn editable_image_group_element(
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
        paint_order: 0,
        x,
        y,
        width,
        height,
        media_type: "image/png",
        data_base64: render_image_frame(page_template, frame)?,
        alt_text: first_image_alt(&group.frame).unwrap_or_default().to_owned(),
    })
}

pub(super) fn frame_contains_only_images(frame: &Frame) -> bool {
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
