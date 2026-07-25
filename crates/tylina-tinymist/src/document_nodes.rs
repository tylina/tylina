use std::ops::Range;

use typst::syntax::{LinkedNode, Source, SyntaxKind, ast};

use crate::{DocumentNode, DocumentNodeKind, SourceMappingError, source::position_for_offset};

mod actions;
mod arguments;
mod capabilities;
mod edits;

pub use actions::{
    prepare_document_node_duplicate, prepare_document_node_hierarchy_change,
    prepare_document_node_move,
};
pub(crate) use capabilities::document_node_action_capabilities;

const PREVIEW_CHARACTER_LIMIT: usize = 72;

#[derive(Clone)]
struct BuiltNode {
    id: String,
    parent_id: Option<String>,
    move_scope: String,
    kind: DocumentNodeKind,
    range: Range<usize>,
    movable: bool,
    duplicable: bool,
    insertable_below: bool,
    container_kind: NodeContainerKind,
    content_range: Option<Range<usize>>,
    children: Vec<BuiltNode>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum NodeContainerKind {
    Root,
    Content,
    ListBody,
    ParenthesizedArguments,
    ContentArguments,
}

struct NodeCandidate<'a> {
    kind: DocumentNodeKind,
    range: Range<usize>,
    roots: Vec<LinkedNode<'a>>,
}

#[derive(Clone)]
pub(crate) struct SemanticDocumentNodeRange {
    pub(crate) kind: DocumentNodeKind,
    pub(crate) range: Range<usize>,
}

struct NodeTreeBuilder<'a> {
    source: &'a Source,
    file_path: &'a str,
    source_revision: usize,
    root_identity: String,
}

pub fn document_nodes(
    source_text: &str,
    file_path: &str,
    source_revision: usize,
) -> Result<Vec<DocumentNode>, SourceMappingError> {
    document_nodes_with_semantics(source_text, file_path, source_revision, &[])
}

pub(crate) fn document_nodes_with_semantics(
    source_text: &str,
    file_path: &str,
    source_revision: usize,
    semantic_ranges: &[SemanticDocumentNodeRange],
) -> Result<Vec<DocumentNode>, SourceMappingError> {
    let parsed = Source::detached(source_text);
    let (builder, nodes) =
        build_document_nodes(&parsed, file_path, source_revision, semantic_ranges)?;
    nodes.iter().map(|node| builder.public_node(node)).collect()
}

fn build_document_nodes<'a>(
    source: &'a Source,
    file_path: &'a str,
    source_revision: usize,
    semantic_ranges: &[SemanticDocumentNodeRange],
) -> Result<(NodeTreeBuilder<'a>, Vec<BuiltNode>), SourceMappingError> {
    let root = LinkedNode::new(source.root());
    let builder = NodeTreeBuilder {
        source,
        file_path,
        source_revision,
        root_identity: document_tree_identity(file_path, source_revision),
    };
    let mut nodes = builder.build_markup_nodes(
        &root,
        None,
        &builder.root_identity,
        &builder.root_identity,
        NodeContainerKind::Root,
    )?;
    apply_semantic_ranges(&mut nodes, semantic_ranges);
    Ok((builder, nodes))
}

fn find_exact_node<'a>(nodes: &'a [BuiltNode], range: &Range<usize>) -> Option<&'a BuiltNode> {
    for node in nodes {
        if node.range == *range {
            return Some(node);
        }
        if range_contains(&node.range, range) {
            if let Some(found) = find_exact_node(&node.children, range) {
                return Some(found);
            }
        }
    }
    None
}

pub(crate) fn projected_document_node_ranges(
    source: &Source,
    file_path: &str,
) -> Result<Vec<(Range<usize>, DocumentNodeKind)>, SourceMappingError> {
    let (_, nodes) = build_document_nodes(source, file_path, 0, &[])?;
    let mut ranges = Vec::new();
    collect_projected_node_ranges(&nodes, &mut ranges);
    Ok(ranges)
}

fn collect_projected_node_ranges(
    nodes: &[BuiltNode],
    ranges: &mut Vec<(Range<usize>, DocumentNodeKind)>,
) {
    for node in nodes {
        ranges.push((node.range.clone(), node.kind));
        collect_projected_node_ranges(&node.children, ranges);
    }
}

