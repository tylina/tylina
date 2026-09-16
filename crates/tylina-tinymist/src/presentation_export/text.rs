use std::ops::ControlFlow;

use typst::{
    foundations::Content,
    introspection::{Location, Tag},
    layout::{
        AlignElem, BlockElem, BoxElem, Dir, Frame, FrameItem, GroupItem, HAlignment, HElem,
        HideElem, MoveElem, PadElem, PlaceElem, Point, RepeatElem, RotateElem, ScaleElem, Size,
        SkewElem, Transform, VElem,
    },
    math::EquationElem,
    model::ParElem,
    text::{FontFlags, FontStretch, FontStyle, LinebreakElem, RawElem, RawLine, TextItem},
    visualize::Paint,
};
use unicode_bidi::{BidiClass, bidi_class};

use super::{
    ExtractedPaintLayer, FallbackReason, PresentationEditableElement, PresentationTextAlignment,
    PresentationTextBox, uniform_positive_transform, valid_page_bounds,
};

const ALIGNMENT_TOLERANCE_POINTS: f64 = 0.02;

#[derive(Default)]
pub(super) struct TextLayoutTracker {
    paragraphs: Vec<ActiveParagraph>,
    raw_blocks: Vec<ActiveRawBlock>,
    equations: Vec<ActiveEquation>,
}

struct ActiveParagraph {
    location: Location,
    owner_depth: usize,
    paragraph_id: String,
    next_line_index: usize,
    justify: bool,
    indented: bool,
    text: String,
    layer_start: Option<usize>,
    has_non_reflow_layout: bool,
}

struct ActiveRawBlock {
    location: Location,
    container_id: String,
    alignment: PresentationTextAlignment,
    current_line: Option<ActiveRawLine>,
}

struct ActiveRawLine {
    location: Location,
    line_index: usize,
}

struct ActiveEquation {
    location: Location,
    container_id: String,
}

pub(super) struct ParagraphLineIdentity {
    location: Location,
    paragraph_id: String,
    line_index: usize,
    justify: bool,
    indented: bool,
}

pub(super) struct CompletedParagraph {
    pub(super) paragraph_id: String,
    pub(super) text: String,
    pub(super) layer_start: usize,
    pub(super) justify: bool,
    pub(super) indented: bool,
    pub(super) has_non_reflow_layout: bool,
}

pub(super) struct CompletedTextLayout {
    pub(super) paragraph: Option<CompletedParagraph>,
    pub(super) text_container_id: Option<String>,
}

impl TextLayoutTracker {
    pub(super) fn start_page(&mut self) {
        for active in &mut self.paragraphs {
            active.layer_start = None;
        }
        for active in &mut self.raw_blocks {
            active.current_line = None;
        }
    }

    pub(super) fn observe_tag(
        &mut self,
        tag: &Tag,
        depth: usize,
        layer_count: usize,
    ) -> CompletedTextLayout {
        CompletedTextLayout {
            paragraph: self.observe_paragraph_tag(tag, depth, layer_count),
            text_container_id: self.observe_semantic_text_tag(tag),
        }
    }

    fn observe_paragraph_tag(
        &mut self,
        tag: &Tag,
        depth: usize,
        layer_count: usize,
    ) -> Option<CompletedParagraph> {
        match tag {
            Tag::Start(content, _) => {
                let paragraph = content.to_packed::<ParElem>()?;
                let location = tag.location();
                let first_line_indent = paragraph
                    .first_line_indent
                    .as_option()
                    .as_ref()
                    .map(|indent| indent.amount())
                    .unwrap_or_default();
                let hanging_indent = paragraph
                    .hanging_indent
                    .as_option()
                    .as_ref()
                    .copied()
                    .unwrap_or_default();
                self.paragraphs.retain(|active| active.location != location);
                self.paragraphs.push(ActiveParagraph {
                    location,
                    owner_depth: depth,
                    paragraph_id: format!("paragraph-{:032x}", location.hash()),
                    next_line_index: 0,
                    justify: paragraph
                        .justify
                        .as_option()
                        .as_ref()
                        .copied()
                        .unwrap_or(false),
                    indented: first_line_indent != Default::default()
                        || hanging_indent != Default::default(),
                    text: paragraph.body.plain_text().to_string(),
                    layer_start: Some(layer_count),
                    has_non_reflow_layout: contains_non_reflow_layout(&paragraph.body),
                });
                None
            }
            Tag::End(location, ..) => {
                let index = self
                    .paragraphs
                    .iter()
                    .rposition(|active| active.location == *location)?;
                let active = &self.paragraphs[index];
                let completed = (active.owner_depth == depth)
                    .then(|| {
                        active.layer_start.map(|layer_start| CompletedParagraph {
                            paragraph_id: active.paragraph_id.clone(),
                            text: active.text.clone(),
                            layer_start,
                            justify: active.justify,
                            indented: active.indented,
                            has_non_reflow_layout: active.has_non_reflow_layout,
                        })
                    })
                    .flatten();
                self.paragraphs.truncate(index);
                completed
            }
        }
    }

