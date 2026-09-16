use std::collections::BTreeMap;

use super::{
    text::{has_rtl_or_bidi_controls, CompletedParagraph},
    ExtractedPaintLayer, PresentationEditableElement, PresentationTextAlignment,
    PresentationTextBox,
};

const GEOMETRY_TOLERANCE_POINTS: f64 = 0.05;

pub(super) fn merge_native_paragraph(
    layers: &mut Vec<ExtractedPaintLayer>,
    paragraph: CompletedParagraph,
    element_count: &mut usize,
) {
    if paragraph.indented
        || paragraph.has_non_reflow_layout
        || paragraph.text.is_empty()
        || has_rtl_or_bidi_controls(&paragraph.text)
        || paragraph.layer_start >= layers.len()
    {
        return;
    }

    let Some(element) = native_paragraph_element(&layers[paragraph.layer_start..], &paragraph)
    else {
        return;
    };
    let removed = layers.len() - paragraph.layer_start;
    layers.truncate(paragraph.layer_start);
    layers.push(ExtractedPaintLayer::Editable(element));
    *element_count = element_count.saturating_sub(removed).saturating_add(1);
}

fn native_paragraph_element(
    layers: &[ExtractedPaintLayer],
    paragraph: &CompletedParagraph,
) -> Option<PresentationEditableElement> {
    let mut runs = layers.iter().map(|layer| match layer {
        ExtractedPaintLayer::Editable(element @ PresentationEditableElement::Text { .. }) => {
            Some(element)
        }
        _ => None,
    });
    let first = runs.next()??;
    let TextRun {
        y: first_y,
        height: first_height,
        font_family,
        font_size,
        baseline: first_baseline,
        color,
        bold,
        italic,
        text_box,
    } = text_run(first)?;

    let mut min_y = first_y;
    let mut bottom = first_y + first_height;
    let mut line_baselines = BTreeMap::new();
    let mut physical_baselines = vec![first_baseline];
    let mut first_box = None;
    let mut previous_line_index = None;
    let mut alignments = vec![];
    observe_text_box(
        text_box,
        paragraph,
        &mut first_box,
        &mut line_baselines,
        &mut previous_line_index,
        &mut alignments,
        first_baseline,
    )?;

    for run in runs {
        let TextRun {
            y,
            height,
            font_family: run_font_family,
            font_size: run_font_size,
            baseline,
            color: run_color,
            bold: run_bold,
            italic: run_italic,
            text_box,
        } = text_run(run?)?;
        if run_font_family != font_family
            || !approximately_equal(run_font_size, font_size)
            || run_color != color
            || run_bold != bold
            || run_italic != italic
        {
            return None;
        }
        push_physical_baseline(&mut physical_baselines, baseline)?;
        observe_text_box(
            text_box,
            paragraph,
            &mut first_box,
            &mut line_baselines,
            &mut previous_line_index,
            &mut alignments,
            baseline,
        )?;
        min_y = min_y.min(y);
        bottom = bottom.max(y + height);
    }

    let first_box = first_box?;
    let first_line_index = *line_baselines.keys().next()?;
    let alignment = paragraph_alignment(paragraph.justify, &alignments)?;
    let baseline = *physical_baselines.first()?;
    let line_spacing = consistent_line_spacing(physical_baselines.into_iter())?;
    let text_box = PresentationTextBox {
        id: format!("{}-paragraph", paragraph.paragraph_id),
        paragraph_id: paragraph.paragraph_id.clone(),
        line_index: first_line_index,
        x: first_box.x,
        width: first_box.width,
        alignment,
        reflow: true,
        line_spacing,
    };

    Some(PresentationEditableElement::Text {
        paint_order: 0,
        x: first_box.x,
        y: min_y,
        width: first_box.width,
        height: bottom - min_y,
        text: paragraph.text.clone(),
        font_family: font_family.to_owned(),
        font_size,
        baseline,
        color: color.to_owned(),
        bold,
        italic,
        rtl: false,
        text_box: Some(text_box),
    })
}

