use std::{
    collections::{HashMap, HashSet},
    ops::Range,
};

use typst::syntax::{LinkedNode, Source, SyntaxKind, ast, ast::AstNode};

use crate::{
    DocumentNodeKind, DocumentReuseItem, SourceCommandEdit, SourceCommandPlan, SourceMappingError,
    document::{
        document_reusable_call_source_range, document_target_source_range,
        source_without_attached_label_definitions,
    },
    document_nodes::projected_document_node_ranges,
    source::position_for_offset,
    source_edit::prepare_source_edit,
};

const SUMMARY_CHARACTER_LIMIT: usize = 92;

#[derive(Clone)]
struct ReuseCandidate {
    callee: String,
    summary: String,
    source: String,
    range: Range<usize>,
}

pub fn document_reuse_items(
    source_text: &str,
    file_path: &str,
    source_revision: usize,
) -> Result<Vec<DocumentReuseItem>, SourceMappingError> {
    let source = Source::detached(source_text);
    let projected_ranges = projected_document_node_ranges(&source, file_path)?
        .into_iter()
        .filter_map(|(range, kind)| is_standalone_reuse_node(kind).then_some(range))
        .collect::<HashSet<_>>();
    let root = LinkedNode::new(source.root());
    let mut candidates = Vec::new();
    collect_reuse_candidates(&source, &root, &projected_ranges, &mut candidates, false);

    let mut grouped = Vec::<(ReuseCandidate, usize)>::new();
    let mut grouped_by_source = HashMap::<String, usize>::new();
    for candidate in candidates {
        if let Some(index) = grouped_by_source.get(&candidate.source).copied() {
            grouped[index].1 += 1;
            continue;
        }
        grouped_by_source.insert(candidate.source.clone(), grouped.len());
        grouped.push((candidate, 1));
    }
    grouped.sort_by(|(left, left_count), (right, right_count)| {
        right_count
            .cmp(left_count)
            .then_with(|| left.range.start.cmp(&right.range.start))
    });

    grouped
        .into_iter()
        .map(|(candidate, occurrence_count)| {
            let start = position_for_offset(&source, file_path, candidate.range.start)?;
            let end = position_for_offset(&source, file_path, candidate.range.end)?;
            Ok(DocumentReuseItem {
                id: reuse_item_identity(file_path, source_revision, &candidate.range),
                source_revision,
                callee: candidate.callee,
                summary: candidate.summary,
                range: crate::SourceRange {
                    file_path: file_path.to_owned(),
                    start,
                    end,
                },
                occurrence_count,
            })
        })
        .collect()
}

pub fn prepare_document_reuse_insertion(
    source_text: &str,
    file_path: &str,
    source_revision: usize,
    item_id: &str,
    target_source: &str,
    start_offset: usize,
    end_offset: usize,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let items = document_reuse_items(source_text, file_path, source_revision)?;
    let Some(item) = items.iter().find(|item| item.id == item_id) else {
        return Ok(None);
    };
    let source = Source::detached(source_text);
    let replacement = source_without_attached_label_definitions(
        &source,
        &(item.range.start.offset..item.range.end.offset),
    )?;
    let edit_plan = prepare_source_edit(target_source, start_offset, end_offset, &replacement)?;
    let edit_start = edit_plan.replace_start_offset.unwrap_or(start_offset);
    let edit_end = edit_plan.replace_end_offset.unwrap_or(end_offset);
    let selection = edit_start + edit_plan.replacement.len();

    Ok(Some(SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: edit_start,
            end_offset: edit_end,
            replacement: edit_plan.replacement,
        }],
        selection_start_offset: selection,
        selection_end_offset: selection,
    }))
}

fn collect_reuse_candidates(
    source: &Source,
    node: &LinkedNode,
    projected_ranges: &HashSet<Range<usize>>,
    candidates: &mut Vec<ReuseCandidate>,
    inside_invisible_owner: bool,
) {
    let inside_invisible_owner =
        inside_invisible_owner || is_intrinsically_invisible_owner(node.kind());
    if !inside_invisible_owner
        && node.kind() == SyntaxKind::FuncCall
        && let Some(candidate) = reuse_candidate(source, node, projected_ranges)
    {
        candidates.push(candidate);
    }

    for child in node.children() {
        collect_reuse_candidates(
            source,
            &child,
            projected_ranges,
            candidates,
            inside_invisible_owner,
        );
    }
}

