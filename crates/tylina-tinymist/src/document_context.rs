use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast, ast::AstNode};

use crate::{
    DocumentContext, DocumentContextKind, DocumentContextStructuralActions, DocumentContextStyle,
    DocumentFunctionArgument, DocumentFunctionArgumentKind, DocumentSemanticSelection,
    SourceMappingError, SourceRange,
    document::{
        attached_label_source_owner_node, document_target_semantic_node_for_node,
        document_target_source_range,
    },
    document_nodes::document_node_action_capabilities,
    source::{nearest_char_boundary, position_for_offset, previous_char_boundary},
};

const FUNCTION_ARGUMENT_PREVIEW_CHARS: usize = 72;

#[cfg(test)]
pub(crate) fn inspect_document_context(
    source: &Source,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
) -> Result<Option<DocumentContext>, SourceMappingError> {
    inspect_document_context_with_structural_actions(
        source,
        file_path,
        start_offset,
        end_offset,
        false,
    )
}

pub(crate) fn inspect_document_context_with_structural_actions(
    source: &Source,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
    include_structural_actions: bool,
) -> Result<Option<DocumentContext>, SourceMappingError> {
    if start_offset > end_offset || end_offset > source.text().len() {
        return Err(SourceMappingError::new(
            "document context range is outside the source",
        ));
    }

    let start_offset = nearest_char_boundary(source.text(), start_offset);
    let end_offset = nearest_char_boundary(source.text(), end_offset);
    let end_probe = if end_offset > start_offset {
        previous_char_boundary(source.text(), end_offset)
    } else {
        start_offset
    };
    let root = LinkedNode::new(source.root());
    let Some(start_block) = block_at_offset(&root, start_offset) else {
        return Ok(None);
    };
    let Some(end_block) = block_at_offset(&root, end_probe) else {
        return Ok(None);
    };

    let (kind, range, heading_level) =
        if start_block.range == end_block.range && start_block.kind == end_block.kind {
            (
                start_block.kind,
                start_block.range,
                start_block.heading_level,
            )
        } else {
            (DocumentContextKind::Mixed, start_offset..end_offset, None)
        };
    let style_range = start_offset..end_offset;
    let styles = [
        (SyntaxKind::Strong, DocumentContextStyle::Strong),
        (SyntaxKind::Emph, DocumentContextStyle::Emphasis),
        (SyntaxKind::Raw, DocumentContextStyle::Raw),
    ]
    .into_iter()
    .filter_map(|(syntax_kind, style)| {
        range_has_enclosing_node(&root, &style_range, syntax_kind).then_some(style)
    })
    .collect();
    let semantic_selection =
        semantic_selection_for_range(source, file_path, &root, &(start_offset..end_offset))?;
    let selected_range = start_offset..end_offset;
    let structural_actions = if include_structural_actions
        && let Some(capabilities) =
            document_node_action_capabilities(source, file_path, &selected_range)?
    {
        Some(DocumentContextStructuralActions {
            range: source_range(source, file_path, selected_range.clone())?,
            duplicate_below: capabilities.duplicable,
            insert_below: capabilities.insertable_below,
            delete: capabilities.insertable_below,
        })
    } else {
        None
    };

    Ok(Some(DocumentContext {
        kind,
        range: source_range(source, file_path, range)?,
        heading_level,
        styles,
        semantic_selection,
        structural_actions,
    }))
}

