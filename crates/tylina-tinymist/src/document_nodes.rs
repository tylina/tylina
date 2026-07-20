use std::{collections::BTreeMap, ops::Range};

use typst::syntax::{LinkedNode, Source, SyntaxKind, ast};

use crate::{
    DocumentNode, DocumentNodeKind, DocumentNodeMovePosition, SourceCommandEdit, SourceCommandPlan,
    SourceMappingError, source::position_for_offset,
};

const PREVIEW_CHARACTER_LIMIT: usize = 72;

#[derive(Clone)]
struct BuiltNode {
    id: String,
    parent_id: Option<String>,
    move_scope: String,
    kind: DocumentNodeKind,
    range: Range<usize>,
    movable: bool,
    children: Vec<BuiltNode>,
}

struct NodeCandidate<'a> {
    kind: DocumentNodeKind,
    range: Range<usize>,
    roots: Vec<LinkedNode<'a>>,
}

struct NodeTreeBuilder<'a> {
    source: &'a Source,
    file_path: &'a str,
}

pub fn document_nodes(
    source_text: &str,
    file_path: &str,
) -> Result<Vec<DocumentNode>, SourceMappingError> {
    let parsed = Source::detached(source_text);
    let root = LinkedNode::new(parsed.root());
    let builder = NodeTreeBuilder {
        source: &parsed,
        file_path,
    };
    let nodes = builder.build_markup_nodes(&root, None, "root", "root")?;
    nodes.iter().map(|node| builder.public_node(node)).collect()
}

pub fn prepare_document_node_move(
    source_text: &str,
    file_path: &str,
    node_id: &str,
    target_id: &str,
    position: DocumentNodeMovePosition,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    if node_id == target_id {
        return Ok(None);
    }
    let parsed = Source::detached(source_text);
    let root = LinkedNode::new(parsed.root());
    let builder = NodeTreeBuilder {
        source: &parsed,
        file_path,
    };
    let nodes = builder.build_markup_nodes(&root, None, "root", "root")?;
    let mut scopes = BTreeMap::<String, Vec<&BuiltNode>>::new();
    collect_move_scopes(&nodes, &mut scopes);
    let Some((_, siblings)) = scopes.iter().find(|(_, siblings)| {
        siblings.iter().any(|node| node.id == node_id)
            && siblings.iter().any(|node| node.id == target_id)
    }) else {
        return Ok(None);
    };
    let Some(from_index) = siblings.iter().position(|node| node.id == node_id) else {
        return Ok(None);
    };
    let Some(target_index) = siblings.iter().position(|node| node.id == target_id) else {
        return Ok(None);
    };
    if !siblings[from_index].movable || !siblings[target_index].movable {
        return Ok(None);
    }

    create_move_plan(source_text, siblings, from_index, target_index, position)
}

impl<'a> NodeTreeBuilder<'a> {
    fn build_markup_nodes(
        &self,
        markup: &LinkedNode<'a>,
        parent_id: Option<&str>,
        move_scope: &str,
        tree_path: &str,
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
                    )?);
                    body_index += 1;
                }
            }
            return Ok(children);
        }

        let mut content_blocks = Vec::new();
        for root in &candidate.roots {
            collect_outer_content_blocks(root, &mut content_blocks);
        }
        for (index, block) in content_blocks.into_iter().enumerate() {
            let id = format!(
                "{tree_path}.content{index}:{}-{}",
                block.range().start,
                block.range().end
            );
            let mut content_children = Vec::new();
            for markup in block
                .children()
                .filter(|child| child.kind() == SyntaxKind::Markup)
            {
                content_children.extend(self.build_markup_nodes(
                    &markup,
                    Some(&id),
                    &id,
                    &format!("{tree_path}.content{index}"),
                )?);
            }
            children.push(BuiltNode {
                id,
                parent_id: Some(parent_id.to_owned()),
                move_scope: parent_id.to_owned(),
                kind: DocumentNodeKind::Content,
                range: block.range(),
                movable: false,
                children: content_children,
            });
        }
        Ok(children)
    }

    fn public_node(&self, node: &BuiltNode) -> Result<DocumentNode, SourceMappingError> {
        let start = position_for_offset(self.source, self.file_path, node.range.start)?;
        let end = position_for_offset(self.source, self.file_path, node.range.end)?;
        Ok(DocumentNode {
            id: node.id.clone(),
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
            children: node
                .children
                .iter()
                .map(|child| self.public_node(child))
                .collect::<Result<_, _>>()?,
        })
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

fn collect_outer_content_blocks<'a>(node: &LinkedNode<'a>, blocks: &mut Vec<LinkedNode<'a>>) {
    for child in node.children() {
        if child.kind() == SyntaxKind::ContentBlock {
            blocks.push(child);
        } else {
            collect_outer_content_blocks(&child, blocks);
        }
    }
}