impl<'a> NodeTreeBuilder<'a> {
    fn build_markup_nodes(
        &self,
        markup: &LinkedNode<'a>,
        parent_id: Option<&str>,
        move_scope: &str,
        tree_path: &str,
        container_kind: NodeContainerKind,
    ) -> Result<Vec<BuiltNode>, SourceMappingError> {
        let candidates = collect_markup_candidates(markup);
        let mut nodes = Vec::with_capacity(candidates.len());
        for (index, candidate) in candidates.into_iter().enumerate() {
            let id = format!(
                "{tree_path}.{index}:{}-{}",
                candidate.range.start, candidate.range.end
            );
            let children = self.build_candidate_children(&candidate, &id, &id)?;
            nodes.push(BuiltNode {
                id,
                parent_id: parent_id.map(str::to_owned),
                move_scope: move_scope.to_owned(),
                kind: candidate.kind,
                range: candidate.range,
                movable: true,
                duplicable: true,
                insertable_below: true,
                container_kind,
                content_range: None,
                children,
            });
        }
        Ok(nodes)
    }

    fn build_candidate_children(
        &self,
        candidate: &NodeCandidate<'a>,
        parent_id: &str,
        tree_path: &str,
    ) -> Result<Vec<BuiltNode>, SourceMappingError> {
        let mut children = Vec::new();
        if matches!(
            candidate.kind,
            DocumentNodeKind::BulletItem
                | DocumentNodeKind::NumberedItem
                | DocumentNodeKind::TermItem
        ) {
            let mut body_index = 0;
            for root in &candidate.roots {
                for child in root.children() {
                    if child.kind() != SyntaxKind::Markup {
                        continue;
                    }
                    let scope = format!("{parent_id}:body:{body_index}");
                    let path = format!("{tree_path}.body{body_index}");
                    children.extend(self.build_markup_nodes(
                        &child,
                        Some(parent_id),
                        &scope,
                        &path,
                        NodeContainerKind::ListBody,
                    )?);
                    body_index += 1;
                }
            }
            return Ok(children);
        }

        children.extend(arguments::build_structural_children(
            self,
            &candidate.roots,
            parent_id,
            tree_path,
        )?);
        Ok(children)
    }

    fn public_node(&self, node: &BuiltNode) -> Result<DocumentNode, SourceMappingError> {
        let start = position_for_offset(self.source, self.file_path, node.range.start)?;
        let end = position_for_offset(self.source, self.file_path, node.range.end)?;
        Ok(DocumentNode {
            id: node.id.clone(),
            source_revision: self.source_revision,
            parent_id: node.parent_id.clone(),
            move_scope: node.move_scope.clone(),
            kind: node.kind,
            preview: source_preview(self.source.text(), &node.range),
            range: crate::SourceRange {
                file_path: self.file_path.to_owned(),
                start,
                end,
            },
            movable: node.movable,
            duplicable: node.duplicable,
            insertable_below: node.insertable_below,
            children: node
                .children
                .iter()
                .map(|child| self.public_node(child))
                .collect::<Result<_, _>>()?,
        })
    }
}

fn document_tree_identity(file_path: &str, source_revision: usize) -> String {
    format!(
        "revision:{source_revision}:file:{}:{file_path}:root",
        file_path.len()
    )
}

fn apply_semantic_ranges(
    nodes: &mut Vec<BuiltNode>,
    semantic_ranges: &[SemanticDocumentNodeRange],
) {
    let mut ranges = semantic_ranges.to_vec();
    ranges.sort_by_key(|semantic| {
        (
            std::cmp::Reverse(semantic.range.end.saturating_sub(semantic.range.start)),
            semantic_kind_priority(semantic.kind),
            semantic.range.start,
        )
    });
    for semantic in &ranges {
        if classify_exact_semantic_node(nodes, semantic) {
            continue;
        }
        insert_nested_semantic_node(nodes, semantic);
    }
}

