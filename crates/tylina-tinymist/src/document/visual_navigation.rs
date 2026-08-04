use typst::syntax::{LinkedNode, Side, Source, SyntaxKind};

use super::inline_markup::document_inline_markup_leaf_is_transparent;
use super::paragraph_break::document_paragraph_break_is_at_content_block_boundary;
use crate::{source::nearest_char_boundary, types::DocumentTargetDirection};

pub(crate) fn document_visual_text_path_is_transparent(
    source: &Source,
    root: &LinkedNode,
    origin_offset: usize,
    destination_offset: usize,
    direction: DocumentTargetDirection,
) -> bool {
    let origin_offset = nearest_char_boundary(source.text(), origin_offset);
    let destination_offset = nearest_char_boundary(source.text(), destination_offset);
    let advances_in_source_order = match direction {
        DocumentTargetDirection::Up => destination_offset < origin_offset,
        DocumentTargetDirection::Down => destination_offset > origin_offset,
        DocumentTargetDirection::Left | DocumentTargetDirection::Right => false,
    };
    if !advances_in_source_order {
        return false;
    }

    let path_start = origin_offset.min(destination_offset);
    let path_end = origin_offset.max(destination_offset);
    let mut leaf = root
        .leaf_at(path_start, Side::After)
        .or_else(|| root.leaf_at(path_start, Side::Before));

    while let Some(current) = leaf {
        let range = current.range();
        if range.start >= path_end {
            return true;
        }
        if path_start < range.end
            && range.start < path_end
            && !is_transparent_visual_text_path_leaf(&current)
        {
            return false;
        }
        if range.end >= path_end {
            return true;
        }
        leaf = current.next_leaf();
    }

    false
}

fn is_transparent_visual_text_path_leaf(leaf: &LinkedNode) -> bool {
    match leaf.kind() {
        SyntaxKind::Text | SyntaxKind::Link | SyntaxKind::Space => true,
        SyntaxKind::Parbreak => !document_paragraph_break_is_at_content_block_boundary(leaf),
        SyntaxKind::Escape | SyntaxKind::Shorthand | SyntaxKind::SmartQuote => leaf
            .parent()
            .is_some_and(|parent| parent.kind() == SyntaxKind::Markup),
        _ => document_inline_markup_leaf_is_transparent(leaf),
    }
}
