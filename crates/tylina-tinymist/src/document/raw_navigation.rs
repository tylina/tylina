use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast};

use crate::{
    source::nearest_char_boundary,
    types::{DocumentTargetContext, DocumentTargetDirection},
};

pub(crate) fn document_block_raw_horizontal_navigation_offset(
    source: &Source,
    root: &LinkedNode,
    candidate_offset: usize,
    context: DocumentTargetContext,
) -> Option<usize> {
    if context.intent.is_some()
        || context.selected_start_offset != context.selected_end_offset
        || !matches!(
            context.direction,
            DocumentTargetDirection::Left | DocumentTargetDirection::Right
        )
    {
        return None;
    }

    let origin_offset = nearest_char_boundary(source.text(), context.selected_start_offset);
    let candidate_offset = nearest_char_boundary(source.text(), candidate_offset);
    let raw = block_raw_node_for_offset(root, origin_offset)?;
    let lines = raw
        .children()
        .filter(|child| child.kind() == SyntaxKind::Text)
        .collect::<Vec<_>>();
    let delimiters = raw
        .children()
        .filter(|child| child.kind() == SyntaxKind::RawDelim)
        .collect::<Vec<_>>();
    let current_index = lines.iter().position(|line| {
        line.range().start <= origin_offset && origin_offset <= line.range().end
    })?;
    let destination_offset = match context.direction {
        DocumentTargetDirection::Right if origin_offset == lines[current_index].range().end => {
            lines
                .get(current_index + 1)
                .map(|line| line.range().start)
                .or_else(|| delimiters.last().map(|delimiter| delimiter.range().end))?
        }
        DocumentTargetDirection::Left if origin_offset == lines[current_index].range().start => {
            current_index
                .checked_sub(1)
                .and_then(|index| lines.get(index))
                .map(|line| line.range().end)
                .or_else(|| delimiters.first().map(|delimiter| delimiter.range().start))?
        }
        DocumentTargetDirection::Up | DocumentTargetDirection::Down => return None,
        DocumentTargetDirection::Left | DocumentTargetDirection::Right => return None,
    };
    let candidate_crosses_separator = match context.direction {
        DocumentTargetDirection::Right => {
            origin_offset < destination_offset
                && origin_offset <= candidate_offset
                && candidate_offset <= destination_offset
        }
        DocumentTargetDirection::Left => {
            destination_offset < origin_offset
                && destination_offset <= candidate_offset
                && candidate_offset <= origin_offset
        }
        DocumentTargetDirection::Up | DocumentTargetDirection::Down => false,
    };

    (candidate_crosses_separator && candidate_offset != destination_offset)
        .then_some(destination_offset)
}

fn block_raw_node_for_offset<'a>(
    root: &LinkedNode<'a>,
    source_offset: usize,
) -> Option<LinkedNode<'a>> {
    [Side::Before, Side::After]
        .into_iter()
        .filter_map(|side| root.leaf_at(source_offset, side))
        .find_map(|leaf| {
            let mut current = Some(leaf);
            while let Some(node) = current {
                if node.kind() == SyntaxKind::Raw
                    && node.get().cast::<ast::Raw>().is_some_and(|raw| raw.block())
                {
                    return Some(node);
                }
                current = node.parent().cloned();
            }
            None
        })
}