    pub(super) fn claim_paragraph_line(&mut self, depth: usize) -> Option<ParagraphLineIdentity> {
        let active = self
            .paragraphs
            .last_mut()
            .filter(|active| active.owner_depth == depth)?;
        let line_index = active.next_line_index;
        active.next_line_index += 1;
        Some(ParagraphLineIdentity {
            location: active.location,
            paragraph_id: active.paragraph_id.clone(),
            line_index,
            justify: active.justify,
            indented: active.indented,
        })
    }

    pub(super) fn semantic_text_box(
        &self,
        rtl: bool,
        run_x: f64,
        run_width: f64,
        editable_math: bool,
    ) -> Option<PresentationTextBox> {
        if rtl {
            return None;
        }
        if let Some(active) = self.raw_blocks.last() {
            if let Some(line) = active.current_line.as_ref() {
                return Some(PresentationTextBox {
                    id: format!("{}-line-{}", active.container_id, line.line_index),
                    paragraph_id: active.container_id.clone(),
                    line_index: line.line_index,
                    x: run_x,
                    width: run_width,
                    alignment: active.alignment,
                    reflow: false,
                    line_spacing: None,
                });
            }
        }
        let equation = editable_math.then(|| self.equations.last()).flatten()?;
        Some(PresentationTextBox {
            id: format!("{}-line-0", equation.container_id),
            paragraph_id: equation.container_id.clone(),
            line_index: 0,
            x: run_x,
            width: run_width,
            alignment: PresentationTextAlignment::Left,
            reflow: false,
            line_spacing: None,
        })
    }

    pub(super) fn finalize_active_text_containers(
        &self,
        layers: &mut [ExtractedPaintLayer],
        page_size: Size,
    ) {
        for active in &self.raw_blocks {
            finalize_semantic_text_container(layers, &active.container_id, page_size);
        }
        for active in &self.equations {
            finalize_semantic_text_container(layers, &active.container_id, page_size);
        }
    }

    fn observe_semantic_text_tag(&mut self, tag: &Tag) -> Option<String> {
        match tag {
            Tag::Start(content, _) => {
                if let Some(raw) = content.to_packed::<RawElem>() {
                    if !raw.block.as_option().as_ref().copied().unwrap_or(false) {
                        return None;
                    }
                    let location = tag.location();
                    self.raw_blocks.retain(|active| active.location != location);
                    self.raw_blocks.push(ActiveRawBlock {
                        location,
                        container_id: format!("raw-{:032x}", location.hash()),
                        alignment: raw_text_alignment(
                            raw.align.as_option().as_ref().copied().unwrap_or_default(),
                        ),
                        current_line: None,
                    });
                    return None;
                }
                if let Some(equation) = content.to_packed::<EquationElem>() {
                    if equation
                        .block
                        .as_option()
                        .as_ref()
                        .copied()
                        .unwrap_or(false)
                    {
                        return None;
                    }
                    let location = tag.location();
                    self.equations.retain(|active| active.location != location);
                    self.equations.push(ActiveEquation {
                        location,
                        container_id: format!("equation-{:032x}", location.hash()),
                    });
                    return None;
                }
                let Some(line) = content.to_packed::<RawLine>() else {
                    return None;
                };
                let Some(active) = self.raw_blocks.last_mut() else {
                    return None;
                };
                let Ok(number) = usize::try_from(line.number) else {
                    active.current_line = None;
                    return None;
                };
                let Ok(count) = usize::try_from(line.count) else {
                    active.current_line = None;
                    return None;
                };
                let Some(line_index) = number.checked_sub(1).filter(|index| *index < count) else {
                    active.current_line = None;
                    return None;
                };
                active.current_line = Some(ActiveRawLine {
                    location: tag.location(),
                    line_index,
                });
                None
            }
            Tag::End(location, ..) => {
                if let Some(active) = self.raw_blocks.last_mut() {
                    if active
                        .current_line
                        .as_ref()
                        .is_some_and(|line| line.location == *location)
                    {
                        active.current_line = None;
                    }
                }
                if let Some(index) = self
                    .raw_blocks
                    .iter()
                    .rposition(|active| active.location == *location)
                {
                    let container_id = self.raw_blocks[index].container_id.clone();
                    self.raw_blocks.truncate(index);
                    return Some(container_id);
                }
                if let Some(index) = self
                    .equations
                    .iter()
                    .rposition(|active| active.location == *location)
                {
                    let container_id = self.equations[index].container_id.clone();
                    self.equations.truncate(index);
                    return Some(container_id);
                }
                None
            }
        }
    }
}