fn collect_move_scopes<'a>(
    nodes: &'a [BuiltNode],
    scopes: &mut BTreeMap<String, Vec<&'a BuiltNode>>,
) {
    for node in nodes {
        scopes
            .entry(node.move_scope.clone())
            .or_default()
            .push(node);
        collect_move_scopes(&node.children, scopes);
    }
    for siblings in scopes.values_mut() {
        siblings.sort_by_key(|node| node.range.start);
    }
}

fn create_move_plan(
    source: &str,
    siblings: &[&BuiltNode],
    from_index: usize,
    target_index: usize,
    position: DocumentNodeMovePosition,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let mut order = (0..siblings.len()).collect::<Vec<_>>();
    let moved_index = order.remove(from_index);
    let target_in_remainder = order
        .iter()
        .position(|index| *index == target_index)
        .ok_or_else(|| {
            SourceMappingError::new("document node move target disappeared from its sibling scope")
        })?;
    let insertion_index = match position {
        DocumentNodeMovePosition::Before => target_in_remainder,
        DocumentNodeMovePosition::After => target_in_remainder + 1,
    };
    order.insert(insertion_index, moved_index);
    if order.iter().copied().eq(0..siblings.len()) {
        return Ok(None);
    }

    let changed_start = order
        .iter()
        .zip(0..order.len())
        .position(|(actual, expected)| *actual != expected)
        .unwrap_or(0);
    let changed_end = order
        .iter()
        .zip(0..order.len())
        .rposition(|(actual, expected)| *actual != expected)
        .unwrap_or(changed_start);
    let affected = &siblings[changed_start..=changed_end];
    let edit_start = affected[0].range.start;
    let edit_end = affected.last().unwrap().range.end;
    let gaps = affected
        .windows(2)
        .map(|pair| source.get(pair[0].range.end..pair[1].range.start))
        .collect::<Option<Vec<_>>>()
        .ok_or_else(|| SourceMappingError::new("document node sibling ranges overlap"))?;
    let reordered = &order[changed_start..=changed_end];
    let mut replacement = String::new();
    let mut moved_selection = None;
    for (slot, original_index) in reordered.iter().copied().enumerate() {
        let node = siblings[original_index];
        let node_source = source
            .get(node.range.clone())
            .ok_or_else(|| SourceMappingError::new("document node range is invalid"))?;
        let start = edit_start + replacement.len();
        replacement.push_str(node_source);
        if original_index == from_index {
            moved_selection = Some(start..start + node_source.len());
        }
        if let Some(gap) = gaps.get(slot) {
            replacement.push_str(gap);
        }
    }
    let moved_selection = moved_selection.ok_or_else(|| {
        SourceMappingError::new("document node move did not retain the moved node")
    })?;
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
    use crate::DocumentNodeKind;

    const FILE_PATH: &str = "/workspace/main.typ";

    #[test]
    fn projects_ast_blocks_without_losing_source_ranges() {
        let source =
            "#let answer = 42\n\n= Heading\n\nA paragraph with *markup*.\n\n#figure([Body])\n";
        let nodes = document_nodes(source, FILE_PATH).unwrap();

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
        let nodes = document_nodes(source, FILE_PATH).unwrap();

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
        let nodes = document_nodes(source, FILE_PATH).unwrap();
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
        let nodes = document_nodes(source, FILE_PATH).unwrap();
        let plan = prepare_document_node_move(
            source,
            FILE_PATH,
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
    fn refuses_moves_across_syntax_containers() {
        let source = "#box[One\n\nTwo]\n\nOutside";
        let nodes = document_nodes(source, FILE_PATH).unwrap();
        let nested = &nodes[0].children[0].children[0];
        let outside = &nodes[1];
        assert!(
            prepare_document_node_move(
                source,
                FILE_PATH,
                &nested.id,
                &outside.id,
                DocumentNodeMovePosition::After,
            )
            .unwrap()
            .is_none()
        );
    }

    #[test]
    fn reorders_nested_siblings_without_rewriting_the_outer_container() {
        let source = "#box[One\n\nTwo]\n\nOutside";
        let nodes = document_nodes(source, FILE_PATH).unwrap();
        let content_children = &nodes[0].children[0].children;
        let plan = prepare_document_node_move(
            source,
            FILE_PATH,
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

    fn apply_plan(source: &str, plan: &SourceCommandPlan) -> String {
        let mut result = source.to_owned();
        for edit in plan.edits.iter().rev() {
            result.replace_range(edit.start_offset..edit.end_offset, &edit.replacement);
        }
        result
    }
}
