use std::{collections::BTreeMap, ops::Range, path::Path};

use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use typst::{
    foundations::{Content, Label, NativeElement, Selector},
    introspection::MetadataElem,
    model::{HeadingElem, Outlinable},
    syntax::{LinkedNode, Source, SyntaxKind},
    utils::PicoStr,
};

use crate::{
    CompiledMappingSnapshot, DocumentNodeKind, SourceCommandPlan, SourceMappingError, SourceRange,
    rendered::RenderedSourceCoverage, source::position_for_offset,
};

mod constructors;
mod edits;

use edits::{
    prepare_slide_custom_insertion, prepare_slide_delete, prepare_slide_duplicate,
    prepare_slide_insertion, prepare_slide_move, prepare_speaker_note_edit,
};

pub use constructors::{
    SlideConstructorCandidate, SlideConstructorInsertion, SlideConstructorTextFormat,
    discover_slide_constructors,
};

#[derive(Debug, Clone, Copy, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SlideDeckKind {
    Touying,
    Polylux,
    Generic,
}

#[derive(Debug, Clone, Copy, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SlideInsertionKind {
    Section,
    Heading,
    Slide,
}

#[derive(Debug, Clone, Copy, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SlideOutlineKind {
    Section,
    Slide,
}

#[derive(Debug, Clone, Copy, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SlideMovePosition {
    Before,
    After,
}

