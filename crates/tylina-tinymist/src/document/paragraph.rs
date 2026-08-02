use std::ops::Range;

use typst::syntax::{LinkedNode, SyntaxKind};

/// Returns the AST-owned paragraph containing `node`.
///
/// Typst represents a markup body as a flat sequence separated by `Parbreak`
/// nodes. This keeps paragraph ownership in the parser layer while treating
/// headings, lists, raw blocks, and equations as their own semantic blocks.
pub(crate) fn document_paragraph_range_for_node(node: &LinkedNode<'_>) -> Option<Range<usize>> {
    let mut direct_child = node.clone();
    let markup = loop {
        let parent = direct_child.parent()?;
        if is_document_content_markup(parent) {
            break parent;
        }
        direct_child = parent.clone();
    };
    let children = markup.children().collect::<Vec<_>>();
    let index = children
        .iter()
        .position(|candidate| std::ptr::eq(candidate.get(), direct_child.get()))?;
    if is_paragraph_boundary(children[index].kind()) {
        return None;
    }

    let mut start = index;
    while start > 0 && !is_paragraph_boundary(children[start - 1].kind()) {
        start -= 1;
    }
    let mut end = index + 1;
    while end < children.len() && !is_paragraph_boundary(children[end].kind()) {
        end += 1;
    }

    let mut starts_after_statement = false;
    while start < end
        && children[start].kind() == SyntaxKind::Space
        && start > 0
        && children[start - 1].kind().is_stmt()
    {
        starts_after_statement = true;
        start += 1;
    }
    let ends_before_statement = end < children.len() && children[end].kind().is_stmt();
    while start < end
        && children[end - 1].kind() == SyntaxKind::Space
        && (starts_after_statement || ends_before_statement)
    {
        end -= 1;
    }
    if start == end {
        return None;
    }

    Some(children[start].range().start..children[end - 1].range().end)
}

pub(crate) fn is_document_content_markup(node: &LinkedNode<'_>) -> bool {
    node.kind() == SyntaxKind::Markup
        && node
            .parent()
            .is_none_or(|parent| parent.kind() == SyntaxKind::ContentBlock)
}

fn is_paragraph_boundary(kind: SyntaxKind) -> bool {
    kind == SyntaxKind::Parbreak
        || kind.is_stmt()
        || matches!(
            kind,
            SyntaxKind::Heading
                | SyntaxKind::ListItem
                | SyntaxKind::EnumItem
                | SyntaxKind::TermItem
                | SyntaxKind::Raw
                | SyntaxKind::Equation
        )
}

#[cfg(test)]
mod tests {
    use typst::syntax::{LinkedNode, Side, Source};

    use super::document_paragraph_range_for_node;

    #[test]
    fn keeps_source_lines_without_a_parbreak_in_one_paragraph() {
        let text = "First source line\ncontinues here\n\nSecond paragraph";
        let source = Source::detached(text);
        let root = LinkedNode::new(source.root());
        let caret = text.find("continues").unwrap();
        let leaf = root.leaf_at(caret, Side::After).unwrap();

        let range = document_paragraph_range_for_node(&leaf).unwrap();

        assert_eq!(&text[range], "First source line\ncontinues here");
    }

    #[test]
    fn starts_plain_text_after_top_level_code_statements() {
        let text =
            "#set page(width: 260pt)\n#set text(size: 14pt)\n中文段落 English mixed words.\n";
        let source = Source::detached(text);
        let root = LinkedNode::new(source.root());
        let caret = text.find("English").unwrap();
        let leaf = root.leaf_at(caret, Side::After).unwrap();

        let range = document_paragraph_range_for_node(&leaf).unwrap();

        assert_eq!(&text[range], "中文段落 English mixed words.");
    }

    #[test]
    fn stops_before_the_next_paragraph_inside_a_content_block() {
        let text = "#block[\n  First paragraph\n\n  Second paragraph\n]";
        let source = Source::detached(text);
        let root = LinkedNode::new(source.root());
        let caret = text.find("First").unwrap();
        let leaf = root.leaf_at(caret, Side::After).unwrap();

        let range = document_paragraph_range_for_node(&leaf).unwrap();

        assert!(text[range.clone()].contains("First paragraph"));
        assert!(!text[range].contains("Second paragraph"));
    }

    #[test]
    fn uses_the_outer_paragraph_instead_of_inline_markup_content() {
        let text = "#block[\n  *Keyword:* concise.\n\n  Second paragraph.\n]";
        let source = Source::detached(text);
        let root = LinkedNode::new(source.root());
        let caret = text.find("Keyword").unwrap();
        let leaf = root.leaf_at(caret, Side::After).unwrap();

        let range = document_paragraph_range_for_node(&leaf).unwrap();

        assert_eq!(&text[range], "\n  *Keyword:* concise.");
    }
}
