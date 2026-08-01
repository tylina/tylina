use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast, ast::AstNode};

use crate::{
    SourceCommandEdit, SourceCommandPlan, SourceMappingError,
    document::{
        attached_label_source_owner_node, document_owner_core_range_for_attached_label_selection,
        document_target_source_range,
    },
};

use super::transform_selection_for_edits;

pub(super) fn set_text_color(
    source: &str,
    selection: Range<usize>,
    value: &str,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    let color = normalize_text_color(value)?;
    if selection.is_empty() {
        return Ok(None);
    }

    let replacement_fill = format!("rgb(\"{color}\")");
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    if let Some(fill_range) = enclosing_text_fill_range(&root, &selection) {
        let edits = vec![SourceCommandEdit {
            start_offset: fill_range.start,
            end_offset: fill_range.end,
            replacement: replacement_fill,
        }];
        let (start, end) = transform_selection_for_edits(selection, &edits);
        return Ok(Some(SourceCommandPlan {
            edits,
            selection_start_offset: start,
            selection_end_offset: end,
        }));
    }

    let edit_range = document_owner_core_range_for_attached_label_selection(&parsed, &selection)
        .unwrap_or_else(|| selection.clone());
    let selected = &source[edit_range.clone()];
    let replacement = format!("#text(fill: {replacement_fill})[{selected}]");
    let edits = vec![SourceCommandEdit {
        start_offset: edit_range.start,
        end_offset: edit_range.end,
        replacement,
    }];
    let (start, end) = transform_selection_for_edits(selection, &edits);
    Ok(Some(SourceCommandPlan {
        edits,
        selection_start_offset: start,
        selection_end_offset: end,
    }))
}

fn normalize_text_color(value: &str) -> Result<String, SourceMappingError> {
    let hex = value.strip_prefix('#').unwrap_or(value);
    if hex.len() != 6 || !hex.as_bytes().iter().all(u8::is_ascii_hexdigit) {
        return Err(SourceMappingError::new(
            "text color must be a six-digit hexadecimal color",
        ));
    }
    Ok(format!("#{}", hex.to_ascii_lowercase()))
}

fn enclosing_text_fill_range(root: &LinkedNode, selection: &Range<usize>) -> Option<Range<usize>> {
    let probe = selection.end.saturating_sub(1);
    let leaf = root
        .leaf_at(probe, Side::After)
        .or_else(|| root.leaf_at(probe, Side::Before))?;
    let mut current = attached_label_source_owner_node(&leaf).or(Some(leaf));
    while let Some(node) = current {
        if let Some((wrapper, content, fill)) = text_fill_ranges(root, &node)
            && (selection == &wrapper || selection == &content)
        {
            return Some(fill);
        }
        current = node.parent().cloned();
    }
    None
}

fn text_fill_ranges(
    root: &LinkedNode,
    node: &LinkedNode,
) -> Option<(Range<usize>, Range<usize>, Range<usize>)> {
    if node.kind() != SyntaxKind::FuncCall {
        return None;
    }
    let call = node.get().cast::<ast::FuncCall>()?;
    let ast::Expr::Ident(callee) = call.callee() else {
        return None;
    };
    if callee.as_str() != "text" {
        return None;
    }
    let fill = call.args().items().find_map(|argument| match argument {
        ast::Arg::Named(named) if named.name().as_str() == "fill" => node
            .find(named.expr().span())
            .map(|expression| expression.range()),
        _ => None,
    })?;
    let args = node
        .children()
        .find(|child| child.kind() == SyntaxKind::Args)?;
    let block = find_descendant_of_kind(&args, SyntaxKind::ContentBlock)?;
    let content = block
        .children()
        .find(|child| child.kind() == SyntaxKind::Markup)?
        .range();
    let hash = root.leaf_at(node.range().start, Side::Before)?;
    if hash.kind() != SyntaxKind::Hash || hash.range().end != node.range().start {
        return None;
    }
    Some((document_target_source_range(node), content, fill))
}

fn find_descendant_of_kind<'a>(node: &LinkedNode<'a>, kind: SyntaxKind) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if child.kind() == kind {
            return Some(child);
        }
        if let Some(found) = find_descendant_of_kind(&child, kind) {
            return Some(found);
        }
    }
    None
}