fn reuse_candidate(
    source: &Source,
    node: &LinkedNode,
    projected_ranges: &HashSet<Range<usize>>,
) -> Option<ReuseCandidate> {
    let call = node.get().cast::<ast::FuncCall>()?;
    let range = document_reusable_call_source_range(node);
    let target_range = document_target_source_range(node);
    let arguments = call.args().items().collect::<Vec<_>>();
    let content_argument_count = arguments
        .iter()
        .filter(|argument| matches!(argument, ast::Arg::Pos(ast::Expr::ContentBlock(_))))
        .count();
    if content_argument_count < 2 && !projected_ranges.contains(&target_range) {
        return None;
    }

    let callee_node = node.find(call.callee().span())?;
    let callee = source.text().get(callee_node.range())?.to_owned();
    let call_source = source_without_attached_label_definitions(source, &range).ok()?;
    let summary = reuse_candidate_summary(source, node, &arguments)
        .unwrap_or_else(|| compact_text_preview(&call_source, SUMMARY_CHARACTER_LIMIT));
    Some(ReuseCandidate {
        callee,
        summary,
        source: call_source,
        range,
    })
}

fn is_intrinsically_invisible_owner(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        SyntaxKind::LetBinding
            | SyntaxKind::SetRule
            | SyntaxKind::ShowRule
            | SyntaxKind::ModuleImport
            | SyntaxKind::ModuleInclude
            | SyntaxKind::LineComment
            | SyntaxKind::BlockComment
    )
}

fn is_standalone_reuse_node(kind: DocumentNodeKind) -> bool {
    !matches!(
        kind,
        DocumentNodeKind::Argument
            | DocumentNodeKind::Content
            | DocumentNodeKind::Binding
            | DocumentNodeKind::Rule
            | DocumentNodeKind::Import
            | DocumentNodeKind::Include
            | DocumentNodeKind::Comment
            | DocumentNodeKind::Error
    )
}

fn reuse_item_identity(file_path: &str, source_revision: usize, range: &Range<usize>) -> String {
    format!(
        "reuse:{source_revision}:{}:{file_path}:{}-{}",
        file_path.len(),
        range.start,
        range.end,
    )
}