fn classify_exact_semantic_node(
    nodes: &mut [BuiltNode],
    semantic: &SemanticDocumentNodeRange,
) -> bool {
    for node in nodes {
        if node.range == semantic.range {
            if node.kind != DocumentNodeKind::Figure || semantic.kind == DocumentNodeKind::Figure {
                node.kind = semantic.kind;
            }
            return true;
        }
        if range_strictly_contains(&node.range, &semantic.range)
            && classify_exact_semantic_node(&mut node.children, semantic)
        {
            return true;
        }
    }
    false
}

fn insert_nested_semantic_node(
    nodes: &mut Vec<BuiltNode>,
    semantic: &SemanticDocumentNodeRange,
) -> bool {
    for node in nodes {
        if !range_strictly_contains(&node.range, &semantic.range) {
            continue;
        }
        if insert_nested_semantic_node(&mut node.children, semantic) {
            return true;
        }

        let id = format!(
            "{}:semantic:{}:{}-{}",
            node.id,
            semantic_kind_id(semantic.kind),
            semantic.range.start,
            semantic.range.end
        );
        let mut semantic_children = Vec::new();
        let mut siblings = Vec::new();
        for mut child in node.children.drain(..) {
            if range_contains(&semantic.range, &child.range) {
                child.parent_id = Some(id.clone());
                child.move_scope = id.clone();
                semantic_children.push(child);
            } else {
                siblings.push(child);
            }
        }
        siblings.push(BuiltNode {
            id,
            parent_id: Some(node.id.clone()),
            move_scope: node.id.clone(),
            kind: semantic.kind,
            range: semantic.range.clone(),
            movable: false,
            duplicable: false,
            insertable_below: false,
            container_kind: node.container_kind,
            content_range: None,
            children: semantic_children,
        });
        siblings.sort_by_key(|child| (child.range.start, child.range.end));
        node.children = siblings;
        return true;
    }
    false
}

fn range_contains(outer: &Range<usize>, inner: &Range<usize>) -> bool {
    outer.start <= inner.start && inner.end <= outer.end
}

fn range_strictly_contains(outer: &Range<usize>, inner: &Range<usize>) -> bool {
    outer != inner && range_contains(outer, inner)
}

fn semantic_kind_priority(kind: DocumentNodeKind) -> usize {
    match kind {
        DocumentNodeKind::Figure => 0,
        DocumentNodeKind::Table => 1,
        _ => 2,
    }
}

fn semantic_kind_id(kind: DocumentNodeKind) -> &'static str {
    match kind {
        DocumentNodeKind::Figure => "figure",
        DocumentNodeKind::Table => "table",
        _ => "element",
    }
}

fn collect_markup_candidates<'a>(markup: &LinkedNode<'a>) -> Vec<NodeCandidate<'a>> {
    let mut candidates = Vec::new();
    let mut pending = Vec::new();

    for child in markup.children() {
        if child.kind() == SyntaxKind::Parbreak {
            flush_pending(&mut candidates, &mut pending);
            continue;
        }
        let Some(kind) = standalone_kind(&child) else {
            pending.push(child);
            continue;
        };

        let leading_hash = pending
            .last()
            .filter(|candidate| {
                candidate.kind() == SyntaxKind::Hash && candidate.range().end == child.range().start
            })
            .cloned();
        if leading_hash.is_some() {
            pending.pop();
        }
        flush_pending(&mut candidates, &mut pending);
        let start = leading_hash
            .as_ref()
            .map_or(child.range().start, |hash| hash.range().start);
        candidates.push(NodeCandidate {
            kind,
            range: start..child.range().end,
            roots: vec![child],
        });
    }
    flush_pending(&mut candidates, &mut pending);
    candidates
}

fn flush_pending<'a>(candidates: &mut Vec<NodeCandidate<'a>>, pending: &mut Vec<LinkedNode<'a>>) {
    let Some(first) = pending.iter().position(|node| !is_edge_trivia(node.kind())) else {
        pending.clear();
        return;
    };
    let last = pending
        .iter()
        .rposition(|node| !is_edge_trivia(node.kind()))
        .unwrap_or(first);
    let roots = pending[first..=last].to_vec();
    let kind = pending_kind(&roots);
    candidates.push(NodeCandidate {
        kind,
        range: roots[0].range().start..roots.last().unwrap().range().end,
        roots,
    });
    pending.clear();
}

