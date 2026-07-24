use std::ops::Range;

use typst::syntax::{LinkedNode, Source, SyntaxKind, ast, ast::AstNode};

use crate::{
    DocumentFunctionArgumentMutation, SourceCommandEdit, SourceCommandPlan, SourceMappingError,
    document::document_target_source_range,
};

pub fn prepare_function_argument_mutation(
    source: &str,
    call_start_offset: usize,
    call_end_offset: usize,
    mutation: &DocumentFunctionArgumentMutation,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    validate_range(source, call_start_offset, call_end_offset)?;
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let call_range = call_start_offset..call_end_offset;
    let Some(call_node) = exact_function_call_for_range(&root, &call_range) else {
        return Ok(None);
    };
    let Some(call) = call_node.get().cast::<ast::FuncCall>() else {
        return Ok(None);
    };
    let Some(args_node) = call_node.find(call.args().span()) else {
        return Ok(None);
    };
    let Some(callee_node) = call_node.find(call.callee().span()) else {
        return Ok(None);
    };

    let edit = match mutation {
        DocumentFunctionArgumentMutation::Remove {
            argument_start_offset,
            argument_end_offset,
        } => remove_argument_edit(
            source,
            &args_node,
            *argument_start_offset..*argument_end_offset,
        )?,
        DocumentFunctionArgumentMutation::InsertNamed { name, value } => {
            if !valid_named_argument(name, value) || has_named_argument(&call, name) {
                return Ok(None);
            }
            insert_named_argument_edit(source, &args_node, &callee_node, name, value)?
        }
    };
    let Some(edit) = edit else {
        return Ok(None);
    };
    let next_call_end = call_range
        .end
        .checked_add(edit.replacement.len())
        .and_then(|end| end.checked_sub(edit.end_offset - edit.start_offset))
        .ok_or_else(|| SourceMappingError::new("function argument edit range overflowed"))?;
    let plan = SourceCommandPlan {
        edits: vec![edit],
        selection_start_offset: call_range.start,
        selection_end_offset: next_call_end,
    };
    if !plan_retains_exact_function_call(source, &plan) {
        return Ok(None);
    }
    Ok(Some(plan))
}

fn remove_argument_edit(
    source: &str,
    args_node: &LinkedNode,
    target_range: Range<usize>,
) -> Result<Option<SourceCommandEdit>, SourceMappingError> {
    let Some(right_paren) = args_node
        .children()
        .find(|node| node.kind() == SyntaxKind::RightParen)
    else {
        return Ok(None);
    };
    let Some(left_paren) = args_node
        .children()
        .find(|node| node.kind() == SyntaxKind::LeftParen)
    else {
        return Ok(None);
    };
    let items = parenthesized_argument_nodes(args_node, right_paren.range().start);
    let Some(index) = items.iter().position(|node| node.range() == target_range) else {
        return Ok(None);
    };
    let Some(ast::Arg::Named(_)) = items[index].get().cast::<ast::Arg>() else {
        return Ok(None);
    };

    let deletion = if items.len() == 1 {
        left_paren.range().end..right_paren.range().start
    } else if let Some(next) = items.get(index + 1) {
        items[index].range().start..next.range().start
    } else {
        let previous = &items[index - 1];
        let preceding_comma = args_node.children().find(|node| {
            node.kind() == SyntaxKind::Comma
                && previous.range().end <= node.range().start
                && node.range().end <= items[index].range().start
        });
        let trailing_comma = args_node.children().find(|node| {
            node.kind() == SyntaxKind::Comma
                && items[index].range().end <= node.range().start
                && node.range().end <= right_paren.range().start
        });
        trailing_comma
            .as_ref()
            .and(preceding_comma)
            .map_or(previous.range().end, |comma| comma.range().end)
            ..trailing_comma.map_or(items[index].range().end, |comma| comma.range().end)
    };
    if source.get(deletion.clone()).is_none() {
        return Err(SourceMappingError::new(
            "function argument removal range is invalid",
        ));
    }
    Ok(Some(SourceCommandEdit {
        start_offset: deletion.start,
        end_offset: deletion.end,
        replacement: String::new(),
    }))
}