pub(super) fn finalize_semantic_text_container(
    layers: &mut [ExtractedPaintLayer],
    container_id: &str,
    page_size: Size,
) {
    let mut left = f64::INFINITY;
    let mut right = f64::NEG_INFINITY;
    for layer in layers.iter() {
        let ExtractedPaintLayer::Editable(PresentationEditableElement::Text {
            x,
            width,
            text_box: Some(text_box),
            ..
        }) = layer
        else {
            continue;
        };
        if text_box.paragraph_id == container_id {
            left = left.min(*x);
            right = right.max(*x + *width);
        }
    }
    let width = right - left;
    if !valid_horizontal_bounds(left, width, page_size) {
        return;
    }
    for layer in layers {
        let ExtractedPaintLayer::Editable(PresentationEditableElement::Text {
            text_box: Some(text_box),
            ..
        }) = layer
        else {
            continue;
        };
        if text_box.paragraph_id == container_id {
            text_box.x = left.max(0.0);
            text_box.width = width;
        }
    }
}

fn raw_text_alignment(alignment: HAlignment) -> PresentationTextAlignment {
    match alignment {
        HAlignment::Start | HAlignment::Left => PresentationTextAlignment::Left,
        HAlignment::Center => PresentationTextAlignment::Center,
        HAlignment::Right | HAlignment::End => PresentationTextAlignment::Right,
    }
}

fn contains_non_reflow_layout(content: &Content) -> bool {
    content
        .traverse(&mut |element| {
            if element.is::<LinebreakElem>()
                || element.is::<HElem>()
                || element.is::<VElem>()
                || element.is::<BoxElem>()
                || element.is::<BlockElem>()
                || element.is::<AlignElem>()
                || element.is::<PadElem>()
                || element.is::<PlaceElem>()
                || element.is::<RepeatElem>()
                || element.is::<MoveElem>()
                || element.is::<ScaleElem>()
                || element.is::<RotateElem>()
                || element.is::<SkewElem>()
                || element.is::<HideElem>()
            {
                ControlFlow::Break(())
            } else {
                ControlFlow::Continue(())
            }
        })
        .is_break()
}

