use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast, ast::AstNode};

use super::{ancestor_of_kind, single_edit_plan};
use crate::{
    SourceCommandPlan,
    document::{
        attached_label_source_owner_node, document_owner_core_range_for_attached_label_selection,
        document_target_source_range,
    },
    typst_string::escape_typst_string_contents,
};

struct StyleRanges {
    wrapper: Range<usize>,
    selection: Range<usize>,
    content: Range<usize>,
    decoded_content: Option<String>,
}

#[derive(Clone, Copy)]
pub(super) enum PairedStyle {
    Syntax {
        kind: SyntaxKind,
        open: &'static str,
        close: &'static str,
        fallback_function: &'static str,
    },
    Raw,
    Function(&'static str),
}

impl PairedStyle {
    fn delimiters(self) -> (String, String) {
        match self {
            Self::Syntax { open, close, .. } => (open.into(), close.into()),
            Self::Raw => ("`".into(), "`".into()),
            Self::Function(name) => (format!("#{name}["), "]".into()),
        }
    }
}

pub(super) fn toggle_paired_style(
    source: &str,
    selection: Range<usize>,
    style: PairedStyle,
) -> Option<SourceCommandPlan> {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    if let Some(ranges) = enclosing_style_range(&root, &selection, style) {
        let keep_owner_selection = selection == ranges.selection && selection != ranges.wrapper;
        let replacement = ranges
            .decoded_content
            .unwrap_or_else(|| source[ranges.content].to_owned());
        let selection_start = if keep_owner_selection {
            selection.start
        } else {
            ranges.wrapper.start
        };
        let selection_end = if keep_owner_selection {
            selection.end - ranges.wrapper.len() + replacement.len()
        } else {
            selection_start + replacement.len()
        };
        return Some(single_edit_plan(
            ranges.wrapper,
            replacement,
            selection_start,
            selection_end,
        ));
    }

    let edit_range = document_owner_core_range_for_attached_label_selection(&parsed, &selection)
        .unwrap_or_else(|| selection.clone());
    let (mut open, mut close) = style.delimiters();
    let selected = &source[edit_range.clone()];
    let placeholder = if edit_range.is_empty() {
        "text"
    } else {
        selected
    };
    let mut replacement = format!("{open}{placeholder}{close}");
    match style {
        PairedStyle::Syntax {
            kind,
            fallback_function,
            ..
        } if !creates_exact_syntax_wrapper(source, &edit_range, &replacement, kind) => {
            open = format!("#{fallback_function}[");
            close = "]".into();
            replacement = format!("{open}{placeholder}{close}");
        }
        PairedStyle::Raw if raw_content_requires_function(placeholder) => {
            open = "#raw(\"".into();
            close = "\")".into();
            replacement = format!("{open}{}{close}", escape_typst_string_contents(placeholder));
        }
        _ => {}
    }
    let (selection_start, selection_end) = if edit_range.is_empty() {
        let start = edit_range.start + open.len();
        (start, start + placeholder.len())
    } else {
        (
            selection.start,
            selection.end - edit_range.len() + replacement.len(),
        )
    };
    Some(single_edit_plan(
        edit_range,
        replacement,
        selection_start,
        selection_end,
    ))
}

fn creates_exact_syntax_wrapper(
    source: &str,
    selection: &Range<usize>,
    replacement: &str,
    kind: SyntaxKind,
) -> bool {
    let mut candidate = String::with_capacity(source.len() - selection.len() + replacement.len());
    candidate.push_str(&source[..selection.start]);
    candidate.push_str(replacement);
    candidate.push_str(&source[selection.end..]);
    let expected = selection.start..selection.start + replacement.len();
    let parsed = Source::detached(&candidate);
    let root = LinkedNode::new(parsed.root());
    let probe = expected.start.min(candidate.len().saturating_sub(1));
    let leaf = root
        .leaf_at(probe, Side::After)
        .or_else(|| root.leaf_at(probe, Side::Before));
    leaf.and_then(|node| ancestor_of_kind(&node, kind))
        .is_some_and(|node| node.range() == expected)
}

fn enclosing_style_range(
    root: &LinkedNode,
    selection: &Range<usize>,
    style: PairedStyle,
) -> Option<StyleRanges> {
    let probe = if selection.start < selection.end {
        selection.end.saturating_sub(1)
    } else {
        selection.start.saturating_sub(1)
    };
    let leaf = root
        .leaf_at(probe, Side::After)
        .or_else(|| root.leaf_at(probe, Side::Before))?;
    let mut current = attached_label_source_owner_node(&leaf).or(Some(leaf));
    while let Some(node) = current {
        if let Some(ranges) = style_ranges(root, &node, style)
            && (selection == &ranges.selection || selection == &ranges.content)
        {
            return Some(ranges);
        }
        current = node.parent().cloned();
    }
    None
}

fn style_ranges(root: &LinkedNode, node: &LinkedNode, style: PairedStyle) -> Option<StyleRanges> {
    match style {
        PairedStyle::Syntax {
            kind,
            fallback_function,
            ..
        } => {
            if node.kind() == kind {
                let content = node
                    .children()
                    .find(|child| child.kind() == SyntaxKind::Markup)?
                    .range();
                Some(source_backed_style_ranges(
                    node.range(),
                    document_target_source_range(node),
                    content,
                ))
            } else if node.kind() == SyntaxKind::FuncCall {
                function_style_ranges(root, node, fallback_function)
            } else {
                None
            }
        }
        PairedStyle::Raw if node.kind() == SyntaxKind::Raw => {
            let mut delimiters = node
                .children()
                .filter(|child| child.kind() == SyntaxKind::RawDelim);
            let open = delimiters.next()?;
            let close = delimiters.next_back()?;
            if open.len() != 1 || close.len() != 1 {
                return None;
            }
            Some(source_backed_style_ranges(
                node.range(),
                document_target_source_range(node),
                open.range().end..close.range().start,
            ))
        }
        PairedStyle::Raw if node.kind() == SyntaxKind::FuncCall => {
            raw_function_style_ranges(root, node)
        }
        PairedStyle::Function(name) if node.kind() == SyntaxKind::FuncCall => {
            function_style_ranges(root, node, name)
        }
        _ => None,
    }
}

fn function_style_ranges(root: &LinkedNode, call: &LinkedNode, name: &str) -> Option<StyleRanges> {
    let callee = call
        .children()
        .find(|child| child.kind() == SyntaxKind::Ident)?;
    if callee.get().leaf_text() != name {
        return None;
    }
    let args = call
        .children()
        .find(|child| child.kind() == SyntaxKind::Args)?;
    let block = find_child_of_kind(&args, SyntaxKind::ContentBlock)?;
    let body = block
        .children()
        .find(|child| child.kind() == SyntaxKind::Markup)?;
    let hash = root.leaf_at(call.range().start, Side::Before)?;
    if hash.kind() != SyntaxKind::Hash || hash.range().end != call.range().start {
        return None;
    }
    Some(source_backed_style_ranges(
        hash.range().start..call.range().end,
        document_target_source_range(call),
        body.range(),
    ))
}

fn raw_function_style_ranges(root: &LinkedNode, call_node: &LinkedNode) -> Option<StyleRanges> {
    let call = call_node.get().cast::<ast::FuncCall>()?;
    let ast::Expr::Ident(callee) = call.callee() else {
        return None;
    };
    if callee.as_str() != "raw" {
        return None;
    }
    let mut arguments = call.args().items();
    let ast::Arg::Pos(ast::Expr::Str(value)) = arguments.next()? else {
        return None;
    };
    if arguments.next().is_some() {
        return None;
    }
    let value_node = call_node.find(value.span())?;
    let value_range = value_node.range();
    if value_range.len() < 2 {
        return None;
    }
    let hash = root.leaf_at(call_node.range().start, Side::Before)?;
    if hash.kind() != SyntaxKind::Hash || hash.range().end != call_node.range().start {
        return None;
    }
    Some(StyleRanges {
        wrapper: hash.range().start..call_node.range().end,
        selection: document_target_source_range(call_node),
        content: value_range.start + 1..value_range.end - 1,
        decoded_content: Some(value.get().to_string()),
    })
}

fn source_backed_style_ranges(
    wrapper: Range<usize>,
    selection: Range<usize>,
    content: Range<usize>,
) -> StyleRanges {
    StyleRanges {
        wrapper,
        selection,
        content,
        decoded_content: None,
    }
}

fn raw_content_requires_function(content: &str) -> bool {
    content
        .chars()
        .any(|character| character == '`' || matches!(character, '\r' | '\n'))
}

fn find_child_of_kind<'a>(node: &LinkedNode<'a>, kind: SyntaxKind) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if child.kind() == kind {
            return Some(child);
        }
        if let Some(found) = find_child_of_kind(&child, kind) {
            return Some(found);
        }
    }
    None
}