fn semantic_selection_for_range(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    selected_range: &Range<usize>,
) -> Result<Option<DocumentSemanticSelection>, SourceMappingError> {
    let Some(node) = exact_function_call_for_range(root, selected_range) else {
        return Ok(None);
    };
    let Some(call) = node.get().cast::<ast::FuncCall>() else {
        return Ok(None);
    };
    let Some(callee_node) = node.find(call.callee().span()) else {
        return Ok(None);
    };
    let Some(callee) = source.text().get(callee_node.range()) else {
        return Ok(None);
    };
    let mut arguments = Vec::new();
    for argument in call.args().items() {
        let (kind, name, value_span) = match argument {
            ast::Arg::Pos(ast::Expr::ContentBlock(value)) => {
                (DocumentFunctionArgumentKind::Content, None, value.span())
            }
            ast::Arg::Pos(value) => (DocumentFunctionArgumentKind::Positional, None, value.span()),
            ast::Arg::Named(named) => (
                DocumentFunctionArgumentKind::Named,
                Some(named.name().as_str().to_owned()),
                named.expr().span(),
            ),
            ast::Arg::Spread(spread) => (
                DocumentFunctionArgumentKind::Spread,
                None,
                spread.expr().span(),
            ),
        };
        let Some(argument_node) = node.find(argument.span()) else {
            continue;
        };
        let Some(value_node) = node.find(value_span) else {
            continue;
        };
        let Some(argument_source) = source.text().get(argument_node.range()) else {
            continue;
        };
        let Some(value_source) = source.text().get(value_node.range()) else {
            continue;
        };
        let (preview, truncated) = compact_source_preview(argument_source);
        let (value_preview, value_truncated) = compact_source_preview(value_source);
        arguments.push(DocumentFunctionArgument {
            kind,
            name,
            preview,
            truncated,
            value_preview,
            value_truncated,
            range: source_range(source, file_path, argument_node.range())?,
            value_range: source_range(source, file_path, value_node.range())?,
        });
    }

    Ok(Some(DocumentSemanticSelection::FunctionCall {
        callee: callee.to_owned(),
        arguments,
    }))
}

fn exact_function_call_for_range<'a>(
    node: &LinkedNode<'a>,
    selected_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    if node.kind() == SyntaxKind::FuncCall && document_target_source_range(node) == *selected_range
    {
        return Some(node.clone());
    }
    node.children()
        .find_map(|child| exact_function_call_for_range(&child, selected_range))
}

fn compact_source_preview(source: &str) -> (String, bool) {
    let source = source.trim();
    let Some((byte_offset, _)) = source.char_indices().nth(FUNCTION_ARGUMENT_PREVIEW_CHARS) else {
        return (source.to_owned(), false);
    };
    (source[..byte_offset].trim_end().to_owned(), true)
}

#[derive(Debug)]
struct BlockContext {
    kind: DocumentContextKind,
    range: Range<usize>,
    heading_level: Option<usize>,
}

fn block_at_offset(root: &LinkedNode, offset: usize) -> Option<BlockContext> {
    let leaf = root
        .leaf_at(offset, Side::After)
        .or_else(|| root.leaf_at(offset, Side::Before))?;
    if leaf.kind() == SyntaxKind::Parbreak {
        return None;
    }

    if let Some(owner) = document_target_semantic_node_for_node(&leaf)
        && let Some(context) = explicit_block_context(&owner)
    {
        return Some(context);
    }

    let mut current = Some(leaf.clone());
    while let Some(node) = current {
        if let Some(context) = explicit_block_context(&node) {
            return Some(context);
        }
        current = node.parent().cloned();
    }

    paragraph_context(&leaf)
}

fn explicit_block_context(node: &LinkedNode) -> Option<BlockContext> {
    let kind = explicit_block_kind(node.kind())?;
    let heading_level = (node.kind() == SyntaxKind::Heading).then(|| {
        node.children()
            .find(|child| child.kind() == SyntaxKind::HeadingMarker)
            .map_or(1, |marker| marker.len())
    });
    Some(BlockContext {
        kind,
        range: document_target_source_range(node),
        heading_level,
    })
}

fn explicit_block_kind(kind: SyntaxKind) -> Option<DocumentContextKind> {
    match kind {
        SyntaxKind::Heading => Some(DocumentContextKind::Heading),
        SyntaxKind::ListItem => Some(DocumentContextKind::BulletList),
        SyntaxKind::EnumItem => Some(DocumentContextKind::NumberedList),
        SyntaxKind::TermItem => Some(DocumentContextKind::TermList),
        SyntaxKind::Raw => Some(DocumentContextKind::Raw),
        SyntaxKind::Equation => Some(DocumentContextKind::Math),
        _ => None,
    }
}