pub(super) fn editable_paragraph_line(
    group: &GroupItem,
    position: Point,
    transform: Transform,
    clipped: bool,
    page_size: Size,
    editable_math: &impl Fn(&TextItem) -> bool,
    identity: ParagraphLineIdentity,
) -> Option<Vec<PresentationEditableElement>> {
    if clipped
        || group.clip.is_some()
        || group.parent.is_some()
        || group.frame.kind().is_hard()
        || !group.frame.has_baseline()
        || identity.indented
    {
        return None;
    }
    let line_transform = transform
        .pre_concat(Transform::translate(position.x, position.y))
        .pre_concat(group.transform);
    if !uniform_positive_transform(line_transform) {
        return None;
    }

    let mut elements = vec![];
    collect_editable_line_text(
        &group.frame,
        line_transform,
        page_size,
        editable_math,
        identity.location,
        &mut elements,
    )?;
    if elements.is_empty() || !runs_have_contiguous_horizontal_flow(&elements) {
        return None;
    }
    if elements.iter().any(text_is_rtl_element) {
        return None;
    }

    let origin = Point::zero().transform_inf(line_transform);
    let text_box_x = origin.x.to_pt();
    let text_box_width = group.frame.width().to_pt() * line_transform.sx.get();
    if !valid_horizontal_bounds(text_box_x, text_box_width, page_size) {
        return None;
    }
    let left = elements
        .iter()
        .filter_map(text_bounds)
        .map(|(x, _)| x)
        .fold(f64::INFINITY, f64::min);
    let right = elements
        .iter()
        .filter_map(text_bounds)
        .map(|(x, width)| x + width)
        .fold(f64::NEG_INFINITY, f64::max);
    let max_font_size = elements
        .iter()
        .filter_map(text_font_size)
        .fold(0.0_f64, f64::max);
    // Typst's optical margin alignment lets punctuation hang outside the line's
    // logical measure. Bound the comparison by half an em so that we still decode
    // the compiler's line placement without inspecting the rendered characters.
    let tolerance = ALIGNMENT_TOLERANCE_POINTS
        .max(text_box_width.abs() * 0.000_001)
        .max(max_font_size * 0.5);
    let left_gap = left - text_box_x;
    let right_gap = text_box_x + text_box_width - right;
    if left_gap < -tolerance || right_gap < -tolerance {
        return None;
    }
    let alignment = classify_alignment(identity.justify, left_gap, right_gap, tolerance)?;
    let text_box = PresentationTextBox {
        id: format!("{}-line-{}", identity.paragraph_id, identity.line_index),
        paragraph_id: identity.paragraph_id,
        line_index: identity.line_index,
        x: text_box_x.max(0.0),
        width: text_box_width,
        alignment,
        reflow: false,
        line_spacing: None,
    };
    for element in &mut elements {
        let PresentationEditableElement::Text {
            text_box: current, ..
        } = element
        else {
            unreachable!("a compiler-owned line only contains text runs")
        };
        *current = Some(text_box.clone());
    }
    Some(elements)
}

pub(super) fn has_rtl_or_bidi_controls(text: &str) -> bool {
    text.chars().any(|character| {
        matches!(
            bidi_class(character),
            BidiClass::R
                | BidiClass::AL
                | BidiClass::AN
                | BidiClass::LRE
                | BidiClass::RLE
                | BidiClass::LRO
                | BidiClass::RLO
                | BidiClass::LRI
                | BidiClass::RLI
                | BidiClass::FSI
                | BidiClass::PDI
                | BidiClass::PDF
        )
    })
}

fn text_is_rtl(text: &TextItem) -> bool {
    first_strong_is_rtl(&text.text).unwrap_or(text.lang.dir() == Dir::RTL)
}

fn first_strong_is_rtl(text: &str) -> Option<bool> {
    text.chars()
        .find_map(|character| match bidi_class(character) {
            BidiClass::R | BidiClass::AL | BidiClass::RLE | BidiClass::RLO | BidiClass::RLI => {
                Some(true)
            }
            BidiClass::L | BidiClass::LRE | BidiClass::LRO | BidiClass::LRI => Some(false),
            _ => None,
        })
}

fn text_is_rtl_element(element: &PresentationEditableElement) -> bool {
    matches!(element, PresentationEditableElement::Text { rtl: true, .. })
}

fn collect_editable_line_text(
    frame: &Frame,
    transform: Transform,
    page_size: Size,
    editable_math: &impl Fn(&TextItem) -> bool,
    paragraph_location: Location,
    elements: &mut Vec<PresentationEditableElement>,
) -> Option<()> {
    for (position, item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                if group.clip.is_some() {
                    return None;
                }
                let child_transform = transform
                    .pre_concat(Transform::translate(position.x, position.y))
                    .pre_concat(group.transform);
                collect_editable_line_text(
                    &group.frame,
                    child_transform,
                    page_size,
                    editable_math,
                    paragraph_location,
                    elements,
                )?;
            }
            FrameItem::Text(text) => elements.push(
                editable_text_element(
                    text,
                    *position,
                    transform,
                    false,
                    page_size,
                    editable_math(text),
                )
                .ok()?,
            ),
            FrameItem::Tag(Tag::Start(content, _)) if content.is::<ParElem>() => return None,
            FrameItem::Tag(Tag::End(location, ..)) if *location == paragraph_location => {
                return None;
            }
            FrameItem::Tag(_) => {}
            FrameItem::Link(..) => {}
            FrameItem::Shape(..) | FrameItem::Image(..) => return None,
        }
    }
    Some(())
}