fn is_edge_trivia(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        SyntaxKind::Space | SyntaxKind::Parbreak | SyntaxKind::End
    )
}

fn standalone_kind(node: &LinkedNode) -> Option<DocumentNodeKind> {
    Some(match node.kind() {
        SyntaxKind::Heading => DocumentNodeKind::Heading,
        SyntaxKind::ListItem => DocumentNodeKind::BulletItem,
        SyntaxKind::EnumItem => DocumentNodeKind::NumberedItem,
        SyntaxKind::TermItem => DocumentNodeKind::TermItem,
        SyntaxKind::Equation
            if node
                .get()
                .cast::<ast::Equation>()
                .is_some_and(|eq| eq.block()) =>
        {
            DocumentNodeKind::Equation
        }
        SyntaxKind::Raw if node.get().cast::<ast::Raw>().is_some_and(|raw| raw.block()) => {
            DocumentNodeKind::Raw
        }
        SyntaxKind::LetBinding => DocumentNodeKind::Binding,
        SyntaxKind::SetRule | SyntaxKind::ShowRule => DocumentNodeKind::Rule,
        SyntaxKind::ModuleImport => DocumentNodeKind::Import,
        SyntaxKind::ModuleInclude => DocumentNodeKind::Include,
        SyntaxKind::LineComment | SyntaxKind::BlockComment | SyntaxKind::Shebang => {
            DocumentNodeKind::Comment
        }
        SyntaxKind::Error => DocumentNodeKind::Error,
        _ => return None,
    })
}

fn pending_kind(roots: &[LinkedNode]) -> DocumentNodeKind {
    if roots.iter().any(|node| contains_error(node)) {
        return DocumentNodeKind::Error;
    }
    let significant = roots
        .iter()
        .filter(|node| !node.kind().is_trivia())
        .collect::<Vec<_>>();
    if significant.len() == 2 && significant[0].kind() == SyntaxKind::Hash {
        return DocumentNodeKind::Code;
    }
    DocumentNodeKind::Paragraph
}

fn contains_error(node: &LinkedNode) -> bool {
    node.kind() == SyntaxKind::Error || node.children().any(|child| contains_error(&child))
}

