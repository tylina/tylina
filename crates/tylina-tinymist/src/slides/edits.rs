use std::ops::Range;

use crate::{SourceCommandEdit, SourceCommandPlan, SourceMappingError};

use super::{SlideDeckInspection, SlideDeckKind, SlideInsertionKind, SlideMovePosition};

pub(super) fn prepare_slide_insertion(
    source: &str,
    inspection: &SlideDeckInspection,
    insertion_kind: SlideInsertionKind,
    after_logical_slide_index: Option<usize>,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    if !inspection.insertions.contains(&insertion_kind) {
        return Ok(None);
    }
    let insertion_offset = match after_logical_slide_index {
        Some(index) => inspection
            .logical_slides
            .get(index)
            .and_then(|slide| slide.range.as_ref())
            .map(|range| range.end.offset),
        None => inspection
            .logical_slides
            .last()
            .and_then(|slide| slide.range.as_ref())
            .map(|range| range.end.offset)
            .or(Some(source.len())),
    };
    let Some(insertion_offset) = insertion_offset.filter(|offset| *offset <= source.len()) else {
        return Ok(None);
    };
    let (template, selection_in_template) = slide_insertion_template(insertion_kind);
    let prefix = source_insertion_prefix(source, insertion_offset);
    let replacement = format!("{prefix}{template}");
    let selection_start_offset = insertion_offset + prefix.len() + selection_in_template.start;
    let selection_end_offset = insertion_offset + prefix.len() + selection_in_template.end;
    Ok(Some(SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: insertion_offset,
            end_offset: insertion_offset,
            replacement,
        }],
        selection_start_offset,
        selection_end_offset,
    }))
}

pub(super) fn prepare_slide_duplicate(
    source: &str,
    inspection: &SlideDeckInspection,
    logical_slide_index: usize,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let Some(range) = inspection
        .logical_slides
        .get(logical_slide_index)
        .and_then(|slide| slide.range.as_ref())
    else {
        return Ok(None);
    };
    let Some(original) = source.get(range.start.offset..range.end.offset) else {
        return Err(SourceMappingError::new("slide source range is invalid"));
    };
    let prefix = source_insertion_prefix(source, range.end.offset);
    let replacement = format!("{prefix}{original}");
    let selection_start_offset = range.end.offset + prefix.len();
    Ok(Some(SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: range.end.offset,
            end_offset: range.end.offset,
            replacement,
        }],
        selection_start_offset,
        selection_end_offset: selection_start_offset + original.len(),
    }))
}

pub(super) fn prepare_slide_delete(
    inspection: &SlideDeckInspection,
    logical_slide_index: usize,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let Some(range) = inspection
        .logical_slides
        .get(logical_slide_index)
        .and_then(|slide| slide.range.as_ref())
    else {
        return Ok(None);
    };
    Ok(Some(SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: range.start.offset,
            end_offset: range.end.offset,
            replacement: String::new(),
        }],
        selection_start_offset: range.start.offset,
        selection_end_offset: range.start.offset,
    }))
}

