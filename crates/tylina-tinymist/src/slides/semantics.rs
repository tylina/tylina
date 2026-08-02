use std::collections::BTreeMap;

use serde_json::Value as JsonValue;
use typst::{
    foundations::{Content, Label, Selector},
    introspection::MetadataElem,
    utils::PicoStr,
};

use super::SlideDeckKind;

#[derive(Debug, Clone)]
pub(super) struct PhysicalSlideMarker {
    pub(super) page_index: usize,
    logical_label: Option<usize>,
    overlay_index: Option<usize>,
    note: Option<String>,
}

#[derive(Debug, Clone)]
pub(super) struct LogicalPageGroup {
    pub(super) first_page_index: usize,
    pub(super) last_page_index: usize,
    pub(super) note_by_page: BTreeMap<usize, String>,
}

#[derive(Debug, Clone)]
pub(super) struct LabeledMetadata {
    pub(super) page_index: Option<usize>,
    pub(super) value: JsonValue,
}

pub(super) fn labeled_metadata(
    introspector: &dyn typst::introspection::Introspector,
    label: &str,
) -> Vec<LabeledMetadata> {
    let Some(label) = Label::new(PicoStr::intern(label)) else {
        return Vec::new();
    };
    introspector
        .query(&Selector::Label(label))
        .iter()
        .filter_map(Content::to_packed::<MetadataElem>)
        .filter_map(|metadata| {
            let value = serde_json::to_value(&metadata.value).ok()?;
            let page_index = metadata
                .location()
                .and_then(|location| introspector.page(location))
                .map(|page| page.get() - 1);
            Some(LabeledMetadata { page_index, value })
        })
        .collect()
}

pub(super) fn pdfpc_slide_markers(
    introspector: &dyn typst::introspection::Introspector,
) -> Vec<PhysicalSlideMarker> {
    let entries = labeled_metadata(introspector, "pdfpc");
    let mut markers = Vec::<PhysicalSlideMarker>::new();
    for entry in entries {
        match metadata_string_field(&entry.value, "t").as_deref() {
            Some("NewSlide") => {
                if let Some(page_index) = entry.page_index {
                    markers.push(PhysicalSlideMarker {
                        page_index,
                        logical_label: None,
                        overlay_index: None,
                        note: None,
                    });
                }
            }
            Some("Idx") => {
                if let (Some(marker), Some(page_index)) =
                    (markers.last_mut(), metadata_usize_field(&entry.value, "v"))
                {
                    marker.page_index = page_index;
                }
            }
            Some("LogicalSlide") => {
                if let (Some(marker), Some(logical_label)) =
                    (markers.last_mut(), metadata_usize_field(&entry.value, "v"))
                {
                    marker.logical_label = Some(logical_label);
                }
            }
            Some("Overlay") => {
                if let (Some(marker), Some(overlay_index)) =
                    (markers.last_mut(), metadata_usize_field(&entry.value, "v"))
                {
                    marker.overlay_index = Some(overlay_index);
                }
            }
            Some("Note") => {
                if let (Some(marker), Some(note)) =
                    (markers.last_mut(), metadata_string_field(&entry.value, "v"))
                {
                    marker.note = Some(match marker.note.take() {
                        Some(existing) => format!("{existing}\n\n{note}"),
                        None => note,
                    });
                }
            }
            _ => {}
        }
    }
    markers
}

pub(super) fn metadata_string_field(value: &JsonValue, field: &str) -> Option<String> {
    value.get(field)?.as_str().map(str::to_owned)
}

fn metadata_usize_field(value: &JsonValue, field: &str) -> Option<usize> {
    usize::try_from(value.get(field)?.as_u64()?).ok()
}

pub(super) fn create_logical_page_groups(
    page_count: usize,
    last_source_page_index: Option<usize>,
    kind: SlideDeckKind,
    pdfpc_markers: &[PhysicalSlideMarker],
    touying_markers: &[LabeledMetadata],
) -> Vec<LogicalPageGroup> {
    if page_count == 0 {
        return Vec::new();
    }
    let deck_page_count = semantic_deck_page_count(
        page_count,
        last_source_page_index,
        kind,
        pdfpc_markers,
        touying_markers,
    );
    match kind {
        SlideDeckKind::Touying => {
            return groups_from_touying_markers(deck_page_count, touying_markers, pdfpc_markers);
        }
        SlideDeckKind::Polylux if !pdfpc_markers.is_empty() => {
            return groups_from_pdfpc_markers(deck_page_count, pdfpc_markers);
        }
        SlideDeckKind::Polylux | SlideDeckKind::Generic => {}
    }
    physical_page_groups(page_count)
}

fn semantic_deck_page_count(
    page_count: usize,
    last_source_page_index: Option<usize>,
    kind: SlideDeckKind,
    pdfpc_markers: &[PhysicalSlideMarker],
    touying_markers: &[LabeledMetadata],
) -> usize {
    if kind == SlideDeckKind::Generic {
        return page_count;
    }
    last_source_page_index
        .into_iter()
        .chain(pdfpc_markers.iter().map(|marker| marker.page_index))
        .chain(touying_markers.iter().filter_map(|entry| entry.page_index))
        .filter(|page_index| *page_index < page_count)
        .max()
        .map_or(page_count, |last_page_index| last_page_index + 1)
}

