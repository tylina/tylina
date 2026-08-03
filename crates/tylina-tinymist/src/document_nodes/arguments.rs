use std::ops::Range;

use typst::syntax::{LinkedNode, SyntaxKind, ast};

use crate::{DocumentFunctionArgument, DocumentNodeKind, SourceMappingError};

use super::{BuiltNode, NodeContainerKind, NodeTreeBuilder};

#[derive(Clone, Copy, PartialEq, Eq)]
enum ArgumentClass {
    Fixed,
    Parenthesized,
    Content,
}

struct ArgumentItem<'a> {
    node: LinkedNode<'a>,
    argument: Option<DocumentFunctionArgument>,
    class: ArgumentClass,
    content_block: bool,
    run: Option<(usize, usize)>,
}

enum StructuralNode<'a> {
    Args(LinkedNode<'a>),
    Content(LinkedNode<'a>),
}

pub(super) fn build_structural_children<'a>(
    builder: &NodeTreeBuilder<'a>,
    roots: &[LinkedNode<'a>],
    parent_id: &str,
    tree_path: &str,
) -> Result<Vec<BuiltNode>, SourceMappingError> {
    let mut structures = Vec::new();
    for root in roots {
        collect_outer_structures(root, &mut structures);
    }

    let mut children = Vec::new();
    for (index, structure) in structures.into_iter().enumerate() {
        match structure {
            StructuralNode::Args(args) => children.extend(build_argument_nodes(
                builder,
                &args,
                parent_id,
                &format!("{tree_path}.args{index}"),
            )?),
            StructuralNode::Content(block) => {
                let range = block.range();
                let id = format!("{tree_path}.content{index}:{}-{}", range.start, range.end);
                children.push(build_content_node(
                    builder,
                    &block,
                    parent_id,
                    parent_id,
                    &id,
                    false,
                    false,
                    NodeContainerKind::Content,
                )?)
            }
        }
    }
    Ok(children)
}

fn collect_outer_structures<'a>(node: &LinkedNode<'a>, structures: &mut Vec<StructuralNode<'a>>) {
    for child in node.children() {
        match child.kind() {
            SyntaxKind::Args => structures.push(StructuralNode::Args(child)),
            SyntaxKind::ContentBlock => structures.push(StructuralNode::Content(child)),
            _ => collect_outer_structures(&child, structures),
        }
    }
}

fn build_argument_nodes<'a>(
    builder: &NodeTreeBuilder<'a>,
    args: &LinkedNode<'a>,
    parent_id: &str,
    tree_path: &str,
) -> Result<Vec<BuiltNode>, SourceMappingError> {
    let has_parenthesized_arguments = args
        .children()
        .any(|node| node.kind() == SyntaxKind::LeftParen);
    let parenthesized_end = has_parenthesized_arguments.then(|| {
        args.children()
            .find(|node| node.kind() == SyntaxKind::RightParen)
            .map_or(args.range().end, |node| node.range().start)
    });
    let mut items = Vec::new();
    for node in args.children() {
        let Some(argument) = node.get().cast::<ast::Arg>() else {
            continue;
        };
        let content_block = matches!(&argument, ast::Arg::Pos(ast::Expr::ContentBlock(_)));
        let class = match &argument {
            ast::Arg::Pos(_) if parenthesized_end.is_some_and(|end| node.range().end <= end) => {
                ArgumentClass::Parenthesized
            }
            ast::Arg::Pos(ast::Expr::ContentBlock(_)) => ArgumentClass::Content,
            ast::Arg::Pos(_) => ArgumentClass::Fixed,
            ast::Arg::Named(_) | ast::Arg::Spread(_) => ArgumentClass::Fixed,
        };
        let argument = crate::document_context::document_function_argument_for_ast(
            builder.source,
            builder.file_path,
            args,
            &node,
            argument,
        )?;
        items.push(ArgumentItem {
            node,
            argument,
            class,
            content_block,
            run: None,
        });
    }
    assign_movable_runs(&mut items);

    items
        .into_iter()
        .enumerate()
        .map(|(index, item)| {
            let range = item.node.range();
            let id = format!("{tree_path}.arg{index}:{}-{}", range.start, range.end);
            let (movable, move_scope) = item.run.map_or_else(
                || (false, id.clone()),
                |(run, count)| {
                    (
                        count > 1,
                        format!(
                            "{parent_id}:args:{}-{}:run{run}",
                            args.range().start,
                            args.range().end
                        ),
                    )
                },
            );
            match (item.class, item.content_block) {
                (ArgumentClass::Content, true) => build_content_node(
                    builder,
                    &item.node,
                    parent_id,
                    &move_scope,
                    &id,
                    movable,
                    true,
                    NodeContainerKind::ContentArguments,
                ),
                (ArgumentClass::Parenthesized, true) => build_content_node(
                    builder,
                    &item.node,
                    parent_id,
                    &move_scope,
                    &id,
                    movable,
                    true,
                    NodeContainerKind::ParenthesizedArguments,
                ),
                (ArgumentClass::Fixed, _) | (ArgumentClass::Parenthesized, false) => {
                    let children = build_structural_children(
                        builder,
                        std::slice::from_ref(&item.node),
                        &id,
                        &id,
                    )?;
                    Ok(BuiltNode {
                        id,
                        parent_id: Some(parent_id.to_owned()),
                        move_scope,
                        kind: DocumentNodeKind::Argument,
                        heading: None,
                        argument: item.argument,
                        range,
                        movable,
                        duplicable: item.class == ArgumentClass::Parenthesized,
                        insertable_below: false,
                        container_kind: NodeContainerKind::ParenthesizedArguments,
                        content_range: None,
                        children,
                    })
                }
                (ArgumentClass::Content, false) => {
                    unreachable!("Typst AST content arguments are content blocks")
                }
            }
        })
        .collect()
}