fn paragraph_context(leaf: &LinkedNode) -> Option<BlockContext> {
    let mut child = leaf.clone();
    let markup = loop {
        let parent = child.parent()?;
        if parent.kind() == SyntaxKind::Markup {
            break parent;
        }
        child = parent.clone();
    };
    let children = markup.children().collect::<Vec<_>>();
    let index = children.iter().position(|candidate| {
        candidate.kind() == child.kind() && candidate.range() == child.range()
    })?;
    if is_block_boundary(children[index].kind()) {
        return None;
    }

    let mut start = index;
    while start > 0 && !is_block_boundary(children[start - 1].kind()) {
        start -= 1;
    }
    let mut end = index + 1;
    while end < children.len() && !is_block_boundary(children[end].kind()) {
        end += 1;
    }
    let range = children[start].range().start..children[end - 1].range().end;
    Some(BlockContext {
        kind: DocumentContextKind::Paragraph,
        range,
        heading_level: None,
    })
}

fn is_block_boundary(kind: SyntaxKind) -> bool {
    kind == SyntaxKind::Parbreak || explicit_block_kind(kind).is_some()
}

fn range_has_enclosing_node(root: &LinkedNode, range: &Range<usize>, kind: SyntaxKind) -> bool {
    let probe = range.start;
    let Some(leaf) = root
        .leaf_at(probe, Side::After)
        .or_else(|| root.leaf_at(probe, Side::Before))
    else {
        return false;
    };
    let mut current = attached_label_source_owner_node(&leaf).or(Some(leaf));
    while let Some(node) = current {
        let node_range = document_target_source_range(&node);
        if node.kind() == kind && node_range.start <= range.start && range.end <= node_range.end {
            return true;
        }
        current = node.parent().cloned();
    }
    false
}

fn source_range(
    source: &Source,
    file_path: &str,
    range: Range<usize>,
) -> Result<SourceRange, SourceMappingError> {
    Ok(SourceRange {
        file_path: file_path.to_owned(),
        start: position_for_offset(source, file_path, range.start)?,
        end: position_for_offset(source, file_path, range.end)?,
    })
}

#[cfg(test)]
mod tests {
    use typst::syntax::Source;

    use super::{inspect_document_context, inspect_document_context_with_structural_actions};
    use crate::{DocumentContextKind, DocumentContextStyle};

    const FILE: &str = "/workspace/main.typ";

    #[test]
    fn identifies_ast_owned_blocks_and_heading_levels() {
        let text = "Intro text\ncontinues here\n\n== Heading\n\n- item\n+ enum\n/ term: detail\n\n$ x + y $\n";
        let source = Source::detached(text);

        let paragraph = inspect_document_context(&source, FILE, 2, 2)
            .unwrap()
            .unwrap();
        assert_eq!(paragraph.kind, DocumentContextKind::Paragraph);
        assert_eq!(
            &text[paragraph.range.start.offset..paragraph.range.end.offset],
            "Intro text\ncontinues here"
        );

        let heading_offset = text.find("Heading").unwrap();
        let heading = inspect_document_context(&source, FILE, heading_offset, heading_offset)
            .unwrap()
            .unwrap();
        assert_eq!(heading.kind, DocumentContextKind::Heading);
        assert_eq!(heading.heading_level, Some(2));

        for (needle, expected) in [
            ("item", DocumentContextKind::BulletList),
            ("enum", DocumentContextKind::NumberedList),
            ("term", DocumentContextKind::TermList),
            ("x + y", DocumentContextKind::Math),
        ] {
            let offset = text.find(needle).unwrap();
            assert_eq!(
                inspect_document_context(&source, FILE, offset, offset)
                    .unwrap()
                    .unwrap()
                    .kind,
                expected
            );
        }
    }

