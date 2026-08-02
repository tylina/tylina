use std::{ops::ControlFlow, ops::Range};

use typst::{
    World,
    foundations::{Content, Value},
    introspection::MetadataElem,
    syntax::{LinkedNode, Source, SyntaxKind},
};

use crate::{
    DocumentNodeKind, SourceMappingError, SourceRange, document::document_target_source_range,
    source::position_for_offset,
};

use super::source_slots::SlideSourceOwnerKind;

/// Reserves root calls whose evaluated value is a Touying slide wrapper.
///
/// A wrapper with no visible body can otherwise inherit coverage from an earlier
/// page background and be assigned to the wrong logical slide. The trace value is
/// framework-owned semantic evidence; the source function's spelling is irrelevant.
pub(super) fn reserve_touying_call_source_owners<W: World>(
    world: &W,
    source: &Source,
    root_nodes: &[crate::DocumentNode],
    ranges: &mut [Option<SourceRange>],
) -> Vec<Range<usize>> {
    let syntax_root = LinkedNode::new(source.root());
    let mut candidates = root_nodes
        .iter()
        .filter(|node| node.kind == DocumentNodeKind::Code)
        .filter_map(|node| {
            let owner = node.range.start.offset..node.range.end.offset;
            candidate_may_own_unresolved_slide(&owner, ranges).then_some(())?;
            let call = outer_call_for_owner(&syntax_root, &owner)?;
            traced_call_is_touying_slide_wrapper(world, &call).then_some(owner)
        })
        .collect::<Vec<_>>();
    candidates.sort_by_key(|range| (range.start, range.end));
    candidates.dedup();

    for candidate in &candidates {
        for range in ranges.iter_mut() {
            let should_reserve = range.as_ref().is_some_and(|range| {
                candidate.start <= range.start.offset && range.end.offset <= candidate.end
            });
            if should_reserve {
                *range = None;
            }
        }
    }
    candidates
}

pub(super) fn attach_reserved_touying_call_source_owners(
    source: &Source,
    file_path: &str,
    candidates: &[Range<usize>],
    ranges: &mut [Option<SourceRange>],
    owner_kinds: &mut [Option<SlideSourceOwnerKind>],
) -> Result<(), SourceMappingError> {
    let mut remaining = candidates
        .iter()
        .filter(|candidate| !contained_by_native_owner(candidate, ranges, owner_kinds))
        .cloned()
        .collect::<Vec<_>>();

    for candidate in remaining.clone() {
        let overlapping = ranges
            .iter()
            .enumerate()
            .filter(|(index, range)| {
                !is_native_owner(owner_kinds[*index])
                    && range.as_ref().is_some_and(|range| {
                        ranges_overlap(&candidate, &(range.start.offset..range.end.offset))
                    })
            })
            .map(|(index, _)| index)
            .collect::<Vec<_>>();
        if let [index] = overlapping.as_slice() {
            set_call_owner(source, file_path, *index, &candidate, ranges, owner_kinds)?;
            remaining.retain(|other| other != &candidate);
        }
    }

    let mut grouped = Vec::<(Option<usize>, Option<usize>, Vec<Range<usize>>)>::new();
    for candidate in remaining {
        let previous = ranges
            .iter()
            .enumerate()
            .filter_map(|(index, range)| {
                let range = range.as_ref()?;
                (range.end.offset <= candidate.start).then_some((index, range.end.offset))
            })
            .max_by_key(|(_, end)| *end)
            .map(|(index, _)| index);
        let next = ranges
            .iter()
            .enumerate()
            .filter_map(|(index, range)| {
                let range = range.as_ref()?;
                (candidate.end <= range.start.offset).then_some((index, range.start.offset))
            })
            .min_by_key(|(_, start)| *start)
            .map(|(index, _)| index);
        if let Some((_, _, candidates)) = grouped
            .iter_mut()
            .find(|(left, right, _)| *left == previous && *right == next)
        {
            candidates.push(candidate);
        } else {
            grouped.push((previous, next, vec![candidate]));
        }
    }

    for (previous, next, mut candidates) in grouped {
        candidates.sort_by_key(|range| (range.start, range.end));
        let first_index = previous.map_or(0, |index| index + 1);
        let last_index = next.unwrap_or(ranges.len());
        let unresolved = (first_index..last_index)
            .filter(|index| ranges[*index].is_none())
            .collect::<Vec<_>>();
        if unresolved.len() == candidates.len() {
            for (index, candidate) in unresolved.into_iter().zip(candidates) {
                set_call_owner(source, file_path, index, &candidate, ranges, owner_kinds)?;
            }
            continue;
        }
        if unresolved.is_empty()
            && candidates.len() == 1
            && let Some(previous) = previous
            && next == Some(previous + 1)
            && !is_native_owner(owner_kinds[previous])
        {
            set_call_owner(
                source,
                file_path,
                previous,
                &candidates[0],
                ranges,
                owner_kinds,
            )?;
        }
    }
    Ok(())
}