fn insert_named_argument_edit(
    source: &str,
    args_node: &LinkedNode,
    callee_node: &LinkedNode,
    name: &str,
    value: &str,
) -> Result<Option<SourceCommandEdit>, SourceMappingError> {
    let left_paren = args_node
        .children()
        .find(|node| node.kind() == SyntaxKind::LeftParen);
    let right_paren = args_node
        .children()
        .find(|node| node.kind() == SyntaxKind::RightParen);
    let (Some(left_paren), Some(right_paren)) = (left_paren, right_paren) else {
        return Ok(Some(SourceCommandEdit {
            start_offset: callee_node.range().end,
            end_offset: callee_node.range().end,
            replacement: format!("({name}: {value})"),
        }));
    };
    let items = parenthesized_argument_nodes(args_node, right_paren.range().start);
    let argument = format!("{name}: {value}");
    let Some(last) = items.last() else {
        let inner = source
            .get(left_paren.range().end..right_paren.range().start)
            .ok_or_else(|| SourceMappingError::new("function argument list range is invalid"))?;
        let replacement = if inner.contains('\n') {
            format!("\n  {argument},")
        } else {
            argument
        };
        return Ok(Some(SourceCommandEdit {
            start_offset: left_paren.range().end,
            end_offset: left_paren.range().end,
            replacement,
        }));
    };
    let trailing_comma = args_node.children().find(|node| {
        node.kind() == SyntaxKind::Comma
            && last.range().end <= node.range().start
            && node.range().end <= right_paren.range().start
    });
    let tail_start = trailing_comma
        .as_ref()
        .map_or(last.range().end, |comma| comma.range().end);
    let tail = source
        .get(tail_start..right_paren.range().start)
        .ok_or_else(|| SourceMappingError::new("function argument tail range is invalid"))?;
    let multiline = tail.contains('\n');
    let indent = line_indent(source, last.range().start);
    let (offset, replacement) = if let Some(comma) = trailing_comma {
        let separator = if multiline {
            format!("\n{indent}")
        } else {
            " ".into()
        };
        (comma.range().end, format!("{separator}{argument},"))
    } else {
        let separator = if multiline {
            format!(",\n{indent}")
        } else {
            ", ".into()
        };
        (last.range().end, format!("{separator}{argument}"))
    };
    Ok(Some(SourceCommandEdit {
        start_offset: offset,
        end_offset: offset,
        replacement,
    }))
}

fn parenthesized_argument_nodes<'a>(
    args_node: &LinkedNode<'a>,
    right_paren_start: usize,
) -> Vec<LinkedNode<'a>> {
    args_node
        .children()
        .filter(|node| {
            node.range().end <= right_paren_start && node.get().cast::<ast::Arg>().is_some()
        })
        .collect()
}

fn has_named_argument(call: &ast::FuncCall, name: &str) -> bool {
    call.args().items().any(|argument| {
        matches!(
            argument,
            ast::Arg::Named(named) if named.name().as_str() == name
        )
    })
}

fn valid_named_argument(name: &str, value: &str) -> bool {
    if name.is_empty() || value.is_empty() {
        return false;
    }
    let candidate = format!("#f({name}: {value})");
    let parsed = Source::detached(&candidate);
    let root = LinkedNode::new(parsed.root());
    let Some(call_node) = exact_function_call_for_range(&root, &(0..candidate.len())) else {
        return false;
    };
    if contains_error(&call_node) {
        return false;
    }
    let Some(call) = call_node.get().cast::<ast::FuncCall>() else {
        return false;
    };
    let arguments = call.args().items().collect::<Vec<_>>();
    matches!(
        arguments.as_slice(),
        [ast::Arg::Named(named)] if named.name().as_str() == name
    )
}

fn plan_retains_exact_function_call(source: &str, plan: &SourceCommandPlan) -> bool {
    let Some(edit) = plan.edits.first() else {
        return false;
    };
    let Some(prefix) = source.get(..edit.start_offset) else {
        return false;
    };
    let Some(suffix) = source.get(edit.end_offset..) else {
        return false;
    };
    let next_source = format!("{prefix}{}{suffix}", edit.replacement);
    let parsed = Source::detached(&next_source);
    let root = LinkedNode::new(parsed.root());
    exact_function_call_for_range(
        &root,
        &(plan.selection_start_offset..plan.selection_end_offset),
    )
    .is_some_and(|call| !contains_error(&call))
}

fn exact_function_call_for_range<'a>(
    node: &LinkedNode<'a>,
    range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    if node.kind() == SyntaxKind::FuncCall && document_target_source_range(node) == *range {
        return Some(node.clone());
    }
    node.children()
        .find_map(|child| exact_function_call_for_range(&child, range))
}