#[derive(Debug, Clone, Eq, PartialEq, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SlideEditAction {
    Insert {
        #[serde(rename = "insertionKind")]
        insertion_kind: SlideInsertionKind,
        #[serde(rename = "afterLogicalSlideIndex")]
        after_logical_slide_index: Option<usize>,
    },
    InsertConstructor {
        constructor: SlideConstructorInsertion,
        #[serde(rename = "afterLogicalSlideIndex")]
        after_logical_slide_index: Option<usize>,
    },
    Duplicate {
        #[serde(rename = "logicalSlideIndex")]
        logical_slide_index: usize,
    },
    Delete {
        #[serde(rename = "logicalSlideIndex")]
        logical_slide_index: usize,
    },
    Move {
        #[serde(rename = "logicalSlideIndex")]
        logical_slide_index: usize,
        #[serde(rename = "targetLogicalSlideIndex")]
        target_logical_slide_index: usize,
        position: SlideMovePosition,
    },
    SetSpeakerNote {
        #[serde(rename = "pageIndex")]
        page_index: usize,
        source: String,
    },
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlidePageInspection {
    pub page_index: usize,
    pub logical_slide_index: usize,
    pub overlay_index: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speaker_note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speaker_note_source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speaker_note_range: Option<SourceRange>,
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideLogicalInspection {
    pub logical_slide_index: usize,
    pub first_page_index: usize,
    pub last_page_index: usize,
    pub outline_kind: SlideOutlineKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub range: Option<SourceRange>,
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideDeckInspection {
    pub kind: SlideDeckKind,
    pub pages: Vec<SlidePageInspection>,
    pub logical_slides: Vec<SlideLogicalInspection>,
    pub insertions: Vec<SlideInsertionKind>,
    pub supports_speaker_notes: bool,
}

#[derive(Debug, Clone)]
struct PhysicalSlideMarker {
    page_index: usize,
    logical_label: Option<usize>,
    note: Option<String>,
}

#[derive(Debug, Clone)]
struct LogicalPageGroup {
    first_page_index: usize,
    last_page_index: usize,
    note_by_page: BTreeMap<usize, String>,
}

impl CompiledMappingSnapshot {
    pub fn inspect_slide_deck(
        &self,
        file_path: impl AsRef<Path>,
    ) -> Result<SlideDeckInspection, SourceMappingError> {
        let file_path = file_path.as_ref();
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path)
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let resolved_path = self.path_for_id(source.id())?;
        let document = self.success_document()?;
        let page_count = match &document {
            tinymist_std::typst::TypstDocument::Paged(document) => document.pages().len(),
            tinymist_std::typst::TypstDocument::Html(_) => {
                return Err(SourceMappingError::new(
                    "slide inspection requires a paged Typst document",
                ));
            }
        };
        let introspector = document.introspector();
        let touying_markers = labeled_metadata(introspector, "touying-metadata");
        let has_touying_slide_marker = touying_markers.iter().any(|entry| {
            metadata_string_field(&entry.value, "kind").as_deref() == Some("touying-new-slide")
        });
        let pdfpc_markers = pdfpc_slide_markers(introspector);
        let kind = if has_touying_slide_marker {
            SlideDeckKind::Touying
        } else if !pdfpc_markers.is_empty() {
            SlideDeckKind::Polylux
        } else {
            SlideDeckKind::Generic
        };
        let logical_groups =
            create_logical_page_groups(page_count, kind, &pdfpc_markers, &touying_markers);
        let headings = headings_by_page(introspector);
        let coverage = RenderedSourceCoverage::new(&document, &source);
        let root_nodes = self.document_nodes_for_file(file_path, 0)?;
        let mut source_ranges = logical_groups
            .iter()
            .map(|group| {
                source_range_for_page_group(&source, &resolved_path, &coverage, &root_nodes, group)
            })
            .collect::<Result<Vec<_>, _>>()?;
        let speaker_note_sources = editable_speaker_note_sources(
            &source,
            &resolved_path,
            &root_nodes,
            &logical_groups,
            &source_ranges,
        )?;
        if kind == SlideDeckKind::Touying {
            attach_native_touying_heading_owners(
                &source,
                &resolved_path,
                introspector,
                &root_nodes,
                &logical_groups,
                &mut source_ranges,
            )?;
        }
        attach_slide_local_nonrendering_nodes(&source, &root_nodes, &mut source_ranges)?;

        let mut logical_slides = Vec::with_capacity(logical_groups.len());
        let mut pages = Vec::with_capacity(page_count);
        for (logical_slide_index, group) in logical_groups.iter().enumerate() {
            let heading = heading_for_page_group(&headings, group);
            let title = heading.map(|heading| heading.title.clone());
            let outline_kind = if kind == SlideDeckKind::Touying
                && heading.is_some_and(|heading| heading.level == 1)
            {
                SlideOutlineKind::Section
            } else {
                SlideOutlineKind::Slide
            };
            logical_slides.push(SlideLogicalInspection {
                logical_slide_index,
                first_page_index: group.first_page_index,
                last_page_index: group.last_page_index,
                outline_kind,
                title: title.clone(),
                range: source_ranges[logical_slide_index].clone(),
            });
            for page_index in group.first_page_index..=group.last_page_index {
                pages.push(SlidePageInspection {
                    page_index,
                    logical_slide_index,
                    overlay_index: page_index - group.first_page_index,
                    title: title.clone(),
                    speaker_note: group.note_by_page.get(&page_index).cloned(),
                    speaker_note_source: speaker_note_sources
                        .get(&page_index)
                        .map(|note| note.source.clone()),
                    speaker_note_range: speaker_note_sources
                        .get(&page_index)
                        .map(|note| note.range.clone()),
                });
            }
        }

        let insertions = match kind {
            SlideDeckKind::Touying => vec![
                SlideInsertionKind::Section,
                SlideInsertionKind::Heading,
                SlideInsertionKind::Slide,
            ],
            SlideDeckKind::Polylux => vec![SlideInsertionKind::Slide],
            SlideDeckKind::Generic => Vec::new(),
        };
        Ok(SlideDeckInspection {
            kind,
            pages,
            logical_slides,
            insertions,
            supports_speaker_notes: kind == SlideDeckKind::Touying,
        })
    }

    pub fn prepare_slide_edit(
        &self,
        file_path: impl AsRef<Path>,
        action: &SlideEditAction,
    ) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
        let file_path = file_path.as_ref();
        let source = self
            .artifact
            .world()
            .source_by_path(file_path)
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let inspection = self.inspect_slide_deck(file_path)?;
        match action {
            SlideEditAction::Insert {
                insertion_kind,
                after_logical_slide_index,
            } => prepare_slide_insertion(
                source.text(),
                &inspection,
                *insertion_kind,
                *after_logical_slide_index,
            ),
            SlideEditAction::InsertConstructor {
                constructor,
                after_logical_slide_index,
            } => prepare_slide_custom_insertion(
                source.text(),
                &inspection,
                constructor,
                *after_logical_slide_index,
            ),
            SlideEditAction::Duplicate {
                logical_slide_index,
            } => prepare_slide_duplicate(source.text(), &inspection, *logical_slide_index),
            SlideEditAction::Delete {
                logical_slide_index,
            } => prepare_slide_delete(&inspection, *logical_slide_index),
            SlideEditAction::Move {
                logical_slide_index,
                target_logical_slide_index,
                position,
            } => prepare_slide_move(
                source.text(),
                &inspection,
                *logical_slide_index,
                *target_logical_slide_index,
                *position,
            ),
            SlideEditAction::SetSpeakerNote {
                page_index,
                source: note_source,
            } => prepare_speaker_note_edit(source.text(), &inspection, *page_index, note_source),
        }
    }
}

