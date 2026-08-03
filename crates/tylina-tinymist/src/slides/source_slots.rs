use std::ops::Range;

use typst::syntax::{LinkedNode, Source, SyntaxKind};

use crate::{
    DocumentNode, DocumentNodeKind, SourceMappingError, SourceRange,
    document::document_target_source_range, rendered::RenderedSourceCoverage,
    source::position_for_offset,
};

use super::{SlideDeckInspection, SlideDeckKind, semantics::LogicalPageGroup};

#[derive(Debug, Clone, Copy, Eq, PartialEq)]
pub(super) enum SlideSourceOwnerKind {
    Heading,
    Continuation,
    Call,
    Content,
}

#[derive(Debug, Clone, Copy, Eq, PartialEq)]
pub(super) enum NativeSlideSlotKind {
    Heading,
    Continuation,
}

#[derive(Debug, Clone)]
pub(super) struct NativeSlideSlot {
    pub(super) kind: NativeSlideSlotKind,
    pub(super) owner: Range<usize>,
    pub(super) prefix: Range<usize>,
    pub(super) payload: Range<usize>,
}

/// Finds the first source node whose final compiled occurrence lands in the group.
///
/// Touying show rules can repeat one source span across earlier pages, so a range
/// need not be exclusive to the final continuation page. Callers additionally
/// constrain this lookup to a compiled logical group and one native heading family.
pub(super) fn final_occurrence_payload_start(
    root_nodes: &[DocumentNode],
    coverage: &RenderedSourceCoverage,
    group: &LogicalPageGroup,
    search: Range<usize>,
) -> Option<usize> {
    root_nodes
        .iter()
        .filter(|node| {
            search.start <= node.range.start.offset && node.range.end.offset <= search.end
        })
        .filter_map(|node| {
            let range = node.range.start.offset..node.range.end.offset;
            let (_, last_page_index) = coverage.page_filter(&range)?;
            (group.first_page_index <= last_page_index && last_page_index <= group.last_page_index)
                .then_some(range.start)
        })
        .min()
}

pub(super) fn attach_native_continuation_titles(
    source: &str,
    inspection: &mut SlideDeckInspection,
) -> Result<(), SourceMappingError> {
    if inspection.kind != SlideDeckKind::Touying {
        return Ok(());
    }
    let slots = native_slide_slots(source, inspection)?;
    let mut context_title = None;
    for (index, slot) in slots.iter().enumerate() {
        if let Some(title) = inspection.logical_slides[index].title.clone() {
            context_title = Some(title);
            continue;
        }
        if !slot
            .as_ref()
            .is_some_and(|slot| slot.kind == NativeSlideSlotKind::Continuation)
        {
            continue;
        }
        inspection.logical_slides[index].title = context_title.clone();
        for page in inspection
            .pages
            .iter_mut()
            .filter(|page| page.logical_slide_index == index)
        {
            page.title = context_title.clone();
        }
    }
    Ok(())
}

pub(super) fn native_slide_slots(
    source: &str,
    inspection: &SlideDeckInspection,
) -> Result<Vec<Option<NativeSlideSlot>>, SourceMappingError> {
    if inspection.kind != SlideDeckKind::Touying {
        return Ok(vec![None; inspection.logical_slides.len()]);
    }
    let parsed = Source::detached(source);
    let syntax_root = LinkedNode::new(parsed.root());
    let document_nodes = crate::document_nodes(source, "/slides/source-slots.typ", 0)?;
    Ok(inspection
        .logical_slides
        .iter()
        .map(|slide| {
            let range = slide.range.as_ref()?;
            let owner = range.start.offset..range.end.offset;
            if owner.start >= owner.end || owner.end > source.len() {
                return None;
            }
            if slide.source_owner_kind == Some(SlideSourceOwnerKind::Heading)
                && let Some(heading) = document_nodes.iter().find(|node| {
                    node.kind == DocumentNodeKind::Heading
                        && node.range.start.offset == owner.start
                        && node.range.end.offset <= owner.end
                })
            {
                let prefix = owner.start..heading.range.end.offset;
                return Some(NativeSlideSlot {
                    kind: NativeSlideSlotKind::Heading,
                    payload: prefix.end..owner.end,
                    owner,
                    prefix,
                });
            }
            if slide.source_owner_kind != Some(SlideSourceOwnerKind::Continuation) {
                return None;
            }
            let boundary = exact_boundary_at_owner_start(&syntax_root, &owner)?;
            Some(NativeSlideSlot {
                kind: NativeSlideSlotKind::Continuation,
                payload: boundary.end..owner.end,
                owner,
                prefix: boundary,
            })
        })
        .collect())
}

