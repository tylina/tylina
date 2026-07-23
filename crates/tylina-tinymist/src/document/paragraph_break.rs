use typst::syntax::{LinkedNode, Side, Source, SyntaxKind};

use crate::{
    SourceMappingError,
    source::position_for_offset,
    types::{
        DocumentTarget, DocumentTargetContext, DocumentTargetDirection, DocumentTargetKind,
        SourceRange,
    },
};

pub(crate) fn document_paragraph_break_deletion_target(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    caret_offset: usize,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    if context.selected_start_offset != context.selected_end_offset
        || context.direction != DocumentTargetDirection::Left
    {
        return Ok(None);
    }

    let Some(paragraph_break) = root.leaf_at(caret_offset, Side::Before) else {
        return Ok(None);
    };
    let range = paragraph_break.range();
    if paragraph_break.kind() != SyntaxKind::Parbreak
        || range.start >= caret_offset
        || caret_offset > range.end
    {
        return Ok(None);
    }

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: SourceRange {
            file_path: file_path.to_owned(),
            start: position_for_offset(source, file_path, range.start)?,
            end: position_for_offset(source, file_path, caret_offset)?,
        },
        paired: None,
        open_ended: false,
    }))
}