#[derive(Debug)]
struct EditableSpeakerNote {
    source: String,
    range: SourceRange,
}

#[derive(Debug, Clone)]
struct LabeledMetadata {
    page_index: Option<usize>,
    value: JsonValue,
}

fn labeled_metadata(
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

fn pdfpc_slide_markers(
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

fn metadata_string_field(value: &JsonValue, field: &str) -> Option<String> {
    value.get(field)?.as_str().map(str::to_owned)
}

fn metadata_usize_field(value: &JsonValue, field: &str) -> Option<usize> {
    usize::try_from(value.get(field)?.as_u64()?).ok()
}

fn create_logical_page_groups(
    page_count: usize,
    kind: SlideDeckKind,
    pdfpc_markers: &[PhysicalSlideMarker],
    touying_markers: &[LabeledMetadata],
) -> Vec<LogicalPageGroup> {
    if page_count == 0 {
        return Vec::new();
    }
    match kind {
        SlideDeckKind::Touying => {
            return groups_from_touying_markers(page_count, touying_markers, pdfpc_markers);
        }
        SlideDeckKind::Polylux if !pdfpc_markers.is_empty() => {
            return groups_from_pdfpc_markers(page_count, pdfpc_markers);
        }
        SlideDeckKind::Polylux | SlideDeckKind::Generic => {}
    }
    physical_page_groups(page_count)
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
    let last_marked_page_index = touying_markers
        .iter()
        .filter_map(|entry| entry.page_index)
        .chain(pdfpc_markers.iter().map(|marker| marker.page_index))
        .filter(|page_index| *page_index < page_count)
        .max()
        .unwrap_or(page_count - 1);
    let mut groups = starts
        .iter()
        .enumerate()
        .map(|(index, start)| LogicalPageGroup {
            first_page_index: *start,
            last_page_index: starts
                .get(index + 1)
                .map_or(last_marked_page_index, |next| next.saturating_sub(1)),
            note_by_page: BTreeMap::new(),
        })
        .collect::<Vec<_>>();
    for marker in pdfpc_markers {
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
    groups
}

fn groups_from_pdfpc_markers(
    page_count: usize,
    markers: &[PhysicalSlideMarker],
) -> Vec<LogicalPageGroup> {
    let mut groups = Vec::<LogicalPageGroup>::new();
    let mut previous_label = None;
    for marker in markers {
        if marker.page_index >= page_count {
            continue;
        }
        let starts_new_group = groups.is_empty()
            || marker.logical_label.is_none()
            || marker.logical_label != previous_label;
        if starts_new_group {
            groups.push(LogicalPageGroup {
                first_page_index: marker.page_index,
                last_page_index: marker.page_index,
                note_by_page: BTreeMap::new(),
            });
        } else if let Some(group) = groups.last_mut() {
            group.last_page_index = group.last_page_index.max(marker.page_index);
        }
        if let (Some(group), Some(note)) = (groups.last_mut(), marker.note.clone()) {
            group.note_by_page.insert(marker.page_index, note);
        }
        previous_label = marker.logical_label;
    }
    if groups.is_empty() {
        return physical_page_groups(page_count);
    }
    groups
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

#[derive(Debug, Clone)]
struct SlideHeading {
    level: usize,
    title: String,
}

fn headings_by_page(
    introspector: &dyn typst::introspection::Introspector,
) -> BTreeMap<usize, Vec<SlideHeading>> {
    let mut headings = BTreeMap::<usize, Vec<SlideHeading>>::new();
    for heading in introspector
        .query(&HeadingElem::ELEM.select())
        .iter()
        .filter_map(Content::to_packed::<HeadingElem>)
    {
        let Some(page_index) = heading
            .location()
            .and_then(|location| introspector.page(location))
            .map(|page| page.get() - 1)
        else {
            continue;
        };
        let title = heading.body.plain_text().trim().to_owned();
        if !title.is_empty() {
            headings.entry(page_index).or_default().push(SlideHeading {
                level: heading.level().get(),
                title,
            });
        }
    }
    headings
}

fn heading_for_page_group<'a>(
    headings: &'a BTreeMap<usize, Vec<SlideHeading>>,
    group: &LogicalPageGroup,
) -> Option<&'a SlideHeading> {
    (group.first_page_index..=group.last_page_index)
        .find_map(|page_index| headings.get(&page_index).and_then(|items| items.first()))
}

fn source_range_for_page_group(
    source: &Source,
    file_path: &str,
    coverage: &RenderedSourceCoverage,
    root_nodes: &[crate::DocumentNode],
    group: &LogicalPageGroup,
) -> Result<Option<SourceRange>, SourceMappingError> {
    let root = LinkedNode::new(source.root());
    let mut ranges = Vec::new();
    for document_node in root_nodes {
        collect_group_local_document_ranges(document_node, &root, coverage, group, &mut ranges);
    }
    let Some(range) = enclosing_range(&ranges) else {
        return Ok(None);
    };
    let range = expand_slide_range_to_compiled_call_owner(&root, coverage, group, range);
    Ok(Some(SourceRange {
        file_path: file_path.to_owned(),
        start: position_for_offset(source, file_path, range.start)?,
        end: position_for_offset(source, file_path, range.end)?,
    }))
}

fn expand_slide_range_to_compiled_call_owner(
    syntax_root: &LinkedNode,
    coverage: &RenderedSourceCoverage,
    group: &LogicalPageGroup,
    range: Range<usize>,
) -> Range<usize> {
    let Some(mut current) = find_syntax_node_by_range(syntax_root, &range) else {
        return range;
    };
    let mut owner = range;
    loop {
        if current.kind() == SyntaxKind::FuncCall
            && coverage
                .page_filter(&current.range())
                .is_some_and(|(first_page, last_page)| {
                    first_page >= group.first_page_index && last_page <= group.last_page_index
                })
        {
            owner = current.range();
        }
        let Some(parent) = current.parent().cloned() else {
            break;
        };
        current = parent;
    }
    owner
}

fn attach_native_touying_heading_owners(
    source: &Source,
    file_path: &str,
    introspector: &dyn typst::introspection::Introspector,
    root_nodes: &[crate::DocumentNode],
    groups: &[LogicalPageGroup],
    ranges: &mut [Option<SourceRange>],
) -> Result<(), SourceMappingError> {
    let compiled_pages = introspector
        .query(&HeadingElem::ELEM.select())
        .iter()
        .filter_map(Content::to_packed::<HeadingElem>)
        .filter_map(|heading| {
            if heading.span().id() != Some(source.id()) {
                return None;
            }
            let node = source.find(heading.span())?;
            let page_index = heading
                .location()
                .and_then(|location| introspector.page(location))?
                .get()
                - 1;
            let range = node.range();
            Some(((range.start, range.end), page_index))
        })
        .collect::<BTreeMap<_, _>>();
    let structural_headings = root_nodes
        .iter()
        .filter(|node| {
            node.kind == DocumentNodeKind::Heading
                && node
                    .heading
                    .as_ref()
                    .is_some_and(|heading| heading.level <= 2)
        })
        .collect::<Vec<_>>();
    for (heading_index, heading_node) in structural_headings.iter().enumerate() {
        let source_range = heading_node.range.start.offset..heading_node.range.end.offset;
        let Some(page_index) = compiled_pages
            .get(&(source_range.start, source_range.end))
            .copied()
        else {
            continue;
        };
        let matching_groups = groups
            .iter()
            .enumerate()
            .filter(|(_, group)| {
                group.first_page_index <= page_index && page_index <= group.last_page_index
            })
            .map(|(index, _)| index)
            .collect::<Vec<_>>();
        let [group_index] = matching_groups.as_slice() else {
            continue;
        };
        let owner_end = structural_headings
            .iter()
            .skip(heading_index + 1)
            .map(|node| node.range.start.offset)
            .next()
            .into_iter()
            .chain(
                ranges
                    .iter()
                    .enumerate()
                    .filter(|(index, _)| *index != *group_index)
                    .filter_map(|(_, range)| range.as_ref())
                    .map(|range| range.start.offset)
                    .filter(|start| *start > source_range.start),
            )
            .min()
            .unwrap_or(source.text().len());
        if owner_end <= source_range.start {
            continue;
        }
        ranges[*group_index] = Some(SourceRange {
            file_path: file_path.to_owned(),
            start: position_for_offset(source, file_path, source_range.start)?,
            end: position_for_offset(source, file_path, owner_end)?,
        });
    }
    Ok(())
}

fn collect_group_local_document_ranges(
    document_node: &crate::DocumentNode,
    syntax_root: &LinkedNode,
    coverage: &RenderedSourceCoverage,
    group: &LogicalPageGroup,
    ranges: &mut Vec<Range<usize>>,
) {
    let range = document_node.range.start.offset..document_node.range.end.offset;
    let Some((first_page, last_page)) = coverage.page_filter(&range) else {
        return;
    };
    if first_page >= group.first_page_index && last_page <= group.last_page_index {
        ranges.push(range);
        return;
    }
    if first_page > group.last_page_index || last_page < group.first_page_index {
        return;
    }
    let range_count = ranges.len();
    for child in &document_node.children {
        collect_group_local_document_ranges(child, syntax_root, coverage, group, ranges);
    }
    if ranges.len() == range_count {
        collect_group_local_syntax_ranges(syntax_root, &range, coverage, group, ranges);
    }
}

fn editable_speaker_note_sources(
    source: &Source,
    file_path: &str,
    root_nodes: &[crate::DocumentNode],
    groups: &[LogicalPageGroup],
    core_ranges: &[Option<SourceRange>],
) -> Result<BTreeMap<usize, EditableSpeakerNote>, SourceMappingError> {
    let syntax_root = LinkedNode::new(source.root());
    let mut notes = BTreeMap::new();
    for (index, group) in groups.iter().enumerate() {
        if group.note_by_page.len() != 1 {
            continue;
        }
        let Some(core_range) = core_ranges.get(index).and_then(Option::as_ref) else {
            continue;
        };
        let next_start = core_ranges
            .iter()
            .skip(index + 1)
            .flatten()
            .map(|range| range.start.offset)
            .next()
            .unwrap_or(source.text().len());
        let mut candidates = root_nodes
            .iter()
            .filter(|node| {
                node.kind == DocumentNodeKind::Code
                    && node.range.start.offset >= core_range.end.offset
                    && node.range.end.offset <= next_start
            })
            .filter_map(|node| editable_content_body_range(&syntax_root, node))
            .collect::<Vec<_>>();
        if candidates.len() != 1 {
            continue;
        }
        let body_range = candidates.remove(0);
        let Some(note_source) = source.text().get(body_range.clone()) else {
            continue;
        };
        let page_index = *group.note_by_page.keys().next().expect("one note page");
        notes.insert(
            page_index,
            EditableSpeakerNote {
                source: note_source.to_owned(),
                range: SourceRange {
                    file_path: file_path.to_owned(),
                    start: position_for_offset(source, file_path, body_range.start)?,
                    end: position_for_offset(source, file_path, body_range.end)?,
                },
            },
        );
    }
    Ok(notes)
}

fn editable_content_body_range(
    syntax_root: &LinkedNode,
    node: &crate::DocumentNode,
) -> Option<Range<usize>> {
    let mut content_children = node
        .children
        .iter()
        .filter(|child| child.kind == DocumentNodeKind::Content);
    let content = content_children.next()?;
    if content_children.next().is_some() {
        return None;
    }
    let content_range = content.range.start.offset..content.range.end.offset;
    let syntax = find_syntax_node_by_range(syntax_root, &content_range)?;
    (syntax.kind() == SyntaxKind::ContentBlock && content_range.len() >= 2)
        .then(|| content_range.start + 1..content_range.end - 1)
}

fn find_syntax_node_by_range<'a>(
    node: &LinkedNode<'a>,
    target: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    if node.range().start > target.start || node.range().end < target.end {
        return None;
    }
    node.children()
        .find_map(|child| find_syntax_node_by_range(&child, target))
        .or_else(|| (node.range() == *target).then(|| node.clone()))
}

fn attach_slide_local_nonrendering_nodes(
    source: &Source,
    root_nodes: &[crate::DocumentNode],
    ranges: &mut [Option<SourceRange>],
) -> Result<(), SourceMappingError> {
    for index in 0..ranges.len() {
        let next_start = ranges
            .iter()
            .skip(index + 1)
            .flatten()
            .map(|range| range.start.offset)
            .next()
            .unwrap_or(source.text().len());
        let Some(current) = ranges[index].as_mut() else {
            continue;
        };
        let owned_end = root_nodes
            .iter()
            .filter(|node| {
                matches!(
                    node.kind,
                    DocumentNodeKind::Code | DocumentNodeKind::Comment
                ) && node.range.start.offset >= current.end.offset
                    && node.range.end.offset <= next_start
            })
            .map(|node| node.range.end.offset)
            .max();
        if let Some(owned_end) = owned_end {
            current.end = position_for_offset(source, &current.file_path, owned_end)?;
        }
    }
    Ok(())
}

fn collect_group_local_syntax_ranges(
    node: &LinkedNode,
    owner_range: &Range<usize>,
    coverage: &RenderedSourceCoverage,
    group: &LogicalPageGroup,
    ranges: &mut Vec<Range<usize>>,
) {
    let range = node.range();
    if owner_range.start <= range.start && range.end <= owner_range.end {
        let local_to_group = coverage
            .page_filter(&range)
            .is_some_and(|(first_page, last_page)| {
                first_page >= group.first_page_index && last_page <= group.last_page_index
            });
        if local_to_group {
            ranges.push(range);
            return;
        }
    }
    for child in node.children() {
        let child_range = child.range();
        if child_range.end > owner_range.start && child_range.start < owner_range.end {
            collect_group_local_syntax_ranges(&child, owner_range, coverage, group, ranges);
        }
    }
}

fn enclosing_range(ranges: &[Range<usize>]) -> Option<Range<usize>> {
    Some(
        ranges.iter().map(|range| range.start).min()?
            ..ranges.iter().map(|range| range.end).max()?,
    )
}

#[cfg(test)]
#[path = "slides_tests.rs"]
mod tests;