fn assign_movable_runs(items: &mut [ArgumentItem<'_>]) {
    let mut run = 0;
    let mut start = 0;
    while start < items.len() {
        let class = items[start].class;
        if class == ArgumentClass::Fixed {
            start += 1;
            continue;
        }
        let mut end = start + 1;
        while end < items.len() && items[end].class == class {
            end += 1;
        }
        let count = end - start;
        for item in &mut items[start..end] {
            item.run = Some((run, count));
        }
        run += 1;
        start = end;
    }
}

fn build_content_node<'a>(
    builder: &NodeTreeBuilder<'a>,
    block: &LinkedNode<'a>,
    parent_id: &str,
    move_scope: &str,
    tree_path: &str,
    movable: bool,
    duplicable: bool,
    container_kind: NodeContainerKind,
) -> Result<BuiltNode, SourceMappingError> {
    let range = block.range();
    let id = tree_path.to_owned();
    let mut children = Vec::new();
    let mut content_range: Option<Range<usize>> = None;
    for markup in block
        .children()
        .filter(|child| child.kind() == SyntaxKind::Markup)
    {
        content_range = Some(match content_range {
            Some(range) => range.start..markup.range().end,
            None => markup.range(),
        });
        children.extend(builder.build_markup_nodes(
            &markup,
            Some(&id),
            &id,
            tree_path,
            NodeContainerKind::Content,
        )?);
    }
    Ok(BuiltNode {
        id,
        parent_id: Some(parent_id.to_owned()),
        move_scope: move_scope.to_owned(),
        kind: DocumentNodeKind::Content,
        heading: None,
        argument: None,
        range,
        movable,
        duplicable,
        insertable_below: false,
        container_kind,
        content_range,
        children,
    })
}

#[cfg(test)]
mod tests {
    use crate::{
        DocumentFunctionArgumentKind, DocumentNodeKind, DocumentNodeMovePosition, document_nodes,
        prepare_document_node_duplicate, prepare_document_node_move,
    };

    const FILE_PATH: &str = "/workspace/main.typ";
    const REVISION: usize = 8;

    #[test]
    fn projects_exact_named_and_positional_argument_metadata() {
        let source = "#stack(dir: ltr, 42, ..items)";
        let nodes = document_nodes(source, FILE_PATH, REVISION).unwrap();
        let arguments = &nodes[0].children;

        assert_eq!(arguments.len(), 3);
        assert_eq!(
            arguments[0].argument.as_ref().map(|argument| (
                argument.kind,
                argument.name.as_deref(),
                argument.value_preview.as_str(),
                argument.value_range.start.offset,
                argument.value_range.end.offset,
            )),
            Some((
                DocumentFunctionArgumentKind::Named,
                Some("dir"),
                "ltr",
                source.find("ltr").unwrap(),
                source.find("ltr").unwrap() + 3,
            ))
        );
        assert_eq!(
            arguments[1].argument.as_ref().map(|argument| (
                argument.kind,
                argument.name.as_deref(),
                argument.value_preview.as_str(),
            )),
            Some((DocumentFunctionArgumentKind::Positional, None, "42"))
        );
        assert_eq!(
            arguments[2].argument.as_ref().map(|argument| argument.kind),
            Some(DocumentFunctionArgumentKind::Spread)
        );
    }

