use std::path::Path;

use crate::{
    CompiledMappingSnapshot, DocumentSelectAllScope, DocumentSelectionLadderRange,
    SourceMappingError,
    rendered::selection_ladder_ranges_for_source_range,
    source::{normalize_source_range, position_for_offset},
};

impl CompiledMappingSnapshot {
    pub fn selection_ladder_for_source_range(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<Vec<DocumentSelectionLadderRange>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let file_path = self.path_for_id(source.id())?;
        let selection = normalize_source_range(start_offset, end_offset, source.text().len());

        let mut ranges =
            selection_ladder_ranges_for_source_range(&source, selection.start, selection.end)
                .into_iter()
                .map(|candidate| {
                    Ok(DocumentSelectionLadderRange {
                        file_path: file_path.clone(),
                        start: position_for_offset(&source, &file_path, candidate.range.start)?,
                        end: position_for_offset(&source, &file_path, candidate.range.end)?,
                        select_all_scope: candidate.select_all_scope,
                        clipboard_text: candidate.clipboard_text,
                    })
                })
                .collect::<Result<Vec<_>, SourceMappingError>>()?;

        if let Ok(inspection) =
            self.inspect_table_for_source_range(&file_path, selection.start, selection.end)
        {
            let clipboard_text = inspection.clipboard_text.clone();
            if inspection.existing
                && let Some(range) = inspection.range
                && range.file_path == file_path
                && range.start.offset <= selection.start
                && selection.end <= range.end.offset
            {
                ranges.push(DocumentSelectionLadderRange {
                    file_path: range.file_path,
                    start: range.start,
                    end: range.end,
                    select_all_scope: Some(DocumentSelectAllScope::Structure),
                    clipboard_text,
                });
            }
        }

        sort_and_merge_ranges(&mut ranges);
        Ok(ranges)
    }
}

fn sort_and_merge_ranges(ranges: &mut Vec<DocumentSelectionLadderRange>) {
    ranges.sort_by(|left, right| {
        range_length(left)
            .cmp(&range_length(right))
            .then_with(|| left.start.offset.cmp(&right.start.offset))
            .then_with(|| left.end.offset.cmp(&right.end.offset))
    });

    let mut merged: Vec<DocumentSelectionLadderRange> = Vec::with_capacity(ranges.len());
    for range in ranges.drain(..) {
        if let Some(previous) = merged.last_mut()
            && same_range(previous, &range)
        {
            if previous.clipboard_text.is_none() {
                previous.clipboard_text = range.clipboard_text;
            }
            previous.select_all_scope =
                stronger_scope(previous.select_all_scope, range.select_all_scope);
            continue;
        }
        merged.push(range);
    }
    *ranges = merged;
}

fn range_length(range: &DocumentSelectionLadderRange) -> usize {
    range.end.offset.saturating_sub(range.start.offset)
}

fn same_range(left: &DocumentSelectionLadderRange, right: &DocumentSelectionLadderRange) -> bool {
    left.file_path == right.file_path
        && left.start.offset == right.start.offset
        && left.end.offset == right.end.offset
}

fn stronger_scope(
    left: Option<DocumentSelectAllScope>,
    right: Option<DocumentSelectAllScope>,
) -> Option<DocumentSelectAllScope> {
    if left == Some(DocumentSelectAllScope::Structure)
        || right == Some(DocumentSelectAllScope::Structure)
    {
        Some(DocumentSelectAllScope::Structure)
    } else {
        left.or(right)
    }
}
