use std::collections::BTreeMap;

use typst::{
    World,
    layout::Size,
    syntax::{FileId, SyntaxKind},
    text::TextItem,
};

use super::{ExtractedPaintLayer, PresentationEditableElement, text::valid_horizontal_bounds};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) struct SourceTextKey {
    file_id: FileId,
    start: usize,
    end: usize,
}

pub(super) fn source_text_key(world: &dyn World, text: &TextItem) -> Option<SourceTextKey> {
    let mut key = None;
    for glyph in &text.glyphs {
        let span = glyph.span.0;
        let file_id = span.id()?;
        let source = world.source(file_id).ok()?;
        let mut node = source.find(span)?;
        while node.kind() != SyntaxKind::Markup {
            node = node.parent()?.clone();
        }
        if node.parent()?.kind() != SyntaxKind::ContentBlock {
            return None;
        }
        let range = node.range();
        let current = SourceTextKey {
            file_id,
            start: range.start,
            end: range.end,
        };
        if key.is_some_and(|key| key != current) {
            return None;
        }
        key = Some(current);
    }
    key
}

pub(super) fn finalize_semantic_text_container(
    layers: &mut [ExtractedPaintLayer],
    container_id: &str,
    page_size: Size,
) {
    let mut segments = vec![];
    let mut container_left = f64::INFINITY;
    let mut container_right = f64::NEG_INFINITY;
    for (layer_index, layer) in layers.iter().enumerate() {
        let ExtractedPaintLayer::Editable(PresentationEditableElement::Text {
            x,
            width,
            text_box: Some(text_box),
            ..
        }) = layer
        else {
            continue;
        };
        if text_box.paragraph_id != container_id {
            continue;
        }
        container_left = container_left.min(*x);
        container_right = container_right.max(*x + *width);
        let can_extend = segments
            .last()
            .is_some_and(|segment: &SemanticTextSegment| {
                segment.end + 1 == layer_index && segment.original_id == text_box.id
            });
        if can_extend {
            let segment = segments.last_mut().unwrap();
            segment.end = layer_index;
            segment.left = segment.left.min(*x);
            segment.right = segment.right.max(*x + *width);
        } else {
            segments.push(SemanticTextSegment {
                original_id: text_box.id.clone(),
                start: layer_index,
                end: layer_index,
                left: *x,
                right: *x + *width,
            });
        }
    }
    let container_width = container_right - container_left;
    if !valid_horizontal_bounds(container_left, container_width, page_size) {
        return;
    }

    let mut segment_counts = BTreeMap::new();
    for segment in &segments {
        *segment_counts
            .entry(segment.original_id.clone())
            .or_insert(0_usize) += 1;
    }
    let mut segment_numbers = BTreeMap::new();
    for segment in segments {
        let split = segment_counts[&segment.original_id] > 1;
        let (left, width) = if split {
            (segment.left, segment.right - segment.left)
        } else {
            (container_left, container_width)
        };
        if !valid_horizontal_bounds(left, width, page_size) {
            continue;
        }
        let segment_id = split.then(|| {
            let number = segment_numbers
                .entry(segment.original_id.clone())
                .and_modify(|number| *number += 1)
                .or_insert(1_usize);
            format!("{}-segment-{number}", segment.original_id)
        });
        for layer in &mut layers[segment.start..=segment.end] {
            let ExtractedPaintLayer::Editable(PresentationEditableElement::Text {
                text_box: Some(text_box),
                ..
            }) = layer
            else {
                continue;
            };
            text_box.x = left.max(0.0);
            text_box.width = width;
            if let Some(segment_id) = &segment_id {
                text_box.id.clone_from(segment_id);
            }
        }
    }
}

struct SemanticTextSegment {
    original_id: String,
    start: usize,
    end: usize,
    left: f64,
    right: f64,
}