    #[test]
    fn moves_and_duplicates_contiguous_parenthesized_positional_arguments() {
        let source = "#stack(\n  dir: ltr,\n  spacing: 0.5em,\n  lesson-tag([Planar]),\n  lesson-tag([NP-hard]),\n  lesson-tag([Scheduling]),\n)";
        let nodes = document_nodes(source, FILE_PATH, REVISION).unwrap();
        let arguments = nodes[0]
            .children
            .iter()
            .filter(|node| node.kind == DocumentNodeKind::Argument && node.movable)
            .collect::<Vec<_>>();
        assert_eq!(arguments.len(), 3);
        assert!(
            arguments
                .windows(2)
                .all(|pair| { pair[0].move_scope == pair[1].move_scope })
        );

        let move_plan = prepare_document_node_move(
            source,
            FILE_PATH,
            REVISION,
            &arguments[0].id,
            &arguments[2].id,
            DocumentNodeMovePosition::After,
        )
        .unwrap()
        .unwrap();
        let moved = apply_plan(source, &move_plan);
        assert!(moved.find("NP-hard").unwrap() < moved.find("Scheduling").unwrap());
        assert!(moved.find("Scheduling").unwrap() < moved.find("Planar").unwrap());

        let duplicate_plan =
            prepare_document_node_duplicate(source, FILE_PATH, REVISION, &arguments[1].id)
                .unwrap()
                .unwrap();
        let duplicated = apply_plan(source, &duplicate_plan);
        assert_eq!(duplicated.matches("lesson-tag([NP-hard])").count(), 2);
    }

    #[test]
    fn moves_and_duplicates_adjacent_content_arguments_without_a_separator() {
        let source = "#cols[col 1][col 2]";
        let nodes = document_nodes(source, FILE_PATH, REVISION).unwrap();
        let arguments = nodes[0]
            .children
            .iter()
            .filter(|node| node.kind == DocumentNodeKind::Content)
            .collect::<Vec<_>>();
        assert_eq!(arguments.len(), 2);
        assert!(arguments.iter().all(|node| node.movable));

        let move_plan = prepare_document_node_move(
            source,
            FILE_PATH,
            REVISION,
            &arguments[0].id,
            &arguments[1].id,
            DocumentNodeMovePosition::After,
        )
        .unwrap()
        .unwrap();
        assert_eq!(apply_plan(source, &move_plan), "#cols[col 2][col 1]");

        let inside_plan = prepare_document_node_move(
            source,
            FILE_PATH,
            REVISION,
            &arguments[0].id,
            &arguments[1].id,
            DocumentNodeMovePosition::Inside,
        )
        .unwrap()
        .unwrap();
        assert_eq!(apply_plan(source, &inside_plan), "#cols[col 2\n\n[col 1]]");

        let duplicate_plan =
            prepare_document_node_duplicate(source, FILE_PATH, REVISION, &arguments[1].id)
                .unwrap()
                .unwrap();
        assert_eq!(
            apply_plan(source, &duplicate_plan),
            "#cols[col 1][col 2][col 2]"
        );
    }

    #[test]
    fn separates_parenthesized_content_from_trailing_content_arguments() {
        let source = "#f([A], [B])[C][D]";
        let nodes = document_nodes(source, FILE_PATH, REVISION).unwrap();
        let arguments = &nodes[0].children;
        assert_eq!(arguments.len(), 4);
        assert!(
            arguments
                .iter()
                .all(|node| node.kind == DocumentNodeKind::Content)
        );
        assert_eq!(arguments[0].move_scope, arguments[1].move_scope);
        assert_eq!(arguments[2].move_scope, arguments[3].move_scope);
        assert_ne!(arguments[1].move_scope, arguments[2].move_scope);

        let parenthesized =
            prepare_document_node_duplicate(source, FILE_PATH, REVISION, &arguments[0].id)
                .unwrap()
                .unwrap();
        assert_eq!(
            apply_plan(source, &parenthesized),
            "#f([A], [A], [B])[C][D]"
        );

        let trailing =
            prepare_document_node_duplicate(source, FILE_PATH, REVISION, &arguments[2].id)
                .unwrap()
                .unwrap();
        assert_eq!(apply_plan(source, &trailing), "#f([A], [B])[C][C][D]");

        assert!(
            prepare_document_node_move(
                source,
                FILE_PATH,
                REVISION,
                &arguments[1].id,
                &arguments[2].id,
                DocumentNodeMovePosition::After,
            )
            .unwrap()
            .is_none()
        );
    }

    #[test]
    fn duplicates_a_single_positional_argument_without_claiming_it_is_movable() {
        for (source, expected) in [
            ("#cols[only]", "#cols[only][only]"),
            (
                "#stack(lesson-tag([Planar]))",
                "#stack(lesson-tag([Planar]), lesson-tag([Planar]))",
            ),
        ] {
            let nodes = document_nodes(source, FILE_PATH, REVISION).unwrap();
            let argument = &nodes[0].children[0];
            assert!(!argument.movable);
            assert!(argument.duplicable);
            assert!(!argument.insertable_below);
            let plan = prepare_document_node_duplicate(source, FILE_PATH, REVISION, &argument.id)
                .unwrap()
                .unwrap();
            assert_eq!(apply_plan(source, &plan), expected);
        }
    }

    fn apply_plan(source: &str, plan: &crate::SourceCommandPlan) -> String {
        let mut result = source.to_owned();
        for edit in plan.edits.iter().rev() {
            result.replace_range(edit.start_offset..edit.end_offset, &edit.replacement);
        }
        result
    }
}
