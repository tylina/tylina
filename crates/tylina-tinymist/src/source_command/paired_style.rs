use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind};

use super::{ancestor_of_kind, single_edit_plan};
use crate::SourceCommandPlan;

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
    if let Some((wrapper, content)) = enclosing_style_range(&root, &selection, style) {
        let replacement = source[content.clone()].to_owned();
        let selection_start = wrapper.start;
        return Some(single_edit_plan(
            wrapper,
            replacement.clone(),
            selection_start,
            selection_start + replacement.len(),
        ));
    }

    let (mut open, mut close) = style.delimiters();
    let selected = &source[selection.clone()];
    let placeholder = if selection.is_empty() {
        "text"
    } else {
        selected
    };
    let mut replacement = format!("{open}{placeholder}{close}");
    if let PairedStyle::Syntax {
        kind,
        fallback_function,
        ..
    } = style
        && !creates_exact_syntax_wrapper(source, &selection, &replacement, kind)
    {
        open = format!("#{fallback_function}[");
        close = "]".into();
        replacement = format!("{open}{placeholder}{close}");
    }
    let (selection_start, selection_end) = if selection.is_empty() {
        let start = selection.start + open.len();
        (start, start + placeholder.len())
    } else {
        (selection.start, selection.start + replacement.len())
    };
    Some(single_edit_plan(
        selection,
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
) -> Option<(Range<usize>, Range<usize>)> {
    let probe = if selection.start < selection.end {
        selection.end.saturating_sub(1)
    } else {
        selection.start.saturating_sub(1)
    };
    let leaf = root
        .leaf_at(probe, Side::After)
        .or_else(|| root.leaf_at(probe, Side::Before))?;
    let mut current = Some(leaf);
    while let Some(node) = current {
        if let Some((wrapper, content)) = style_ranges(root, &node, style)
            && (selection == &wrapper || selection == &content)
        {
            return Some((wrapper, content));
        }
        current = node.parent().cloned();
    }
    None
}

fn style_ranges(
    root: &LinkedNode,
    node: &LinkedNode,
    style: PairedStyle,
) -> Option<(Range<usize>, Range<usize>)> {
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
                Some((node.range(), content))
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
            Some((node.range(), open.range().end..close.range().start))
        }
        PairedStyle::Function(name) if node.kind() == SyntaxKind::FuncCall => {
            function_style_ranges(root, node, name)
        }
        _ => None,
    }
}

fn function_style_ranges(
    root: &LinkedNode,
    call: &LinkedNode,
    name: &str,
) -> Option<(Range<usize>, Range<usize>)> {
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
    Some((hash.range().start..call.range().end, body.range()))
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
