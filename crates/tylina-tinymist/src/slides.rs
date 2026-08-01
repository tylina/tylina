use std::{collections::BTreeMap, ops::Range, path::Path};

use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use typst::{
    foundations::{Content, Label, NativeElement, Selector},
    introspection::MetadataElem,
    model::HeadingElem,
    syntax::{LinkedNode, Source, SyntaxKind},
    utils::PicoStr,
};

use crate::{
    CompiledMappingSnapshot, DocumentNodeKind, SourceCommandEdit, SourceCommandPlan,
    SourceMappingError, SourceRange, rendered::RenderedSourceCoverage, source::position_for_offset,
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

#[derive(Debug, Clone, Eq, PartialEq, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SlideEditAction {
    Insert {
        #[serde(rename = "insertionKind")]
        insertion_kind: SlideInsertionKind,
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
            create_logical_page_groups(page_count, &pdfpc_markers, &touying_markers);
        let titles = heading_titles_by_page(introspector);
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
        attach_slide_local_nonrendering_nodes(&source, &root_nodes, &mut source_ranges)?;

        let mut logical_slides = Vec::with_capacity(logical_groups.len());
        let mut pages = Vec::with_capacity(page_count);
        for (logical_slide_index, group) in logical_groups.iter().enumerate() {
            let title = title_for_page_group(&titles, group);
            logical_slides.push(SlideLogicalInspection {
                logical_slide_index,
                first_page_index: group.first_page_index,
                last_page_index: group.last_page_index,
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
            SlideEditAction::Duplicate {
                logical_slide_index,
            } => prepare_slide_duplicate(source.text(), &inspection, *logical_slide_index),
            SlideEditAction::Delete {
                logical_slide_index,
            } => prepare_slide_delete(&inspection, *logical_slide_index),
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

fn prepare_slide_insertion(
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

fn prepare_slide_duplicate(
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

fn prepare_slide_delete(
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

fn prepare_speaker_note_edit(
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
    pdfpc_markers: &[PhysicalSlideMarker],
    touying_markers: &[LabeledMetadata],
) -> Vec<LogicalPageGroup> {
    if page_count == 0 {
        return Vec::new();
    }
    if !pdfpc_markers.is_empty() {
        return groups_from_pdfpc_markers(page_count, pdfpc_markers);
    }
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
        return (0..page_count)
            .map(|page_index| LogicalPageGroup {
                first_page_index: page_index,
                last_page_index: page_index,
                note_by_page: BTreeMap::new(),
            })
            .collect();
    }
    starts
        .iter()
        .enumerate()
        .map(|(index, start)| LogicalPageGroup {
            first_page_index: *start,
            last_page_index: starts
                .get(index + 1)
                .map_or(page_count - 1, |next| next.saturating_sub(1)),
            note_by_page: BTreeMap::new(),
        })
        .collect()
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
        return (0..page_count)
            .map(|page_index| LogicalPageGroup {
                first_page_index: page_index,
                last_page_index: page_index,
                note_by_page: BTreeMap::new(),
            })
            .collect();
    }
    groups
}

fn heading_titles_by_page(
    introspector: &dyn typst::introspection::Introspector,
) -> BTreeMap<usize, Vec<String>> {
    let mut titles = BTreeMap::<usize, Vec<String>>::new();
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
            titles.entry(page_index).or_default().push(title);
        }
    }
    titles
}

fn title_for_page_group(
    titles: &BTreeMap<usize, Vec<String>>,
    group: &LogicalPageGroup,
) -> Option<String> {
    (group.first_page_index..=group.last_page_index).find_map(|page_index| {
        titles
            .get(&page_index)
            .and_then(|items| items.first())
            .cloned()
    })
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
        let range = document_node.range.start.offset..document_node.range.end.offset;
        let Some((first_page, last_page)) = coverage.page_filter(&range) else {
            continue;
        };
        if first_page >= group.first_page_index && last_page <= group.last_page_index {
            ranges.push(range);
            continue;
        }
        if first_page <= group.last_page_index && last_page >= group.first_page_index {
            collect_group_local_syntax_ranges(&root, &range, coverage, group, &mut ranges);
        }
    }
    let Some(range) = enclosing_range(&ranges) else {
        return Ok(None);
    };
    Ok(Some(SourceRange {
        file_path: file_path.to_owned(),
        start: position_for_offset(source, file_path, range.start)?,
        end: position_for_offset(source, file_path, range.end)?,
    }))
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