#[allow(clippy::too_many_arguments)]
fn observe_text_box<'a>(
    text_box: Option<&'a PresentationTextBox>,
    paragraph: &CompletedParagraph,
    first_box: &mut Option<&'a PresentationTextBox>,
    line_baselines: &mut BTreeMap<usize, f64>,
    previous_line_index: &mut Option<usize>,
    alignments: &mut Vec<PresentationTextAlignment>,
    baseline: f64,
) -> Option<()> {
    let Some(text_box) = text_box else {
        return Some(());
    };
    if text_box.paragraph_id != paragraph.paragraph_id || text_box.reflow {
        return None;
    }
    if let Some(reference) = first_box {
        if !approximately_equal(text_box.x, reference.x)
            || !approximately_equal(text_box.width, reference.width)
        {
            return None;
        }
    } else {
        *first_box = Some(text_box);
    }
    if previous_line_index.is_some_and(|previous| text_box.line_index < previous) {
        return None;
    }
    *previous_line_index = Some(text_box.line_index);
    if let Some(existing) = line_baselines.get(&text_box.line_index) {
        if !approximately_equal(*existing, baseline) {
            return None;
        }
    } else {
        line_baselines.insert(text_box.line_index, baseline);
        alignments.push(text_box.alignment);
    }
    Some(())
}

fn push_physical_baseline(baselines: &mut Vec<f64>, baseline: f64) -> Option<()> {
    let previous = *baselines.last()?;
    if approximately_equal(previous, baseline) {
        return Some(());
    }
    if baseline < previous {
        return None;
    }
    baselines.push(baseline);
    Some(())
}

struct TextRun<'a> {
    y: f64,
    height: f64,
    font_family: &'a str,
    font_size: f64,
    baseline: f64,
    color: &'a str,
    bold: bool,
    italic: bool,
    text_box: Option<&'a PresentationTextBox>,
}

fn text_run(element: &PresentationEditableElement) -> Option<TextRun<'_>> {
    let PresentationEditableElement::Text {
        y,
        height,
        font_family,
        font_size,
        baseline,
        color,
        bold,
        italic,
        text_box,
        ..
    } = element
    else {
        return None;
    };
    Some(TextRun {
        y: *y,
        height: *height,
        font_family,
        font_size: *font_size,
        baseline: *baseline,
        color,
        bold: *bold,
        italic: *italic,
        text_box: text_box.as_ref(),
    })
}

fn paragraph_alignment(
    justify: bool,
    alignments: &[PresentationTextAlignment],
) -> Option<PresentationTextAlignment> {
    if justify {
        return (!alignments.is_empty()
            && alignments.iter().all(|alignment| {
                matches!(
                    alignment,
                    PresentationTextAlignment::Left | PresentationTextAlignment::Justify
                )
            }))
        .then_some(PresentationTextAlignment::Justify);
    }
    let first = *alignments.first()?;
    alignments
        .iter()
        .all(|alignment| *alignment == first)
        .then_some(first)
}

fn consistent_line_spacing(baselines: impl Iterator<Item = f64>) -> Option<Option<f64>> {
    let baselines = baselines.collect::<Vec<_>>();
    if baselines.len() < 2 {
        return Some(None);
    }
    let deltas = baselines
        .windows(2)
        .map(|pair| pair[1] - pair[0])
        .collect::<Vec<_>>();
    if deltas
        .iter()
        .any(|delta| !delta.is_finite() || *delta <= 0.0)
    {
        return None;
    }
    let average = deltas.iter().sum::<f64>() / deltas.len() as f64;
    let tolerance = GEOMETRY_TOLERANCE_POINTS.max(average * 0.01);
    deltas
        .iter()
        .all(|delta| (*delta - average).abs() <= tolerance)
        .then_some(Some(average))
}

fn approximately_equal(left: f64, right: f64) -> bool {
    (left - right).abs() <= GEOMETRY_TOLERANCE_POINTS
}

#[cfg(test)]
mod tests {
    use super::{consistent_line_spacing, paragraph_alignment};
    use crate::presentation_export::PresentationTextAlignment;

    #[test]
    fn delegates_justified_paragraphs_and_their_final_line_to_powerpoint() {
        assert!(matches!(
            paragraph_alignment(
                true,
                &[
                    PresentationTextAlignment::Justify,
                    PresentationTextAlignment::Justify,
                    PresentationTextAlignment::Left,
                ],
            ),
            Some(PresentationTextAlignment::Justify)
        ));
        assert!(matches!(
            paragraph_alignment(true, &[PresentationTextAlignment::Left]),
            Some(PresentationTextAlignment::Justify)
        ));
        assert!(paragraph_alignment(
            true,
            &[
                PresentationTextAlignment::Justify,
                PresentationTextAlignment::Center,
            ],
        )
        .is_none());
    }

    #[test]
    fn only_exposes_compiler_line_spacing_when_it_is_consistent() {
        assert_eq!(
            consistent_line_spacing([10.0, 24.0, 38.0].into_iter()),
            Some(Some(14.0))
        );
        assert_eq!(
            consistent_line_spacing([10.0, 24.0, 39.0].into_iter()),
            None
        );
        assert_eq!(consistent_line_spacing([10.0].into_iter()), Some(None));
    }
}