pub(super) fn prepare_slide_move(
    source: &str,
    inspection: &SlideDeckInspection,
    logical_slide_index: usize,
    target_logical_slide_index: usize,
    position: SlideMovePosition,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    if logical_slide_index == target_logical_slide_index {
        return Ok(None);
    }
    if logical_slide_index >= inspection.logical_slides.len()
        || target_logical_slide_index >= inspection.logical_slides.len()
    {
        return Ok(None);
    }

    let mut order = (0..inspection.logical_slides.len()).collect::<Vec<_>>();
    let moved_index = order.remove(logical_slide_index);
    let Some(target_in_remainder) = order
        .iter()
        .position(|index| *index == target_logical_slide_index)
    else {
        return Ok(None);
    };
    let insertion_index = match position {
        SlideMovePosition::Before => target_in_remainder,
        SlideMovePosition::After => target_in_remainder + 1,
    };
    order.insert(insertion_index, moved_index);
    if order.iter().copied().eq(0..inspection.logical_slides.len()) {
        return Ok(None);
    }

    let changed_start = order
        .iter()
        .enumerate()
        .position(|(expected, actual)| expected != *actual)
        .unwrap_or(0);
    let changed_end = order
        .iter()
        .enumerate()
        .rposition(|(expected, actual)| expected != *actual)
        .unwrap_or(changed_start);
    let affected = inspection.logical_slides[changed_start..=changed_end]
        .iter()
        .map(|slide| slide.range.as_ref())
        .collect::<Option<Vec<_>>>();
    let Some(affected) = affected else {
        return Ok(None);
    };
    if affected.windows(2).any(|pair| {
        pair[0].file_path != pair[1].file_path || pair[0].end.offset > pair[1].start.offset
    }) {
        return Ok(None);
    }
    let edit_start = affected[0].start.offset;
    let edit_end = affected
        .last()
        .expect("non-empty affected slides")
        .end
        .offset;
    let gaps = affected
        .windows(2)
        .map(|pair| source.get(pair[0].end.offset..pair[1].start.offset))
        .collect::<Option<Vec<_>>>()
        .ok_or_else(|| SourceMappingError::new("logical slide source ranges overlap"))?;
    let mut replacement = String::new();
    let mut moved_selection = None;
    for (slot, original_index) in order[changed_start..=changed_end]
        .iter()
        .copied()
        .enumerate()
    {
        let Some(range) = inspection.logical_slides[original_index].range.as_ref() else {
            return Ok(None);
        };
        let slide_source = source
            .get(range.start.offset..range.end.offset)
            .ok_or_else(|| SourceMappingError::new("logical slide source range is invalid"))?;
        let start = edit_start + replacement.len();
        replacement.push_str(slide_source);
        if original_index == logical_slide_index {
            moved_selection = Some(start..start + slide_source.len());
        }
        if let Some(gap) = gaps.get(slot) {
            replacement.push_str(gap);
        }
    }
    let moved_selection = moved_selection
        .ok_or_else(|| SourceMappingError::new("moved logical slide was not retained"))?;
    Ok(Some(SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: edit_start,
            end_offset: edit_end,
            replacement,
        }],
        selection_start_offset: moved_selection.start,
        selection_end_offset: moved_selection.end,
    }))
}

pub(super) fn prepare_speaker_note_edit(
    source: &str,
    inspection: &SlideDeckInspection,
    page_index: usize,
    note_source: &str,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let Some(page) = inspection
        .pages
        .iter()
        .find(|page| page.page_index == page_index)
    else {
        return Ok(None);
    };
    if let Some(range) = page.speaker_note_range.as_ref() {
        if range.end.offset > source.len() {
            return Err(SourceMappingError::new(
                "speaker note source range is invalid",
            ));
        }
        return Ok(Some(SourceCommandPlan {
            edits: vec![SourceCommandEdit {
                start_offset: range.start.offset,
                end_offset: range.end.offset,
                replacement: note_source.to_owned(),
            }],
            selection_start_offset: range.start.offset,
            selection_end_offset: range.start.offset + note_source.len(),
        }));
    }
    if inspection.kind != SlideDeckKind::Touying || page.speaker_note.is_some() {
        return Ok(None);
    }
    let Some(slide_range) = inspection
        .logical_slides
        .get(page.logical_slide_index)
        .and_then(|slide| slide.range.as_ref())
    else {
        return Ok(None);
    };
    let insertion_offset = slide_range.end.offset;
    if insertion_offset > source.len() {
        return Err(SourceMappingError::new("slide source range is invalid"));
    }
    let prefix = source_insertion_prefix(source, insertion_offset);
    let opening = "#speaker-note(subslide: none)[";
    let replacement = format!("{prefix}{opening}{note_source}]");
    let selection_start_offset = insertion_offset + prefix.len() + opening.len();
    Ok(Some(SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: insertion_offset,
            end_offset: insertion_offset,
            replacement,
        }],
        selection_start_offset,
        selection_end_offset: selection_start_offset + note_source.len(),
    }))
}

fn source_insertion_prefix(source: &str, offset: usize) -> &'static str {
    if offset == 0 || source[..offset].ends_with("\n\n") {
        ""
    } else if source[..offset].ends_with('\n') {
        "\n"
    } else {
        "\n\n"
    }
}

fn slide_insertion_template(kind: SlideInsertionKind) -> (&'static str, Range<usize>) {
    match kind {
        SlideInsertionKind::Section => ("= Section", 2..9),
        SlideInsertionKind::Heading => ("== Slide title\n\nWrite here", 3..14),
        SlideInsertionKind::Slide => ("#slide[\n  Write here\n]", 10..20),
    }
}
