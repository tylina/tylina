use std::ops::Range;

use typst::{
    World,
    comemo::Track,
    engine::{Route, Sink, Traced},
    foundations::Value,
    syntax::{LinkedNode, Side, Source, SyntaxKind},
};

use crate::{
    document::document_target_source_range,
    rendered::{SemanticContentFingerprint, semantic_content_fingerprint},
    source::normalize_source_range,
};

pub(crate) fn traced_content_fingerprints_for_source_range(
    world: &dyn World,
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
        let node_range = document_target_source_range(&node);
        if node.kind() == SyntaxKind::FuncCall && node_range == selection {
            let fingerprints = trace_call_fingerprints(world, source, &node);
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

// An eager call in the main module has finished evaluating before layout starts.
// Tracing it only needs Typst evaluation. Calls in closures/context can execute
// during layout and still use the complete compiler trace.
fn trace_call_fingerprints(
    world: &dyn World,
    source: &Source,
    node: &LinkedNode<'_>,
) -> Vec<SemanticContentFingerprint> {
    let mut ancestor = node.parent();
    let mut eager = source.id() == world.main();
    while let Some(parent) = ancestor {
        if matches!(parent.kind(), SyntaxKind::Closure | SyntaxKind::Contextual) {
            eager = false;
            break;
        }
        ancestor = parent.parent();
    }
    let values = if eager {
        let traced = Traced::new(node.span());
        let mut sink = Sink::new();
        let _ = typst_eval::eval(
            world.track(),
            world.library(),
            traced.track(),
            sink.track_mut(),
            Route::default().track(),
            source,
        );
        sink.values()
    } else {
        typst::trace::<typst_layout::PagedDocument>(world, node.span())
    };
    values
        .into_iter()
        .filter_map(|(value, _)| match value {
            Value::Content(content) => Some(semantic_content_fingerprint(&content)),
            _ => None,
        })
        .filter(|fingerprint| !fingerprint.is_empty())
        .collect()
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
                let range = document_target_source_range(&node);
                for fingerprint in trace_call_fingerprints(world, source, &node) {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{MemoryWorkspace, TinymistSourceMapper};

    #[test]
    fn eager_and_deferred_call_traces_match_full_typst_compilation() {
        for text in [
            "#let card(body) = box(body)\n#card[Body]\n#grid(columns: 2, [A], [B])",
            "#let item(n) = [#text(str(n))]\n#for n in range(3) { item(n) }",
            "#context { text(str(counter(page).get().first())) }",
            "#let item() = text(str(counter(page).get().first()))\n#context item()\n#pagebreak()\n#context item()",
            "#show strong: it => block(it.body)\n#strong[Body]",
        ] {
            let snapshot = TinymistSourceMapper::compile(
                MemoryWorkspace::new("/workspace", "/workspace/main.typ")
                    .with_file("/workspace/main.typ", text),
            )
            .unwrap();
            let world = snapshot.artifact.world();
            let source = world.source(world.main()).unwrap();
            fn verify(world: &dyn World, source: &Source, node: LinkedNode<'_>) {
                if node.kind() == SyntaxKind::FuncCall {
                    let actual = trace_call_fingerprints(world, source, &node);
                    let expected = typst::trace::<typst_layout::PagedDocument>(world, node.span())
                        .into_iter()
                        .filter_map(|(value, _)| match value {
                            Value::Content(content) => Some(semantic_content_fingerprint(&content)),
                            _ => None,
                        })
                        .filter(|fingerprint| !fingerprint.is_empty())
                        .collect::<Vec<_>>();
                    assert_eq!(actual, expected, "trace differs at {:?}", node.range());
                }
                for child in node.children() {
                    verify(world, source, child);
                }
            }
            verify(world, &source, LinkedNode::new(source.root()));
        }
    }
}