    #[test]
    fn treats_an_attached_label_as_part_of_its_heading_context() {
        let text = "=== Topics <topics>\nBody\n";
        let source = Source::detached(text);
        let heading_end = text.find('\n').unwrap();

        let heading = inspect_document_context(&source, FILE, 0, heading_end)
            .unwrap()
            .unwrap();

        assert_eq!(heading.kind, DocumentContextKind::Heading);
        assert_eq!(heading.heading_level, Some(3));
        assert_eq!(
            &text[heading.range.start.offset..heading.range.end.offset],
            "=== Topics <topics>"
        );

        let structural =
            inspect_document_context_with_structural_actions(&source, FILE, 0, heading_end, true)
                .unwrap()
                .unwrap();
        assert_eq!(
            structural.structural_actions.as_ref().map(|actions| (
                actions.range.start.offset,
                actions.range.end.offset,
                actions.duplicate_below,
            )),
            Some((0, heading_end, true))
        );
    }

    #[test]
    fn keeps_labels_attached_to_other_ast_owned_blocks() {
        for (text, expected_kind) in [
            ("Paragraph <paragraph>", DocumentContextKind::Paragraph),
            ("$ x + y $ <equation>\n", DocumentContextKind::Math),
            ("- Item <item>\n", DocumentContextKind::BulletList),
            ("```typ\nvalue\n``` <raw>\n", DocumentContextKind::Raw),
        ] {
            let source = Source::detached(text);
            let end = text.trim_end().len();
            let context = inspect_document_context(&source, FILE, 0, end)
                .unwrap()
                .unwrap();

            assert_eq!(context.kind, expected_kind, "source: {text:?}");
            assert_eq!(context.range.start.offset, 0, "source: {text:?}");
            assert_eq!(context.range.end.offset, end, "source: {text:?}");
        }
    }

    #[test]
    fn keeps_style_state_on_a_labeled_inline_owner() {
        let text = "*Strong* <strong>";
        let source = Source::detached(text);
        let context = inspect_document_context(&source, FILE, 0, text.len())
            .unwrap()
            .unwrap();

        assert_eq!(context.kind, DocumentContextKind::Paragraph);
        assert_eq!(context.styles, vec![DocumentContextStyle::Strong]);
    }

    #[test]
    fn reports_selection_style_and_mixed_blocks_without_source_guessing() {
        let text = "A *strong _nested_* value.\n\n= Heading\n";
        let source = Source::detached(text);
        let nested_start = text.find("nested").unwrap();
        let nested_end = nested_start + "nested".len();
        let nested = inspect_document_context(&source, FILE, nested_start, nested_end)
            .unwrap()
            .unwrap();
        assert_eq!(nested.kind, DocumentContextKind::Paragraph);
        assert_eq!(
            nested.styles,
            vec![DocumentContextStyle::Strong, DocumentContextStyle::Emphasis]
        );

        let mixed = inspect_document_context(&source, FILE, 0, text.len() - 1)
            .unwrap()
            .unwrap();
        assert_eq!(mixed.kind, DocumentContextKind::Mixed);
    }

