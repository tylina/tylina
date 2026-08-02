use std::ops::Range;

use typst::syntax::{LinkedNode, Source, SyntaxKind, ast, ast::AstNode};

use crate::{
    SourceCommandEdit, SourceCommandPlan, SourceMappingError,
    document::{attached_label_definitions_source, source_without_attached_label_definitions},
};

use super::constructors::validate_slide_constructor_insertion;
use super::source_slots::{NativeSlideSlot, NativeSlideSlotKind, native_slide_slots};
use super::{
    SlideConstructorInsertion, SlideDeckInspection, SlideDeckKind, SlideInsertionKind,
    SlideLogicalInspection, SlideMovePosition, SlideOutlineKind,
};

const SUBSLIDE_PLACEHOLDER: &str = "Write here";

#[derive(Debug, Clone, Copy)]
enum SubslideInsertionTarget {
    ContentBlock { offset: usize, empty: bool },
    HeadingOwner { offset: usize },
}

pub(super) struct SlideEditCapabilities {
    pub(super) can_add_subslide: bool,
    pub(super) can_duplicate: bool,
    pub(super) can_delete: bool,
    pub(super) can_move_earlier: bool,
    pub(super) can_move_later: bool,
}

pub(super) fn slide_edit_capabilities(
    source: &str,
    inspection: &SlideDeckInspection,
) -> Result<Vec<SlideEditCapabilities>, SourceMappingError> {
    let slots = native_slide_slots(source, inspection)?;
    (0..inspection.logical_slides.len())
        .map(|index| {
            Ok(SlideEditCapabilities {
                can_add_subslide: can_add_subslide(source, inspection, index),
                can_duplicate: prepare_slide_duplicate(source, inspection, index)
                    .is_ok_and(|plan| plan.is_some()),
                can_delete: prepare_slide_delete(source, inspection, index)
                    .is_ok_and(|plan| plan.is_some()),
                can_move_earlier: index > 0
                    && slide_move_is_available(
                        source,
                        inspection,
                        &slots,
                        index,
                        index - 1,
                        SlideMovePosition::Before,
                    ),
                can_move_later: index + 1 < inspection.logical_slides.len()
                    && slide_move_is_available(
                        source,
                        inspection,
                        &slots,
                        index,
                        index + 1,
                        SlideMovePosition::After,
                    ),
            })
        })
        .collect()
}

fn slide_move_is_available(
    source: &str,
    inspection: &SlideDeckInspection,
    slots: &[Option<NativeSlideSlot>],
    logical_slide_index: usize,
    target_logical_slide_index: usize,
    position: SlideMovePosition,
) -> bool {
    prepare_slide_move_with_slots(
        source,
        inspection,
        slots,
        logical_slide_index,
        target_logical_slide_index,
        position,
    )
    .is_ok_and(|plan| plan.is_some())
}

pub(super) fn prepare_slide_insertion(
    source: &str,
    inspection: &SlideDeckInspection,
    insertion_kind: SlideInsertionKind,
    after_logical_slide_index: Option<usize>,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    if !inspection.insertions.contains(&insertion_kind) {
        return Ok(None);
    }
    let (template, selection_in_template) = slide_insertion_template(insertion_kind);
    prepare_insertion_source(
        source,
        inspection,
        template,
        selection_in_template,
        after_logical_slide_index,
    )
}

pub(super) fn prepare_slide_custom_insertion(
    source: &str,
    inspection: &SlideDeckInspection,
    constructor: &SlideConstructorInsertion,
    after_logical_slide_index: Option<usize>,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    if inspection.kind == SlideDeckKind::Generic
        || !validate_slide_constructor_insertion(constructor)
    {
        return Ok(None);
    }
    prepare_insertion_source(
        source,
        inspection,
        &constructor.source,
        constructor.selection_start_offset..constructor.selection_end_offset,
        after_logical_slide_index,
    )
}

pub(super) fn can_add_subslide(
    source: &str,
    inspection: &SlideDeckInspection,
    logical_slide_index: usize,
) -> bool {
    subslide_insertion_target(source, inspection, logical_slide_index).is_some()
}