fn classify_alignment(
    justify: bool,
    left_gap: f64,
    right_gap: f64,
    tolerance: f64,
) -> Option<PresentationTextAlignment> {
    let touches_left = left_gap.abs() <= tolerance;
    let touches_right = right_gap.abs() <= tolerance;
    match (touches_left, touches_right) {
        (true, true) if justify => Some(PresentationTextAlignment::Justify),
        (true, false) => Some(PresentationTextAlignment::Left),
        (false, true) => Some(PresentationTextAlignment::Right),
        (false, false) if (left_gap - right_gap).abs() <= tolerance => {
            Some(PresentationTextAlignment::Center)
        }
        _ => None,
    }
}

fn runs_have_contiguous_horizontal_flow(elements: &[PresentationEditableElement]) -> bool {
    elements.windows(2).all(|pair| {
        let Some((left, left_width)) = text_bounds(&pair[0]) else {
            return false;
        };
        let Some((right, _)) = text_bounds(&pair[1]) else {
            return false;
        };
        let max_font_size = pair
            .iter()
            .filter_map(text_font_size)
            .fold(0.0_f64, f64::max);
        let tolerance = ALIGNMENT_TOLERANCE_POINTS.max(max_font_size * 0.05);
        (right - (left + left_width)).abs() <= tolerance
    })
}

fn text_bounds(element: &PresentationEditableElement) -> Option<(f64, f64)> {
    match element {
        PresentationEditableElement::Text { x, width, .. } => Some((*x, *width)),
        _ => None,
    }
}

fn text_font_size(element: &PresentationEditableElement) -> Option<f64> {
    match element {
        PresentationEditableElement::Text { font_size, .. } => Some(*font_size),
        _ => None,
    }
}

fn valid_horizontal_bounds(x: f64, width: f64, page_size: Size) -> bool {
    x.is_finite()
        && width.is_finite()
        && width > 0.0
        && x >= -ALIGNMENT_TOLERANCE_POINTS
        && x + width <= page_size.x.to_pt() + ALIGNMENT_TOLERANCE_POINTS
}

pub(super) fn editable_text_element(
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
        paint_order: 0,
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
        rtl: text_is_rtl(text),
        text_box: None,
    })
}

#[cfg(test)]
mod tests {
    use super::{
        PresentationTextAlignment, classify_alignment, first_strong_is_rtl,
        has_rtl_or_bidi_controls,
    };

    #[test]
    fn alignment_requires_an_unambiguous_compiler_line_placement() {
        assert!(matches!(
            classify_alignment(true, 0.0, 0.0, 0.1),
            Some(PresentationTextAlignment::Justify)
        ));
        assert!(matches!(
            classify_alignment(false, 0.0, 12.0, 0.1),
            Some(PresentationTextAlignment::Left)
        ));
        assert!(matches!(
            classify_alignment(false, 12.0, 0.0, 0.1),
            Some(PresentationTextAlignment::Right)
        ));
        assert!(matches!(
            classify_alignment(false, 12.0, 12.05, 0.1),
            Some(PresentationTextAlignment::Center)
        ));
        assert!(classify_alignment(false, 0.0, 0.0, 0.1).is_none());
        assert!(classify_alignment(true, 8.0, 12.0, 0.1).is_none());
    }

    #[test]
    fn rtl_text_and_bidi_controls_disable_native_paragraph_reflow() {
        assert!(has_rtl_or_bidi_controls("مرحبا بالعالم"));
        assert!(has_rtl_or_bidi_controls("שלום עולם"));
        assert!(has_rtl_or_bidi_controls("abc\u{202e}def"));
        assert!(!has_rtl_or_bidi_controls("Résumé Ελληνικά русский 123"));
    }

    #[test]
    fn rtl_direction_uses_the_first_strong_character_not_arabic_digits() {
        assert_eq!(first_strong_is_rtl("۱۲۳ مرحبا"), Some(true));
        assert_eq!(first_strong_is_rtl("۱۲۳ Evidence"), Some(false));
        assert_eq!(first_strong_is_rtl("۱۲۳"), None);
    }
}