fn source_preview(source: &str, range: &Range<usize>) -> String {
    let normalized = source
        .get(range.clone())
        .unwrap_or_default()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let mut characters = normalized.chars();
    let preview = characters
        .by_ref()
        .take(PREVIEW_CHARACTER_LIMIT)
        .collect::<String>();
    if characters.next().is_some() {
        format!("{preview}…")
    } else {
        preview
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        DocumentNodeHierarchyDirection, DocumentNodeKind, DocumentNodeMovePosition,
        SourceCommandPlan,
    };

    const FILE_PATH: &str = "/workspace/main.typ";
    const SOURCE_REVISION: usize = 7;

    #[test]
    fn projects_ast_blocks_without_losing_source_ranges() {
        let source =
            "#let answer = 42\n\n= Heading\n\nA paragraph with *markup*.\n\n#figure([Body])\n";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();

        assert_eq!(
            nodes.iter().map(|node| node.kind).collect::<Vec<_>>(),
            vec![
                DocumentNodeKind::Binding,
                DocumentNodeKind::Heading,
                DocumentNodeKind::Paragraph,
                DocumentNodeKind::Code,
            ]
        );
        assert_eq!(
            nodes
                .iter()
                .map(|node| &source[node.range.start.offset..node.range.end.offset])
                .collect::<Vec<_>>(),
            vec![
                "#let answer = 42",
                "= Heading",
                "A paragraph with *markup*.",
                "#figure([Body])",
            ]
        );
        assert!(nodes.iter().all(|node| node.range.file_path == FILE_PATH));
        assert!(
            nodes
                .iter()
                .all(|node| node.source_revision == SOURCE_REVISION)
        );
        assert_eq!(nodes[3].children.len(), 1);
        assert_eq!(nodes[3].children[0].kind, DocumentNodeKind::Content);
        assert_eq!(nodes[3].children[0].children[0].preview, "Body");
    }

    #[test]
    fn classifies_supported_ast_block_kinds() {
        let source = r#"#import "lib.typ": item

#include "chapter.typ"

#set text(size: 12pt)

#show heading: emph

- Bullet

+ Numbered

/ Term: Meaning

$ x + y $

```typ
raw
```

// note
"#;
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();

        assert_eq!(
            nodes.iter().map(|node| node.kind).collect::<Vec<_>>(),
            vec![
                DocumentNodeKind::Import,
                DocumentNodeKind::Include,
                DocumentNodeKind::Rule,
                DocumentNodeKind::Rule,
                DocumentNodeKind::BulletItem,
                DocumentNodeKind::NumberedItem,
                DocumentNodeKind::TermItem,
                DocumentNodeKind::Equation,
                DocumentNodeKind::Raw,
                DocumentNodeKind::Comment,
            ]
        );
    }

    #[test]
    fn keeps_parser_errors_as_selectable_nodes() {
        let source = "Before\n\n#(\n";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
        assert_eq!(nodes.len(), 2);
        assert_eq!(nodes[1].kind, DocumentNodeKind::Error);
        assert_eq!(
            &source[nodes[1].range.start.offset..nodes[1].range.end.offset],
            "#("
        );
    }

    #[test]
    fn reorders_sibling_nodes_as_one_source_plan() {
        let source = "= One\n\nAlpha\n\n= Two\n";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
        let plan = prepare_document_node_move(
            source,
            FILE_PATH,
            SOURCE_REVISION,
            &nodes[0].id,
            &nodes[2].id,
            DocumentNodeMovePosition::After,
        )
        .unwrap()
        .unwrap();
        let moved = apply_plan(source, &plan);

        assert_eq!(moved, "Alpha\n\n= Two\n\n= One\n");
        assert_eq!(
            &moved[plan.selection_start_offset..plan.selection_end_offset],
            "= One"
        );
    }

    #[test]
    fn duplicates_a_node_below_with_the_sibling_separator_and_new_selection() {
        let source = "= One\n\nAlpha\n\n= Two";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
        let plan =
            prepare_document_node_duplicate(source, FILE_PATH, SOURCE_REVISION, &nodes[0].id)
                .unwrap()
                .unwrap();
        let duplicated = apply_plan(source, &plan);

        assert_eq!(duplicated, "= One\n\n= One\n\nAlpha\n\n= Two");
        assert_eq!(
            &duplicated[plan.selection_start_offset..plan.selection_end_offset],
            "= One"
        );
    }

    #[test]
    fn duplicates_list_items_and_nested_content_in_the_same_syntax_container() {
        let list_source = "- One\n- Two";
        let list_nodes = document_nodes(list_source, FILE_PATH, SOURCE_REVISION).unwrap();
        let list_plan = prepare_document_node_duplicate(
            list_source,
            FILE_PATH,
            SOURCE_REVISION,
            &list_nodes[0].id,
        )
        .unwrap()
        .unwrap();
        assert_eq!(apply_plan(list_source, &list_plan), "- One\n- One\n- Two");

        let content_source = "#box[One\n\nTwo]";
        let content_nodes = document_nodes(content_source, FILE_PATH, SOURCE_REVISION).unwrap();
        let children = &content_nodes[0].children[0].children;
        let content_plan = prepare_document_node_duplicate(
            content_source,
            FILE_PATH,
            SOURCE_REVISION,
            &children[1].id,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            apply_plan(content_source, &content_plan),
            "#box[One\n\nTwo\n\nTwo]"
        );
    }

    #[test]
    fn rejects_stale_duplicate_identity_and_an_ambiguous_single_list_body_child() {
        let source = "One\n\nTwo";
        let stale_nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION - 1).unwrap();
        assert!(
            prepare_document_node_duplicate(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &stale_nodes[0].id,
            )
            .unwrap()
            .is_none()
        );

        let list_source = "- only";
        let list_nodes = document_nodes(list_source, FILE_PATH, SOURCE_REVISION).unwrap();
        let body = &list_nodes[0].children[0];
        assert!(
            prepare_document_node_duplicate(list_source, FILE_PATH, SOURCE_REVISION, &body.id,)
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn refuses_moves_across_syntax_containers() {
        let source = "#box[One\n\nTwo]\n\nOutside";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
        let nested = &nodes[0].children[0].children[0];
        let outside = &nodes[1];
        assert!(
            prepare_document_node_move(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &nested.id,
                &outside.id,
                DocumentNodeMovePosition::After,
            )
            .unwrap()
            .is_none()
        );
    }

    #[test]
    fn moves_a_block_into_a_provider_content_container() {
        for source in ["Outside\n\n#box[Inside]", "#box[Inside]\n\nOutside"] {
            let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
            let outside = nodes.iter().find(|node| node.preview == "Outside").unwrap();
            let container = nodes
                .iter()
                .find_map(|node| {
                    node.children
                        .iter()
                        .find(|child| child.kind == DocumentNodeKind::Content)
                })
                .unwrap();
            let plan = prepare_document_node_move(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &outside.id,
                &container.id,
                DocumentNodeMovePosition::Inside,
            )
            .unwrap()
            .unwrap();
            let moved = apply_plan(source, &plan);

            assert_eq!(moved, "#box[Inside\n\nOutside]");
            assert_eq!(
                &moved[plan.selection_start_offset..plan.selection_end_offset],
                "Outside"
            );
        }

        let empty_source = "Outside\n\n#box[]";
        let nodes = document_nodes(empty_source, FILE_PATH, SOURCE_REVISION).unwrap();
        let container = &nodes[1].children[0];
        let plan = prepare_document_node_move(
            empty_source,
            FILE_PATH,
            SOURCE_REVISION,
            &nodes[0].id,
            &container.id,
            DocumentNodeMovePosition::Inside,
        )
        .unwrap()
        .unwrap();
        assert_eq!(apply_plan(empty_source, &plan), "#box[Outside]");
    }

    #[test]
    fn rejects_ambiguous_content_reparenting() {
        let source = "- Item\n\n#box[Inside]";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
        let container = &nodes[1].children[0];
        assert!(
            prepare_document_node_move(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &nodes[0].id,
                &container.id,
                DocumentNodeMovePosition::Inside,
            )
            .unwrap()
            .is_none()
        );
        assert!(
            prepare_document_node_move(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &nodes[1].id,
                &container.id,
                DocumentNodeMovePosition::Inside,
            )
            .unwrap()
            .is_none()
        );
    }

    #[test]
    fn reorders_nested_siblings_without_rewriting_the_outer_container() {
        let source = "#box[One\n\nTwo]\n\nOutside";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
        let content_children = &nodes[0].children[0].children;
        let plan = prepare_document_node_move(
            source,
            FILE_PATH,
            SOURCE_REVISION,
            &content_children[0].id,
            &content_children[1].id,
            DocumentNodeMovePosition::After,
        )
        .unwrap()
        .unwrap();
        let moved = apply_plan(source, &plan);

        assert_eq!(moved, "#box[Two\n\nOne]\n\nOutside");
        assert_eq!(
            &moved[plan.selection_start_offset..plan.selection_end_offset],
            "One"
        );
    }

    #[test]
    fn indents_a_list_node_below_its_previous_provider_sibling() {
        let source = "- Parent\n- Child\n- Tail";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
        let plan = prepare_document_node_hierarchy_change(
            source,
            FILE_PATH,
            SOURCE_REVISION,
            &nodes[1].id,
            DocumentNodeHierarchyDirection::Indent,
        )
        .unwrap()
        .unwrap();
        let indented = apply_plan(source, &plan);

        assert_eq!(indented, "- Parent\n  - Child\n- Tail");
        assert_eq!(
            &indented[plan.selection_start_offset..plan.selection_end_offset],
            "  - Child"
        );
    }

    #[test]
    fn outdents_a_nested_list_node_with_its_subtree() {
        let source = "- Parent\n  - Child\n    - Grandchild\n- Tail";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
        let child = nodes[0]
            .children
            .iter()
            .find(|node| node.kind == DocumentNodeKind::BulletItem)
            .unwrap();
        let plan = prepare_document_node_hierarchy_change(
            source,
            FILE_PATH,
            SOURCE_REVISION,
            &child.id,
            DocumentNodeHierarchyDirection::Outdent,
        )
        .unwrap()
        .unwrap();
        let outdented = apply_plan(source, &plan);

        assert_eq!(outdented, "- Parent\n- Child\n  - Grandchild\n- Tail");
        assert_eq!(
            &outdented[plan.selection_start_offset..plan.selection_end_offset],
            "- Child\n  - Grandchild"
        );
    }

    #[test]
    fn rejects_invalid_or_stale_node_hierarchy_changes() {
        let source = "Paragraph\n\n- First\n- Second";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
        let list_nodes = &nodes[1..];

        assert!(
            prepare_document_node_hierarchy_change(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &nodes[0].id,
                DocumentNodeHierarchyDirection::Indent,
            )
            .unwrap()
            .is_none()
        );
        assert!(
            prepare_document_node_hierarchy_change(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &list_nodes[0].id,
                DocumentNodeHierarchyDirection::Indent,
            )
            .unwrap()
            .is_none()
        );
        assert!(
            prepare_document_node_hierarchy_change(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &list_nodes[1].id,
                DocumentNodeHierarchyDirection::Outdent,
            )
            .unwrap()
            .is_none()
        );
        let stale = document_nodes(source, FILE_PATH, SOURCE_REVISION - 1).unwrap();
        assert!(
            prepare_document_node_hierarchy_change(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &stale[2].id,
                DocumentNodeHierarchyDirection::Indent,
            )
            .unwrap()
            .is_none()
        );
    }

    #[test]
    fn binds_node_identity_to_file_and_source_revision() {
        let source = "One\n\nTwo";
        let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
        let other_file_nodes =
            document_nodes(source, "/workspace/chapter.typ", SOURCE_REVISION).unwrap();
        let stale_nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION - 1).unwrap();

        assert_ne!(nodes[0].id, other_file_nodes[0].id);
        assert_ne!(nodes[0].move_scope, other_file_nodes[0].move_scope);
        assert_ne!(nodes[0].id, stale_nodes[0].id);
        assert_ne!(nodes[0].move_scope, stale_nodes[0].move_scope);
        assert!(
            prepare_document_node_move(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &other_file_nodes[0].id,
                &other_file_nodes[1].id,
                DocumentNodeMovePosition::After,
            )
            .unwrap()
            .is_none()
        );
        assert!(
            prepare_document_node_move(
                source,
                FILE_PATH,
                SOURCE_REVISION,
                &stale_nodes[0].id,
                &stale_nodes[1].id,
                DocumentNodeMovePosition::After,
            )
            .unwrap()
            .is_none()
        );
    }

    #[test]
    fn nests_provider_semantic_elements_inside_the_ast_tree() {
        let source = "#panel(grid(columns: 1, [Cell]))";
        let table_start = source.find("grid").unwrap();
        let nodes = document_nodes_with_semantics(
            source,
            FILE_PATH,
            SOURCE_REVISION,
            &[
                SemanticDocumentNodeRange {
                    kind: DocumentNodeKind::Figure,
                    range: 0..source.len(),
                },
                SemanticDocumentNodeRange {
                    kind: DocumentNodeKind::Table,
                    range: table_start..source.len() - 1,
                },
            ],
        )
        .unwrap();

        assert_eq!(nodes[0].kind, DocumentNodeKind::Figure);
        let table = nodes[0]
            .children
            .iter()
            .find(|node| node.kind == DocumentNodeKind::Table)
            .unwrap();
        assert!(!table.movable);
        assert_eq!(table.parent_id.as_deref(), Some(nodes[0].id.as_str()));
        assert!(
            table
                .children
                .iter()
                .all(|child| child.parent_id.as_deref() == Some(table.id.as_str()))
        );
    }

    fn apply_plan(source: &str, plan: &SourceCommandPlan) -> String {
        let mut result = source.to_owned();
        for edit in plan.edits.iter().rev() {
            result.replace_range(edit.start_offset..edit.end_offset, &edit.replacement);
        }
        result
    }
}
