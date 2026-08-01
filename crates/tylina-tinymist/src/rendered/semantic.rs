use std::ops::Range;

use typst::{
    World,
    foundations::Value,
    syntax::{LinkedNode, Side, Source, SyntaxKind},
};

use crate::{
    rendered::{SemanticContentFingerprint, semantic_content_fingerprint},
    source::{normalize_source_range, source_range_with_leading_code_marker},
};

pub(crate) fn traced_content_fingerprints_for_source_range<W: World>(
    world: &W,
    source: &Source,
    start_offset: usize,
    end_offset: usize,
) -> Option<Vec<SemanticContentFingerprint>> {
    let selection = normalize_source_range(start_offset, end_offset, source.text().len());
    if selection.start == selection.end {
        return None;
    }

    let root = LinkedNode::new(source.root());
    let probe = selection.start.saturating_add(1).min(selection.end);
    let mut node = root
        .leaf_at(probe, Side::After)
        .or_else(|| root.leaf_at(probe, Side::Before))?;

    loop {
        let node_range = source_range_with_leading_code_marker(source.text(), node.range());
        if node.kind() == SyntaxKind::FuncCall && node_range == selection {
            let fingerprints = typst::trace::<typst_layout::PagedDocument>(world, node.span())
                .into_iter()
                .filter_map(|(value, _)| match value {
                    Value::Content(content) => Some(semantic_content_fingerprint(&content)),
                    _ => None,
                })
                .filter(|fingerprint| !fingerprint.is_empty())
                .collect::<Vec<_>>();
            let mut unique = Vec::new();
            for fingerprint in fingerprints {
                if !unique.contains(&fingerprint) {
                    unique.push(fingerprint);
                }
            }
            return Some(unique);
        }

        node = node.parent().cloned()?;
    }
}

#[derive(Debug)]
pub(crate) struct SemanticSourceIndex {
    entries: Vec<(SemanticContentFingerprint, Range<usize>)>,
}

impl SemanticSourceIndex {
    pub(crate) fn new<W: World>(world: &W, source: &Source) -> Self {
        fn visit<W: World>(
            world: &W,
            source: &Source,
            node: LinkedNode<'_>,
            entries: &mut Vec<(SemanticContentFingerprint, Range<usize>)>,
        ) {
            if node.kind() == SyntaxKind::FuncCall {
                let range = source_range_with_leading_code_marker(source.text(), node.range());
                for fingerprint in typst::trace::<typst_layout::PagedDocument>(world, node.span())
                    .into_iter()
                    .filter_map(|(value, _)| match value {
                        Value::Content(content) => Some(semantic_content_fingerprint(&content)),
                        _ => None,
                    })
                    .filter(|fingerprint| !fingerprint.is_empty())
                {
                    entries.push((fingerprint, range.clone()));
                }
            }

            for child in node.children() {
                visit(world, source, child, entries);
            }
        }

        let mut entries = Vec::new();
        visit(world, source, LinkedNode::new(source.root()), &mut entries);
        entries.sort_by_key(|(_, range)| (range.start, range.end));
        entries.dedup();
        Self { entries }
    }

    pub(crate) fn source_range_matches_for(
        &self,
        target: &SemanticContentFingerprint,
    ) -> Vec<(usize, Range<usize>)> {
        let matches = self
            .entries
            .iter()
            .filter_map(|(fingerprint, range)| {
                fingerprint
                    .match_distance(target)
                    .map(|distance| (distance, range.clone()))
            })
            .collect::<Vec<_>>();
        let Some(best_distance) = matches.iter().map(|(distance, _)| *distance).min() else {
            return Vec::new();
        };
        let mut matches = matches
            .into_iter()
            .filter(|(distance, _)| *distance == best_distance)
            .collect::<Vec<_>>();
        matches.sort_by_key(|(distance, range)| (*distance, range.start, range.end));
        matches.dedup();
        let all_matches = matches.clone();
        matches.retain(|candidate| {
            !all_matches.iter().any(|other| {
                other != candidate
                    && candidate.1 != other.1
                    && candidate.1.start <= other.1.start
                    && other.1.end <= candidate.1.end
            })
        });
        matches
    }

    pub(crate) fn exact_source_ranges_for(
        &self,
        target: &SemanticContentFingerprint,
    ) -> Vec<Range<usize>> {
        let mut ranges = self
            .entries
            .iter()
            .filter_map(|(fingerprint, range)| (fingerprint == target).then_some(range.clone()))
            .collect::<Vec<_>>();
        ranges.sort_by_key(|range| (range.start, range.end));
        ranges.dedup();
        let all_ranges = ranges.clone();
        ranges.retain(|candidate| {
            !all_ranges.iter().any(|other| {
                other != candidate && candidate.start <= other.start && other.end <= candidate.end
            })
        });
        ranges
    }
}