pub(super) fn prepare_slide_subslide_insertion(
    source: &str,
    inspection: &SlideDeckInspection,
    logical_slide_index: usize,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let Some(target) = subslide_insertion_target(source, inspection, logical_slide_index) else {
        return Ok(None);
    };
    let inserted = match inspection.kind {
        SlideDeckKind::Touying => format!("#pause\n\n{SUBSLIDE_PLACEHOLDER}"),
        SlideDeckKind::Polylux => format!("#show: later\n\n{SUBSLIDE_PLACEHOLDER}"),
        SlideDeckKind::Generic => return Ok(None),
    };
    let (insertion_offset, prefix, suffix) = match target {
        SubslideInsertionTarget::ContentBlock { offset, empty } => {
            let prefix = if empty {
                "\n"
            } else {
                source_insertion_prefix(source, offset)
            };
            (offset, prefix, "\n")
        }
        SubslideInsertionTarget::HeadingOwner { offset } => (
            offset,
            source_insertion_prefix(source, offset),
            source_insertion_suffix(source, offset, &inserted),
        ),
    };
    let replacement = format!("{prefix}{inserted}{suffix}");
    let placeholder_start = inserted
        .find(SUBSLIDE_PLACEHOLDER)
        .expect("subslide template contains its placeholder");
    let selection_start_offset = insertion_offset + prefix.len() + placeholder_start;
    Ok(Some(SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: insertion_offset,
            end_offset: insertion_offset,
            replacement,
        }],
        selection_start_offset,
        selection_end_offset: selection_start_offset + SUBSLIDE_PLACEHOLDER.len(),
    }))
}

fn subslide_insertion_target(
    source: &str,
    inspection: &SlideDeckInspection,
    logical_slide_index: usize,
) -> Option<SubslideInsertionTarget> {
    if inspection.kind == SlideDeckKind::Generic {
        return None;
    }
    let slide = inspection.logical_slides.get(logical_slide_index)?;
    let range = slide.range.as_ref()?;
    let owner = range.start.offset..range.end.offset;
    if owner.start >= owner.end || owner.end > source.len() {
        return None;
    }

    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    if let Some(target) = top_level_slide_call_content_target(&root, slide, &owner) {
        return Some(target);
    }
    if native_slide_slots(source, inspection)
        .ok()?
        .get(logical_slide_index)
        .and_then(Option::as_ref)
        .is_some_and(|slot| slot.kind == NativeSlideSlotKind::Continuation)
    {
        return Some(SubslideInsertionTarget::HeadingOwner { offset: owner.end });
    }
    native_heading_slide_target(&root, slide, &owner)
}

fn top_level_slide_call_content_target(
    root: &LinkedNode,
    slide: &SlideLogicalInspection,
    owner: &Range<usize>,
) -> Option<SubslideInsertionTarget> {
    if slide.outline_kind == SlideOutlineKind::Section {
        return None;
    }
    let mut calls = Vec::new();
    collect_owner_root_calls(root, owner, &mut calls);
    let call_node = calls.into_iter().find(|node| {
        node.range().start == owner.start
            || node.prev_sibling().is_some_and(|marker| {
                marker.kind() == SyntaxKind::Hash && marker.range().start == owner.start
            })
    })?;
    call_content_target(&call_node, owner)
}

fn call_content_target(
    call_node: &LinkedNode,
    owner: &Range<usize>,
) -> Option<SubslideInsertionTarget> {
    let call = call_node.get().cast::<ast::FuncCall>()?;
    let mut content_blocks = call.args().items().filter_map(|argument| match argument {
        ast::Arg::Pos(ast::Expr::ContentBlock(block)) => Some(block),
        ast::Arg::Pos(_) | ast::Arg::Named(_) | ast::Arg::Spread(_) => None,
    });
    let content = content_blocks.next()?;
    if content_blocks.next().is_some() {
        return None;
    }
    let content_node = call_node.find(content.span())?;
    let content_range = content_node.range();
    if content_node.kind() != SyntaxKind::ContentBlock
        || content_range.len() < 2
        || !contains_range(owner, &content_range)
    {
        return None;
    }
    let body_range = content_range.start + 1..content_range.end - 1;
    Some(SubslideInsertionTarget::ContentBlock {
        offset: body_range.end,
        empty: body_range.is_empty(),
    })
}

