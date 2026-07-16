use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind};

use crate::{
    DocumentContext, DocumentContextKind, DocumentContextStyle, SourceMappingError, SourceRange,
    source::{nearest_char_boundary, position_for_offset, previous_char_boundary},
};

pub(crate) fn inspect_document_context(
    source: &Source,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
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

    Ok(Some(DocumentContext {
        kind,
        range: source_range(source, file_path, range)?,
        heading_level,
        styles,
    }))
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

    let mut current = Some(leaf.clone());
    while let Some(node) = current {
        if let Some(kind) = explicit_block_kind(node.kind()) {
            let heading_level = (node.kind() == SyntaxKind::Heading).then(|| {
                node.children()
                    .find(|child| child.kind() == SyntaxKind::HeadingMarker)
                    .map_or(1, |marker| marker.len())
            });
            return Some(BlockContext {
                kind,
                range: node.range(),
                heading_level,
            });
        }
        current = node.parent().cloned();
    }

    paragraph_context(&leaf)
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
    let mut current = Some(leaf);
    while let Some(node) = current {
        let node_range = node.range();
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

    use super::inspect_document_context;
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
}