pub(super) fn attach_slide_entry_carets(
    source: &Source,
    file_path: &str,
    inspection: &mut SlideDeckInspection,
) -> Result<(), SourceMappingError> {
    let slots = native_slide_slots(source.text(), inspection)?;
    let syntax_root = LinkedNode::new(source.root());
    for (logical_slide_index, slide) in inspection.logical_slides.iter_mut().enumerate() {
        let Some(owner) = slide.range.as_ref() else {
            continue;
        };
        let editable = slots
            .get(logical_slide_index)
            .and_then(Option::as_ref)
            .map_or(owner.start.offset..owner.end.offset, |slot| {
                slot.payload.clone()
            });
        if editable.start > editable.end || editable.end > source.text().len() {
            continue;
        }
        let note_owners = inspection
            .pages
            .iter()
            .filter(|page| page.logical_slide_index == logical_slide_index)
            .filter_map(|page| page.speaker_note_range.as_ref())
            .map(|range| range.start.offset..range.end.offset)
            .map(|range| enclosing_call_owner_for_range(&syntax_root, &range).unwrap_or(range))
            .collect::<Vec<_>>();
        let entry_offset = if slots
            .get(logical_slide_index)
            .and_then(Option::as_ref)
            .is_none()
            && slide.source_owner_kind == Some(SlideSourceOwnerKind::Call)
        {
            call_content_entry_offset(&syntax_root, &editable, &note_owners)
        } else {
            None
        }
        .or_else(|| last_non_trivia_boundary_in_range(&syntax_root, &editable, &note_owners));
        let Some(entry_offset) = entry_offset else {
            continue;
        };
        let position = position_for_offset(source, file_path, entry_offset)?;
        slide.entry_caret = Some(SourceRange {
            file_path: file_path.to_owned(),
            start: position.clone(),
            end: position,
        });
    }
    Ok(())
}

fn call_content_entry_offset(
    syntax_root: &LinkedNode,
    owner: &Range<usize>,
    excluded: &[Range<usize>],
) -> Option<usize> {
    let call = exact_call_owner(syntax_root, owner)?;
    let mut bodies = Vec::new();
    collect_outer_content_bodies(&call, &mut bodies);
    bodies.into_iter().rev().find_map(|body| {
        last_non_trivia_boundary_in_range(&call, &body, excluded).or_else(|| {
            (!excluded.iter().any(|range| ranges_overlap(range, &body))).then_some(body.end)
        })
    })
}

fn exact_call_owner<'a>(node: &LinkedNode<'a>, owner: &Range<usize>) -> Option<LinkedNode<'a>> {
    let mut candidates = Vec::new();
    collect_call_owners_inside(node, owner, &mut candidates);
    candidates
        .into_iter()
        .max_by_key(|candidate| candidate.range().end - candidate.range().start)
}

fn collect_call_owners_inside<'a>(
    node: &LinkedNode<'a>,
    owner: &Range<usize>,
    result: &mut Vec<LinkedNode<'a>>,
) {
    let node_range = node.range();
    if node_range.end <= owner.start || node_range.start >= owner.end {
        return;
    }
    if node.kind() == SyntaxKind::FuncCall {
        let call_owner = document_target_source_range(node);
        if owner.start <= call_owner.start && call_owner.end <= owner.end {
            result.push(node.clone());
        }
    }
    for child in node.children() {
        collect_call_owners_inside(&child, owner, result);
    }
}

