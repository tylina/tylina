use typst::syntax::{
    LinkedNode, SyntaxKind,
    ast::{self, AstNode},
};

use crate::types::DocumentTargetDirection;

pub(crate) fn document_term_item_at_deletion_boundary<'a>(
    root: &LinkedNode<'a>,
    caret_offset: usize,
    direction: DocumentTargetDirection,
) -> Option<LinkedNode<'a>> {
    if !matches!(
        direction,
        DocumentTargetDirection::Left | DocumentTargetDirection::Right
    ) {
        return None;
    }

    find_term_item_at_deletion_boundary(root, caret_offset, direction)
}

fn find_term_item_at_deletion_boundary<'a>(
    node: &LinkedNode<'a>,
    caret_offset: usize,
    direction: DocumentTargetDirection,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(term_item) =
            find_term_item_at_deletion_boundary(&child, caret_offset, direction)
        {
            return Some(term_item);
        }
    }

    let term_item = node.cast::<ast::TermItem>()?;
    let description = term_item.description().to_untyped();
    let description_is_empty = description.children().all(|child| child.kind().is_trivia());
    let protects_term_structure = match direction {
        DocumentTargetDirection::Left => description_is_empty && node.range().end == caret_offset,
        DocumentTargetDirection::Right => node
            .children()
            .find(|child| child.kind() == SyntaxKind::Colon)
            .is_some_and(|colon| colon.range().start == caret_offset),
        DocumentTargetDirection::Up | DocumentTargetDirection::Down => false,
    };
    protects_term_structure.then(|| node.clone())
}