fn reuse_candidate_summary(
    source: &Source,
    node: &LinkedNode,
    arguments: &[ast::Arg<'_>],
) -> Option<String> {
    let mut content = Vec::new();
    let mut positional = Vec::new();
    let mut other = Vec::new();
    for argument in arguments.iter().copied() {
        let (span, summaries) = match argument {
            ast::Arg::Pos(ast::Expr::ContentBlock(block)) => (block.body().span(), &mut content),
            ast::Arg::Pos(expression) => (expression.span(), &mut positional),
            ast::Arg::Named(named) => (named.expr().span(), &mut other),
            ast::Arg::Spread(spread) => (spread.expr().span(), &mut other),
        };
        let Some(argument_node) = node.find(span) else {
            continue;
        };
        let Some(argument_source) = source.text().get(argument_node.range()) else {
            continue;
        };
        let normalized = normalize_source_text(argument_source);
        if !normalized.is_empty() {
            summaries.push(normalized);
        }
    }

    let summaries = if !content.is_empty() {
        content
    } else if !positional.is_empty() {
        positional
    } else {
        other
    };
    (!summaries.is_empty())
        .then(|| compact_text_preview(&summaries.join(" · "), SUMMARY_CHARACTER_LIMIT))
}

fn compact_text_preview(source: &str, character_limit: usize) -> String {
    let normalized = normalize_source_text(source);
    let mut characters = normalized.chars();
    let preview = characters
        .by_ref()
        .take(character_limit)
        .collect::<String>();
    if characters.next().is_some() {
        format!("{preview}…")
    } else {
        preview
    }
}

fn normalize_source_text(source: &str) -> String {
    let normalized = source.split_whitespace().collect::<Vec<_>>().join(" ");
    normalized.trim().to_owned()
}

#[cfg(test)]
mod tests {
    use super::{document_reuse_items, prepare_document_reuse_insertion};

    const FILE: &str = "/workspace/main.typ";
    const REVISION: usize = 12;

    #[test]
    fn finds_standalone_and_visual_container_calls_without_internal_noise() {
        let source = r##"#let palette = (accent: rgb("#176b91"))
#let helper(body) = block(body)
#show heading: it => helper([#emph(it.body)])

Inline #mi(`x + y`) and #strong[important] text.

#choices(-1, 0, 1, 6)

#cols[Column one][Column two]

#stack(
  chalk-card([One], [Body], accent: palette.accent),
  lesson-tag([Planar], color: palette.accent),
)
"##;

        let items = document_reuse_items(source, FILE, REVISION).unwrap();
        let callees = items
            .iter()
            .map(|item| item.callee.as_str())
            .collect::<Vec<_>>();

        assert!(callees.contains(&"choices"));
        assert!(callees.contains(&"cols"));
        assert!(callees.contains(&"stack"));
        assert!(callees.contains(&"chalk-card"));
        assert!(!callees.contains(&"rgb"));
        assert!(!callees.contains(&"helper"));
        assert!(!callees.contains(&"emph"));
        assert!(!callees.contains(&"mi"));
        assert!(!callees.contains(&"strong"));
        assert!(!callees.contains(&"lesson-tag"));
        assert_eq!(
            items
                .iter()
                .find(|item| item.callee == "choices")
                .unwrap()
                .summary,
            "-1 · 0 · 1 · 6"
        );
        assert_eq!(
            items
                .iter()
                .find(|item| item.callee == "cols")
                .unwrap()
                .summary,
            "Column one · Column two"
        );
    }

    #[test]
    fn groups_exact_repeated_examples_and_keeps_distinct_variants() {
        let source = "#choices(1, 2)\n\n#choices(1, 2)\n\n#choices(3, 4)\n";
        let items = document_reuse_items(source, FILE, REVISION).unwrap();

        assert_eq!(items.len(), 2);
        assert_eq!(items[0].summary, "1 · 2");
        assert_eq!(
            &source[items[0].range.start.offset..items[0].range.end.offset],
            "#choices(1, 2)"
        );
        assert_eq!(items[0].occurrence_count, 2);
        assert_eq!(items[1].occurrence_count, 1);
    }

    #[test]
    fn summarizes_content_bodies_without_the_call_syntax() {
        let source = "#question[Choose the prime number][2, 3, 4]\n\n#notice[答题前请填写姓名。]";
        let items = document_reuse_items(source, FILE, REVISION).unwrap();

        assert_eq!(
            items
                .iter()
                .find(|item| item.callee == "question")
                .unwrap()
                .summary,
            "Choose the prime number · 2, 3, 4"
        );
        assert_eq!(
            items
                .iter()
                .find(|item| item.callee == "notice")
                .unwrap()
                .summary,
            "答题前请填写姓名。"
        );
    }

    #[test]
    fn omits_an_attached_label_and_inserts_the_exact_provider_item() {
        let source = "#choices(1, 2) <choice:source>\n\n#theorem[Title <title:source>][Body] <thm:source>\n\nTarget";
        let items = document_reuse_items(source, FILE, REVISION).unwrap();
        let choices = items.iter().find(|item| item.callee == "choices").unwrap();
        assert_eq!(
            &source[choices.range.start.offset..choices.range.end.offset],
            "#choices(1, 2)"
        );
        let theorem = items.iter().find(|item| item.callee == "theorem").unwrap();
        assert_eq!(
            &source[theorem.range.start.offset..theorem.range.end.offset],
            "#theorem[Title <title:source>][Body]"
        );

        let target = source.find("Target").unwrap();
        let plan = prepare_document_reuse_insertion(
            source,
            FILE,
            REVISION,
            &theorem.id,
            source,
            target,
            target,
        )
        .unwrap()
        .unwrap();
        assert_eq!(plan.edits[0].replacement, "#theorem[Title][Body]");
        assert_eq!(plan.edits[0].start_offset, target);
        assert_eq!(
            plan.selection_start_offset,
            target + "#theorem[Title][Body]".len()
        );
    }

    #[test]
    fn rejects_an_item_identity_from_an_older_revision() {
        let source = "#choices(1, 2)";
        let item = document_reuse_items(source, FILE, REVISION)
            .unwrap()
            .remove(0);

        assert!(
            prepare_document_reuse_insertion(
                source,
                FILE,
                REVISION + 1,
                &item.id,
                source,
                source.len(),
                source.len(),
            )
            .unwrap()
            .is_none()
        );
    }
}