    #[test]
    fn leaves_paragraph_breaks_to_the_placeholder_anchor_path() {
        let text = "Alpha\n\nBeta";
        let source = Source::detached(text);
        let blank = text.find("\n\n").unwrap() + 1;
        assert!(
            inspect_document_context(&source, FILE, blank, blank)
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn summarizes_an_exact_function_call_from_the_typst_ast() {
        let text = "#stack(dir: ltr, spacing: 0.5em, [One], [Two])";
        let source = Source::detached(text);
        let context =
            inspect_document_context_with_structural_actions(&source, FILE, 0, text.len(), true)
                .unwrap()
                .unwrap();
        assert_eq!(
            context.structural_actions.as_ref().map(|actions| (
                actions.duplicate_below,
                actions.insert_below,
                actions.delete
            )),
            Some((true, true, true))
        );
        let crate::DocumentSemanticSelection::FunctionCall { callee, arguments } =
            context.semantic_selection.unwrap();

        assert_eq!(callee, "stack");
        assert_eq!(arguments.len(), 4);
        assert_eq!(
            arguments[0].kind,
            crate::DocumentFunctionArgumentKind::Named
        );
        assert_eq!(arguments[0].name.as_deref(), Some("dir"));
        assert_eq!(arguments[0].preview, "dir: ltr");
        assert_eq!(arguments[0].value_preview, "ltr");
        assert!(!arguments[0].value_truncated);
        assert_eq!(
            arguments[2].kind,
            crate::DocumentFunctionArgumentKind::Content
        );
        assert_eq!(arguments[2].preview, "[One]");
        assert_eq!(arguments[2].value_preview, "[One]");

        let adjacent_text = "#cols[Column one][Column two]";
        let adjacent_source = Source::detached(adjacent_text);
        let adjacent = inspect_document_context_with_structural_actions(
            &adjacent_source,
            FILE,
            0,
            adjacent_text.len(),
            true,
        )
        .unwrap()
        .unwrap();
        let crate::DocumentSemanticSelection::FunctionCall { callee, arguments } =
            adjacent.semantic_selection.unwrap();
        assert_eq!(callee, "cols");
        assert_eq!(arguments.len(), 2);
        assert!(
            arguments
                .iter()
                .all(|argument| argument.kind == crate::DocumentFunctionArgumentKind::Content)
        );

        let trailing_text = "#stack(dir: ltr, spacing: 0.5em)[One]";
        let trailing_source = Source::detached(trailing_text);
        let trailing = inspect_document_context_with_structural_actions(
            &trailing_source,
            FILE,
            0,
            trailing_text.len(),
            true,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            trailing.structural_actions.as_ref().map(|actions| (
                actions.duplicate_below,
                actions.insert_below,
                actions.delete
            )),
            Some((true, true, true))
        );
    }

    #[test]
    fn exposes_nested_function_node_actions_without_reclassifying_the_outer_block() {
        let positional_call = "chalk-card([Properties], [
    - Connected
    - A spanning tree
  ], accent: palette.accent)";
        let positional_text =
            format!("#cols(columns: (1fr, 1fr), gutter: 1em,\n  {positional_call},\n)");
        assert_nested_function_actions(&positional_text, positional_call, false);

        let content_call = "#chalk-card([Properties], [
    - Connected
    - A spanning tree
  ], accent: palette.accent)";
        let content_text = format!("#cols[\n  {content_call}\n]");
        assert_nested_function_actions(&content_text, content_call, true);
    }

    #[test]
    fn skips_structural_node_projection_for_default_context_inspection() {
        let text = "#stack(dir: ltr, spacing: 0.5em)[One]";
        let source = Source::detached(text);
        let context = inspect_document_context(&source, FILE, 0, text.len())
            .unwrap()
            .unwrap();

        assert!(context.semantic_selection.is_some());
        assert!(context.structural_actions.is_none());
    }

    fn assert_nested_function_actions(text: &str, call: &str, insert_below: bool) {
        let source = Source::detached(text);
        let start = text.find(call).unwrap();
        let end = start + call.len();
        let context =
            inspect_document_context_with_structural_actions(&source, FILE, start, end, true)
                .unwrap()
                .unwrap();

        assert!(matches!(
            context.semantic_selection,
            Some(crate::DocumentSemanticSelection::FunctionCall { .. })
        ));
        let actions = context.structural_actions.unwrap();
        assert_eq!(
            &text[actions.range.start.offset..actions.range.end.offset],
            call
        );
        assert!(actions.duplicate_below);
        assert_eq!(actions.insert_below, insert_below);
        assert_eq!(actions.delete, insert_below);
    }
}
