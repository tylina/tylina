use typst::{
    layout::{Point, Size, Transform},
    text::TextItem,
};

use super::math::EquationKey;

#[derive(Debug, Eq, PartialEq)]
pub(super) enum MathGroupKey {
    Source(EquationKey),
    Container(String),
}

#[derive(Clone, Copy)]
pub(super) struct EditableBounds {
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) width: f64,
    pub(super) height: f64,
}

pub(super) fn transformed_text_bounds(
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

pub(super) fn record_math_group(
    groups: &mut Vec<(MathGroupKey, EditableBounds)>,
    key: MathGroupKey,
    bounds: EditableBounds,
) {
    if let Some((_, current)) = groups.iter_mut().find(|(current, _)| current == &key) {
        let right = (current.x + current.width).max(bounds.x + bounds.width);
        let bottom = (current.y + current.height).max(bounds.y + bounds.height);
        current.x = current.x.min(bounds.x);
        current.y = current.y.min(bounds.y);
        current.width = right - current.x;
        current.height = bottom - current.y;
    } else {
        groups.push((key, bounds));
    }
}