fn candidate_may_own_unresolved_slide(
    candidate: &Range<usize>,
    ranges: &[Option<SourceRange>],
) -> bool {
    let overlapping = ranges
        .iter()
        .enumerate()
        .filter(|(_, range)| {
            range.as_ref().is_some_and(|range| {
                ranges_overlap(candidate, &(range.start.offset..range.end.offset))
            })
        })
        .map(|(index, _)| index)
        .collect::<Vec<_>>();
    if overlapping.is_empty() {
        return true;
    }
    if let [index] = overlapping.as_slice() {
        let range = ranges[*index].as_ref().expect("overlap came from a range");
        let range_is_inside_candidate =
            candidate.start <= range.start.offset && range.end.offset <= candidate.end;
        let candidate_is_exact_owner =
            candidate.start == range.start.offset && candidate.end == range.end.offset;
        let has_unresolved_neighbor = index
            .checked_sub(1)
            .is_some_and(|previous| ranges[previous].is_none())
            || ranges.get(index + 1).is_some_and(Option::is_none);
        return range_is_inside_candidate && (candidate_is_exact_owner || has_unresolved_neighbor);
    }
    false
}

fn contained_by_native_owner(
    candidate: &Range<usize>,
    ranges: &[Option<SourceRange>],
    owner_kinds: &[Option<SlideSourceOwnerKind>],
) -> bool {
    ranges.iter().enumerate().any(|(index, range)| {
        is_native_owner(owner_kinds[index])
            && range.as_ref().is_some_and(|range| {
                range.start.offset <= candidate.start && candidate.end <= range.end.offset
            })
    })
}

fn is_native_owner(kind: Option<SlideSourceOwnerKind>) -> bool {
    matches!(
        kind,
        Some(SlideSourceOwnerKind::Heading | SlideSourceOwnerKind::Continuation)
    )
}

fn set_call_owner(
    source: &Source,
    file_path: &str,
    logical_slide_index: usize,
    owner: &Range<usize>,
    ranges: &mut [Option<SourceRange>],
    owner_kinds: &mut [Option<SlideSourceOwnerKind>],
) -> Result<(), SourceMappingError> {
    ranges[logical_slide_index] = Some(SourceRange {
        file_path: file_path.to_owned(),
        start: position_for_offset(source, file_path, owner.start)?,
        end: position_for_offset(source, file_path, owner.end)?,
    });
    owner_kinds[logical_slide_index] = Some(SlideSourceOwnerKind::Call);
    Ok(())
}

fn outer_call_for_owner<'a>(
    syntax_root: &LinkedNode<'a>,
    owner: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    let mut candidates = Vec::new();
    collect_calls_inside(syntax_root, owner, &mut candidates);
    candidates
        .into_iter()
        .max_by_key(|node| document_target_source_range(node).len())
}

fn collect_calls_inside<'a>(
    node: &LinkedNode<'a>,
    owner: &Range<usize>,
    result: &mut Vec<LinkedNode<'a>>,
) {
    let range = node.range();
    if range.end <= owner.start || range.start >= owner.end {
        return;
    }
    if node.kind() == SyntaxKind::FuncCall {
        let range = document_target_source_range(node);
        if owner.start <= range.start && range.end <= owner.end {
            result.push(node.clone());
        }
    }
    for child in node.children() {
        collect_calls_inside(&child, owner, result);
    }
}

fn traced_call_is_touying_slide_wrapper<W: World>(world: &W, call: &LinkedNode) -> bool {
    typst::trace::<typst_layout::PagedDocument>(world, call.span())
        .into_iter()
        .filter_map(|(value, _)| match value {
            Value::Content(content) => Some(content),
            _ => None,
        })
        .any(|content| content_contains_touying_slide_wrapper(&content))
}

fn content_contains_touying_slide_wrapper(content: &Content) -> bool {
    let mut found = false;
    let _ = content.traverse(&mut |nested| {
        let marker_kind = nested
            .to_packed::<MetadataElem>()
            .and_then(|metadata| serde_json::to_value(&metadata.value).ok())
            .and_then(|value| value.get("kind")?.as_str().map(str::to_owned));
        if marker_kind.as_deref() == Some("touying-slide-wrapper") {
            found = true;
            ControlFlow::Break(())
        } else {
            ControlFlow::Continue(())
        }
    });
    found
}

fn ranges_overlap(left: &Range<usize>, right: &Range<usize>) -> bool {
    left.start < right.end && right.start < left.end
}