fn groups_from_touying_markers(
    page_count: usize,
    touying_markers: &[LabeledMetadata],
    pdfpc_markers: &[PhysicalSlideMarker],
) -> Vec<LogicalPageGroup> {
    let mut starts = touying_markers
        .iter()
        .filter(|entry| {
            metadata_string_field(&entry.value, "kind").as_deref() == Some("touying-new-slide")
        })
        .filter_map(|entry| entry.page_index)
        .filter(|page_index| *page_index < page_count)
        .collect::<Vec<_>>();
    starts.sort_unstable();
    starts.dedup();
    if starts.is_empty() {
        return physical_page_groups(page_count);
    }
    if starts[0] != 0 {
        starts.insert(0, 0);
    }
    let mut groups = starts
        .iter()
        .enumerate()
        .map(|(index, start)| LogicalPageGroup {
            first_page_index: *start,
            last_page_index: starts
                .get(index + 1)
                .map_or(page_count - 1, |next| next.saturating_sub(1)),
            note_by_page: BTreeMap::new(),
        })
        .collect::<Vec<_>>();
    attach_notes_to_groups(&mut groups, pdfpc_markers);
    groups
}

fn groups_from_pdfpc_markers(
    page_count: usize,
    markers: &[PhysicalSlideMarker],
) -> Vec<LogicalPageGroup> {
    let mut ordered_markers = markers
        .iter()
        .filter(|marker| marker.page_index < page_count)
        .collect::<Vec<_>>();
    ordered_markers.sort_by_key(|marker| marker.page_index);
    let mut starts = Vec::<(usize, Option<usize>)>::new();
    let mut previous_label = None;
    for marker in ordered_markers {
        let starts_new_group = starts.is_empty()
            || marker.logical_label.is_none()
            || marker.logical_label != previous_label;
        if starts_new_group
            && starts
                .last()
                .is_none_or(|(page_index, _)| *page_index != marker.page_index)
        {
            starts.push((marker.page_index, marker.logical_label));
        }
        previous_label = marker.logical_label;
    }
    if starts.is_empty() {
        return physical_page_groups(page_count);
    }
    if starts[0].0 != 0 {
        starts.insert(0, (0, None));
    }
    let mut groups = starts
        .iter()
        .enumerate()
        .map(|(index, (start, _))| LogicalPageGroup {
            first_page_index: *start,
            last_page_index: starts
                .get(index + 1)
                .map_or(page_count - 1, |(next, _)| next.saturating_sub(1)),
            note_by_page: BTreeMap::new(),
        })
        .collect::<Vec<_>>();
    attach_notes_to_groups(&mut groups, markers);
    groups
}

fn attach_notes_to_groups(groups: &mut [LogicalPageGroup], markers: &[PhysicalSlideMarker]) {
    for marker in markers {
        let Some(note) = marker.note.as_ref() else {
            continue;
        };
        if let Some(group) = groups.iter_mut().find(|group| {
            group.first_page_index <= marker.page_index
                && marker.page_index <= group.last_page_index
        }) {
            group.note_by_page.insert(marker.page_index, note.clone());
        }
    }
}

pub(super) fn overlay_indices_for_page_group(
    group: &LogicalPageGroup,
    kind: SlideDeckKind,
    pdfpc_markers: &[PhysicalSlideMarker],
    touying_markers: &[LabeledMetadata],
) -> BTreeMap<usize, usize> {
    let mut overlay_starts = pdfpc_markers
        .iter()
        .filter(|marker| {
            group.first_page_index <= marker.page_index
                && marker.page_index <= group.last_page_index
        })
        .filter_map(|marker| marker.overlay_index.map(|index| (marker.page_index, index)))
        .collect::<Vec<_>>();
    if overlay_starts.is_empty() {
        overlay_starts = pdfpc_markers
            .iter()
            .filter(|marker| {
                group.first_page_index <= marker.page_index
                    && marker.page_index <= group.last_page_index
            })
            .enumerate()
            .map(|(overlay_index, marker)| (marker.page_index, overlay_index))
            .collect();
    }
    if overlay_starts.is_empty() && kind == SlideDeckKind::Touying {
        overlay_starts = touying_markers
            .iter()
            .filter(|entry| {
                metadata_string_field(&entry.value, "kind").as_deref()
                    == Some("touying-new-subslide")
            })
            .filter_map(|entry| entry.page_index)
            .filter(|page_index| {
                group.first_page_index <= *page_index && *page_index <= group.last_page_index
            })
            .enumerate()
            .map(|(overlay_index, page_index)| (page_index, overlay_index))
            .collect();
    }
    overlay_starts.sort_unstable_by_key(|(page_index, _)| *page_index);

    let mut result = BTreeMap::new();
    let mut current_overlay = 0;
    let mut starts = overlay_starts.into_iter().peekable();
    for page_index in group.first_page_index..=group.last_page_index {
        while starts
            .peek()
            .is_some_and(|(start_page_index, _)| *start_page_index <= page_index)
        {
            current_overlay = starts.next().expect("peeked overlay start").1;
        }
        result.insert(page_index, current_overlay);
    }
    result
}

fn physical_page_groups(page_count: usize) -> Vec<LogicalPageGroup> {
    (0..page_count)
        .map(|page_index| LogicalPageGroup {
            first_page_index: page_index,
            last_page_index: page_index,
            note_by_page: BTreeMap::new(),
        })
        .collect()
}