fn collect_owner_root_calls<'a>(
    node: &LinkedNode<'a>,
    owner: &Range<usize>,
    calls: &mut Vec<LinkedNode<'a>>,
) {
    if node.kind() == SyntaxKind::FuncCall
        && node.parent_kind() == Some(SyntaxKind::Markup)
        && contains_range(owner, &node.range())
    {
        calls.push(node.clone());
    }
    for child in node.children() {
        if child.range().end < owner.start || owner.end < child.range().start {
            continue;
        }
        collect_owner_root_calls(&child, owner, calls);
    }
}

fn native_heading_slide_target(
    root: &LinkedNode,
    slide: &SlideLogicalInspection,
    owner: &Range<usize>,
) -> Option<SubslideInsertionTarget> {
    if slide.outline_kind != SlideOutlineKind::Slide {
        return None;
    }
    let heading_node = root
        .children()
        .find(|node| node.kind() == SyntaxKind::Heading && node.range().start == owner.start)?;
    let heading = heading_node.get().cast::<ast::Heading>()?;
    if heading.depth().get() != 2 {
        return None;
    }

    let significant_body = root
        .children()
        .filter(|node| {
            node.range().start >= heading_node.range().end
                && node.range().end <= owner.end
                && !node.kind().is_trivia()
        })
        .collect::<Vec<_>>();
    if let [hash, call] = significant_body.as_slice()
        && hash.kind() == SyntaxKind::Hash
        && call.kind() == SyntaxKind::FuncCall
        && hash.range().end == call.range().start
    {
        return call_content_target(call, owner);
    }

    Some(SubslideInsertionTarget::HeadingOwner { offset: owner.end })
}

fn contains_range(container: &Range<usize>, range: &Range<usize>) -> bool {
    container.start <= range.start && range.end <= container.end
}

fn prepare_insertion_source(
    source: &str,
    inspection: &SlideDeckInspection,
    insertion_source: &str,
    selection_in_source: Range<usize>,
    after_logical_slide_index: Option<usize>,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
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
    if selection_in_source.start > selection_in_source.end
        || selection_in_source.end > insertion_source.len()
    {
        return Ok(None);
    }
    let prefix = source_insertion_prefix(source, insertion_offset);
    let suffix = source_insertion_suffix(source, insertion_offset, insertion_source);
    let replacement = format!("{prefix}{insertion_source}{suffix}");
    let selection_start_offset = insertion_offset + prefix.len() + selection_in_source.start;
    let selection_end_offset = insertion_offset + prefix.len() + selection_in_source.end;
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
    let owner_range = range.start.offset..range.end.offset;
    if source.get(owner_range.clone()).is_none() {
        return Err(SourceMappingError::new("slide source range is invalid"));
    }
    let parsed = Source::detached(source);
    let original = source_without_attached_label_definitions(&parsed, &owner_range)?;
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
    let slots = native_slide_slots(source, inspection)?;
    if let Some(slot) = slots
        .get(logical_slide_index)
        .and_then(Option::as_ref)
        .filter(|slot| slot.kind == NativeSlideSlotKind::Heading)
        .filter(|_| {
            inspection.logical_slides[logical_slide_index].outline_kind == SlideOutlineKind::Slide
        })
        && let Some(next) = slots
            .get(logical_slide_index + 1)
            .and_then(Option::as_ref)
            .filter(|slot| slot.kind == NativeSlideSlotKind::Continuation)
    {
        let deleted_range = slot.payload.start..next.payload.start;
        let parsed = Source::detached(source);
        let replacement = slide_deletion_replacement(source, &parsed, &deleted_range)?;
        return Ok(Some(SourceCommandPlan {
            edits: vec![SourceCommandEdit {
                start_offset: deleted_range.start,
                end_offset: deleted_range.end,
                replacement: replacement.clone(),
            }],
            selection_start_offset: slot.payload.start,
            selection_end_offset: slot.payload.start + replacement.len(),
        }));
    }
    let deleted_range = range.start.offset..range.end.offset;
    let parsed = Source::detached(source);
    let replacement = slide_deletion_replacement(source, &parsed, &deleted_range)?;
    Ok(Some(SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: deleted_range.start,
            end_offset: deleted_range.end,
            replacement: replacement.clone(),
        }],
        selection_start_offset: range.start.offset,
        selection_end_offset: range.start.offset + replacement.len(),
    }))
}