fn collect_outer_content_bodies(node: &LinkedNode, result: &mut Vec<Range<usize>>) {
    for child in node.children() {
        if child.kind() == SyntaxKind::ContentBlock {
            if let Some(body) = child
                .children()
                .find(|candidate| candidate.kind() == SyntaxKind::Markup)
            {
                result.push(body.range());
            }
            continue;
        }
        collect_outer_content_bodies(&child, result);
    }
}

fn enclosing_call_owner_for_range(
    syntax_root: &LinkedNode,
    range: &Range<usize>,
) -> Option<Range<usize>> {
    let mut owners = Vec::new();
    collect_enclosing_call_owners(syntax_root, range, &mut owners);
    owners
        .into_iter()
        .min_by_key(|owner| owner.end - owner.start)
}

fn collect_enclosing_call_owners(
    node: &LinkedNode,
    range: &Range<usize>,
    result: &mut Vec<Range<usize>>,
) {
    let node_range = node.range();
    if node_range.start > range.start || node_range.end < range.end {
        return;
    }
    if node.kind() == SyntaxKind::FuncCall {
        let owner = document_target_source_range(node);
        if owner.start <= range.start && range.end <= owner.end {
            result.push(owner);
        }
    }
    for child in node.children() {
        collect_enclosing_call_owners(&child, range, result);
    }
}

fn last_non_trivia_boundary_in_range(
    node: &LinkedNode,
    range: &Range<usize>,
    excluded: &[Range<usize>],
) -> Option<usize> {
    let node_range = node.range();
    if node_range.end <= range.start || node_range.start >= range.end {
        return None;
    }
    if excluded
        .iter()
        .any(|excluded| excluded.start <= node_range.start && node_range.end <= excluded.end)
    {
        return None;
    }
    if node.kind() == SyntaxKind::ContentBlock
        && let Some(body) = node
            .children()
            .find(|candidate| candidate.kind() == SyntaxKind::Markup)
    {
        let body_range = body.range();
        if range.start <= body_range.start && body_range.end <= range.end {
            return last_non_trivia_boundary_in_range(&body, range, excluded).or_else(|| {
                (!excluded
                    .iter()
                    .any(|excluded| ranges_overlap(excluded, &body_range)))
                .then_some(body_range.end)
            });
        }
    }
    let mut last = None;
    for child in node.children() {
        if let Some(boundary) = last_non_trivia_boundary_in_range(&child, range, excluded) {
            last = Some(last.map_or(boundary, |current: usize| current.max(boundary)));
        }
    }
    if last.is_none()
        && !node.kind().is_trivia()
        && range.start <= node_range.start
        && node_range.end <= range.end
    {
        last = Some(node_range.end);
    }
    last
}

fn ranges_overlap(left: &Range<usize>, right: &Range<usize>) -> bool {
    left.start < right.end && right.start < left.end
}

fn exact_boundary_at_owner_start(
    syntax_root: &LinkedNode,
    owner: &Range<usize>,
) -> Option<Range<usize>> {
    let mut candidates = Vec::new();
    collect_boundary_candidates(syntax_root, owner, &mut candidates);
    candidates
        .into_iter()
        .map(|node| document_target_source_range(&node))
        .filter(|range| range.start == owner.start && range.end <= owner.end)
        .max_by_key(|range| range.end)
}

fn collect_boundary_candidates<'a>(
    node: &LinkedNode<'a>,
    owner: &Range<usize>,
    result: &mut Vec<LinkedNode<'a>>,
) {
    let range = node.range();
    if range.end <= owner.start || range.start >= owner.end {
        return;
    }
    if matches!(node.kind(), SyntaxKind::FuncCall | SyntaxKind::Shorthand) {
        result.push(node.clone());
    }
    for child in node.children() {
        collect_boundary_candidates(&child, owner, result);
    }
}
