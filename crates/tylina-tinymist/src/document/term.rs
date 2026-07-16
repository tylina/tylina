use typst::syntax::{
    LinkedNode,
    ast::{self, AstNode},
};

use crate::types::DocumentTargetDirection;

pub(crate) fn document_empty_term_item_at_deletion_boundary<'a>(
    root: &LinkedNode<'a>,
    caret_offset: usize,
    direction: DocumentTargetDirection,
) -> Option<LinkedNode<'a>> {
    if !matches!(direction, DocumentTargetDirection::Left) {
        return None;
    }

    find_empty_term_item_ending_at(root, caret_offset)
}

fn find_empty_term_item_ending_at<'a>(
    node: &LinkedNode<'a>,
    caret_offset: usize,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        if let Some(term_item) = find_empty_term_item_ending_at(&child, caret_offset) {
            return Some(term_item);
        }
    }

    let term_item = node.cast::<ast::TermItem>()?;
    let description = term_item.description().to_untyped();
    let description_is_empty = description.children().all(|child| child.kind().is_trivia());
    let range = node.range();
    (description_is_empty && range.end == caret_offset).then(|| node.clone())
}