fn slide_deletion_replacement(
    source: &str,
    parsed: &Source,
    deleted_range: &Range<usize>,
) -> Result<String, SourceMappingError> {
    let mut replacement = attached_label_definitions_source(parsed, deleted_range)?;
    let right = source
        .get(deleted_range.end..)
        .ok_or_else(|| SourceMappingError::new("slide deletion range is invalid"))?;
    let left = if replacement.is_empty() {
        source
            .get(..deleted_range.start)
            .ok_or_else(|| SourceMappingError::new("slide deletion range is invalid"))?
    } else {
        &replacement
    };
    replacement.push_str(source_boundary_separator(left, right));
    Ok(replacement)
}

pub(super) fn prepare_slide_move(
    source: &str,
    inspection: &SlideDeckInspection,
    logical_slide_index: usize,
    target_logical_slide_index: usize,
    position: SlideMovePosition,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let slots = native_slide_slots(source, inspection)?;
    prepare_slide_move_with_slots(
        source,
        inspection,
        &slots,
        logical_slide_index,
        target_logical_slide_index,
        position,
    )
}

fn prepare_slide_move_with_slots(
    source: &str,
    inspection: &SlideDeckInspection,
    slots: &[Option<NativeSlideSlot>],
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
    let moved_family = native_slot_family_bounds(slots, logical_slide_index);
    let target_family = native_slot_family_bounds(slots, target_logical_slide_index);
    if moved_family != target_family
        && native_move_crosses_structural_anchor(
            inspection,
            slots,
            logical_slide_index,
            target_logical_slide_index,
            position,
            moved_family,
            target_family,
        )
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
    if let (Some((moved_family_start, moved_family_end)), Some(target_family)) =
        (moved_family, target_family)
        && target_family == (moved_family_start, moved_family_end)
        && moved_family_start <= changed_start
        && changed_end <= moved_family_end
    {
        return prepare_native_slot_move(
            source,
            slots,
            &order,
            logical_slide_index,
            changed_start..changed_end + 1,
        );
    }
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

#[allow(clippy::too_many_arguments)]
fn native_move_crosses_structural_anchor(
    inspection: &SlideDeckInspection,
    slots: &[Option<NativeSlideSlot>],
    moved_index: usize,
    target_index: usize,
    position: SlideMovePosition,
    moved_family: Option<(usize, usize)>,
    target_family: Option<(usize, usize)>,
) -> bool {
    if inspection.logical_slides[moved_index].outline_kind == SlideOutlineKind::Section
        || inspection.logical_slides[target_index].outline_kind == SlideOutlineKind::Section
    {
        return true;
    }
    if slots
        .get(moved_index)
        .and_then(Option::as_ref)
        .is_some_and(|slot| slot.kind == NativeSlideSlotKind::Continuation)
        || slots
            .get(target_index)
            .and_then(Option::as_ref)
            .is_some_and(|slot| slot.kind == NativeSlideSlotKind::Continuation)
    {
        return true;
    }
    if moved_family.is_some_and(|(start, end)| moved_index == start && start < end) {
        return true;
    }
    target_family.is_some_and(|(start, end)| {
        target_index == start && start < end && position == SlideMovePosition::After
    })
}

fn native_slot_family_bounds(
    slots: &[Option<NativeSlideSlot>],
    logical_slide_index: usize,
) -> Option<(usize, usize)> {
    let mut start = logical_slide_index;
    while slots.get(start).and_then(Option::as_ref)?.kind == NativeSlideSlotKind::Continuation {
        start = start.checked_sub(1)?;
    }
    if slots.get(start).and_then(Option::as_ref)?.kind != NativeSlideSlotKind::Heading {
        return None;
    }
    let mut end = start;
    while slots
        .get(end + 1)
        .and_then(Option::as_ref)
        .is_some_and(|slot| slot.kind == NativeSlideSlotKind::Continuation)
    {
        end += 1;
    }
    (logical_slide_index <= end).then_some((start, end))
}

fn prepare_native_slot_move(
    source: &str,
    slots: &[Option<NativeSlideSlot>],
    order: &[usize],
    moved_logical_slide_index: usize,
    changed: Range<usize>,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let affected = slots[changed.clone()]
        .iter()
        .map(Option::as_ref)
        .collect::<Option<Vec<_>>>();
    let Some(affected) = affected else {
        return Ok(None);
    };
    if affected
        .windows(2)
        .any(|pair| pair[0].owner.end != pair[1].owner.start)
    {
        return Ok(None);
    }
    let edit_start = affected[0].owner.start;
    let edit_end = affected.last().expect("non-empty slots").owner.end;
    let mut replacement = String::new();
    let mut moved_selection = None;
    for (destination_index, original_index) in order[changed.clone()].iter().copied().enumerate() {
        let destination = affected[destination_index];
        let Some(original) = slots.get(original_index).and_then(Option::as_ref) else {
            return Ok(None);
        };
        let prefix = source
            .get(destination.prefix.clone())
            .ok_or_else(|| SourceMappingError::new("native slide prefix range is invalid"))?;
        let payload = source
            .get(original.payload.clone())
            .ok_or_else(|| SourceMappingError::new("native slide payload range is invalid"))?;
        replacement.push_str(prefix);
        let payload_start = edit_start + replacement.len();
        replacement.push_str(payload);
        if original_index == moved_logical_slide_index {
            moved_selection = Some(payload_start..payload_start + payload.len());
        }
    }
    let moved_selection = moved_selection
        .ok_or_else(|| SourceMappingError::new("moved native slide payload was not retained"))?;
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
    let inserted = format!("{opening}{note_source}]");
    let suffix = source_insertion_suffix(source, insertion_offset, &inserted);
    let replacement = format!("{prefix}{inserted}{suffix}");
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
    if offset == 0 {
        return "";
    }
    source_boundary_separator(&source[..offset], "")
}

fn source_insertion_suffix(source: &str, offset: usize, inserted: &str) -> &'static str {
    if offset == source.len() {
        return "";
    }
    source_boundary_separator(inserted, &source[offset..])
}

fn source_boundary_separator(left: &str, right: &str) -> &'static str {
    match trailing_newline_count(left) + leading_newline_count(right) {
        0 => "\n\n",
        1 => "\n",
        _ => "",
    }
}

fn trailing_newline_count(value: &str) -> usize {
    value
        .chars()
        .rev()
        .take_while(|character| matches!(character, '\n' | '\r'))
        .filter(|character| *character == '\n')
        .take(2)
        .count()
}

fn leading_newline_count(value: &str) -> usize {
    value
        .chars()
        .take_while(|character| matches!(character, '\n' | '\r'))
        .filter(|character| *character == '\n')
        .take(2)
        .count()
}

fn slide_insertion_template(kind: SlideInsertionKind) -> (&'static str, Range<usize>) {
    match kind {
        SlideInsertionKind::Section => ("= Section", 2..9),
        SlideInsertionKind::Subsection => ("== Subsection\n\nSlide content", 3..13),
        SlideInsertionKind::DividedSlide => ("---\n\nSlide content", 5..18),
        SlideInsertionKind::Slide => ("#slide[\n  Slide content\n]", 10..23),
    }
}