fn contains_error(node: &LinkedNode) -> bool {
    node.kind() == SyntaxKind::Error || node.children().any(|child| contains_error(&child))
}

fn line_indent(source: &str, offset: usize) -> &str {
    let line_start = source[..offset].rfind('\n').map_or(0, |index| index + 1);
    let line = &source[line_start..offset];
    let indent_end = line
        .char_indices()
        .find(|(_, character)| !character.is_whitespace())
        .map_or(line.len(), |(index, _)| index);
    &line[..indent_end]
}

fn validate_range(
    source: &str,
    start_offset: usize,
    end_offset: usize,
) -> Result<(), SourceMappingError> {
    if start_offset > end_offset
        || end_offset > source.len()
        || !source.is_char_boundary(start_offset)
        || !source.is_char_boundary(end_offset)
    {
        return Err(SourceMappingError::new(
            "function argument mutation range is invalid",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::prepare_function_argument_mutation;
    use crate::DocumentFunctionArgumentMutation;

    #[test]
    fn removes_named_arguments_with_ast_owned_separators() {
        for (source, argument, expected) in [
            (
                "#stack(dir: ltr, spacing: 0.5em)[One]",
                "dir: ltr",
                "#stack(spacing: 0.5em)[One]",
            ),
            (
                "#stack(dir: ltr, spacing: 0.5em)[One]",
                "spacing: 0.5em",
                "#stack(dir: ltr)[One]",
            ),
            ("#stack(dir: ltr,)[One]", "dir: ltr", "#stack()[One]"),
            (
                "#stack(\n  dir: ltr,\n  spacing: 0.5em,\n)[One]",
                "spacing: 0.5em",
                "#stack(\n  dir: ltr,\n)[One]",
            ),
        ] {
            let start = source.find(argument).unwrap();
            let plan = prepare_function_argument_mutation(
                source,
                0,
                source.len(),
                &DocumentFunctionArgumentMutation::Remove {
                    argument_start_offset: start,
                    argument_end_offset: start + argument.len(),
                },
            )
            .unwrap()
            .unwrap();
            assert_eq!(apply(source, &plan), expected);
        }
    }

    #[test]
    fn inserts_named_arguments_into_each_ast_argument_shape() {
        for (source, expected) in [
            ("#cols[A][B]", "#cols(columns: 3)[A][B]"),
            (
                "#grid(columns: 2)[A][B]",
                "#grid(columns: 2, gutter: 1em)[A][B]",
            ),
            (
                "#grid(\n  columns: 2,\n)[A][B]",
                "#grid(\n  columns: 2,\n  gutter: 1em,\n)[A][B]",
            ),
            ("#grid()[A][B]", "#grid(columns: 3)[A][B]"),
        ] {
            let (name, value) = if source.contains("grid") && source.contains("columns") {
                ("gutter", "1em")
            } else {
                ("columns", "3")
            };
            let plan = prepare_function_argument_mutation(
                source,
                0,
                source.len(),
                &DocumentFunctionArgumentMutation::InsertNamed {
                    name: name.into(),
                    value: value.into(),
                },
            )
            .unwrap()
            .unwrap();
            assert_eq!(apply(source, &plan), expected);
        }
    }

    #[test]
    fn rejects_invalid_duplicate_or_non_named_mutations() {
        let source = "#grid(columns: 2)[A]";
        assert!(
            prepare_function_argument_mutation(
                source,
                0,
                source.len(),
                &DocumentFunctionArgumentMutation::InsertNamed {
                    name: "columns".into(),
                    value: "3".into(),
                },
            )
            .unwrap()
            .is_none()
        );
        assert!(
            prepare_function_argument_mutation(
                source,
                0,
                source.len(),
                &DocumentFunctionArgumentMutation::InsertNamed {
                    name: "bad name".into(),
                    value: "3".into(),
                },
            )
            .unwrap()
            .is_none()
        );
        let content_start = source.find("[A]").unwrap();
        assert!(
            prepare_function_argument_mutation(
                source,
                0,
                source.len(),
                &DocumentFunctionArgumentMutation::Remove {
                    argument_start_offset: content_start,
                    argument_end_offset: content_start + 3,
                },
            )
            .unwrap()
            .is_none()
        );
    }

    fn apply(source: &str, plan: &crate::SourceCommandPlan) -> String {
        let edit = &plan.edits[0];
        format!(
            "{}{}{}",
            &source[..edit.start_offset],
            edit.replacement,
            &source[edit.end_offset..]
        )
    }
}
