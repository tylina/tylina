use std::ops::Range;

use crate::{CompiledMappingSnapshot, SourceMappingError, SourcePosition, SourceRange};
use typst::syntax::Source;

impl CompiledMappingSnapshot {
    pub(crate) fn path_for_id(
        &self,
        file_id: typst::syntax::FileId,
    ) -> Result<String, SourceMappingError> {
        if let Some(path) = self.protocol_source_paths.get(&file_id) {
            return Ok(path.clone());
        }
        let path = self
            .artifact
            .world()
            .path_for_id(file_id)
            .map_err(|err| {
                SourceMappingError::new(format!("failed to resolve source path: {err}"))
            })?
            .to_err()
            .map_err(|err| {
                SourceMappingError::new(format!("source path is not physical: {err}"))
            })?;
        Ok(path.to_string_lossy().into_owned())
    }

    pub(crate) fn source_range_for_offsets(
        &self,
        source: &Source,
        range: Range<usize>,
    ) -> Result<SourceRange, SourceMappingError> {
        let file_path = self.path_for_id(source.id())?;
        Ok(SourceRange {
            file_path: file_path.clone(),
            start: position_for_offset(source, &file_path, range.start)?,
            end: position_for_offset(source, &file_path, range.end)?,
        })
    }
}

pub(crate) fn position_for_offset(
    source: &Source,
    path: &str,
    offset: usize,
) -> Result<SourcePosition, SourceMappingError> {
    let line = source
        .lines()
        .byte_to_line(offset)
        .ok_or_else(|| SourceMappingError::new(format!("invalid source offset: {offset}")))?;
    let column = source
        .lines()
        .byte_to_column(offset)
        .ok_or_else(|| SourceMappingError::new(format!("invalid source offset: {offset}")))?;
    Ok(SourcePosition {
        path: path.to_owned(),
        line,
        column,
        offset,
    })
}

pub(crate) fn has_blank_line_between(source: &str, left_end: usize, right_start: usize) -> bool {
    let separator = source.get(left_end..right_start).unwrap_or_default();
    let mut newline_count = 0;

    for character in separator.chars() {
        if character == '\n' {
            newline_count += 1;
            if newline_count >= 2 {
                return true;
            }
        }
    }

    false
}

pub(crate) fn source_ranges_touch(left: &Range<usize>, right: &Range<usize>) -> bool {
    left.start <= right.end && right.start <= left.end
}

pub(crate) fn source_line_bounds(source_text: &str, cursor: usize) -> (usize, usize) {
    let line_start = source_text[..cursor]
        .rfind('\n')
        .map(|offset| offset + 1)
        .unwrap_or(0);
    let line_end = source_text[cursor..]
        .find('\n')
        .map(|offset| cursor + offset)
        .unwrap_or(source_text.len());

    (line_start, line_end)
}

pub(crate) fn previous_char_boundary(source: &str, offset: usize) -> usize {
    let offset = nearest_char_boundary(source, offset);
    source[..offset]
        .char_indices()
        .last()
        .map(|(index, _)| index)
        .unwrap_or(offset)
}

pub(crate) fn next_char_boundary(source: &str, offset: usize) -> usize {
    let offset = nearest_char_boundary(source, offset);
    source[offset..]
        .chars()
        .next()
        .map(|character| offset + character.len_utf8())
        .unwrap_or(offset)
}

pub(crate) fn source_range_contains_cursor(range: &Range<usize>, cursor: usize) -> bool {
    range.start <= cursor && cursor < range.end
}

pub(crate) fn source_range_contains_cursor_or_end(range: &Range<usize>, cursor: usize) -> bool {
    range.start <= cursor && cursor <= range.end
}

pub(crate) fn range_contains_offset(range: &Range<usize>, offset: usize) -> bool {
    range.start <= offset && offset <= range.end
}

pub(crate) fn range_contains_range(outer: &Range<usize>, inner: &Range<usize>) -> bool {
    outer.start <= inner.start && inner.end <= outer.end
}

pub(crate) fn source_range_with_leading_code_marker(
    source_text: &str,
    range: Range<usize>,
) -> Range<usize> {
    if range.start > 0 && source_text.as_bytes().get(range.start - 1) == Some(&b'#') {
        range.start - 1..range.end
    } else {
        range
    }
}

pub(crate) fn normalize_source_range(
    start_offset: usize,
    end_offset: usize,
    source_len: usize,
) -> Range<usize> {
    let start = start_offset.min(source_len);
    let end = end_offset.min(source_len);
    if start <= end { start..end } else { end..start }
}

pub(crate) fn selection_probe_offset(source_text: &str, selection: &Range<usize>) -> usize {
    if selection.start == selection.end {
        return nearest_char_boundary(source_text, selection.start);
    }

    let mut probe = selection.start.saturating_add(1).min(selection.end);
    while probe < selection.end && !source_text.is_char_boundary(probe) {
        probe += 1;
    }
    nearest_char_boundary(source_text, probe)
}

pub(crate) fn nearest_char_boundary(source_text: &str, offset: usize) -> usize {
    let mut offset = offset.min(source_text.len());
    while offset > 0 && !source_text.is_char_boundary(offset) {
        offset -= 1;
    }
    offset
}

pub(crate) fn range_intersects(left: &Range<usize>, right: &Range<usize>) -> bool {
    left.start < right.end && right.start < left.end
}

pub(crate) fn is_valid_source_range(source: &str, start_offset: usize, end_offset: usize) -> bool {
    start_offset <= end_offset
        && end_offset <= source.len()
        && source.is_char_boundary(start_offset)
        && source.is_char_boundary(end_offset)
}

pub(crate) fn validate_source_range(
    source: &str,
    start_offset: usize,
    end_offset: usize,
) -> Result<(), SourceMappingError> {
    if !is_valid_source_range(source, start_offset, end_offset) {
        return Err(SourceMappingError::new(
            "source range is not a valid UTF-8 source range",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{is_valid_source_range, validate_source_range};

    #[test]
    fn source_range_validation_covers_utf8_boundaries_and_extents() {
        let source = "a中🙂z"; // byte len 9: 0(a) 1-4(中) 4-8(🙂) 8(z) 9(end)
        assert_eq!(source.len(), 9);

        for offset in [0, 1, 4, 8, 9] {
            assert!(is_valid_source_range(source, offset, offset));
            assert!(validate_source_range(source, 0, offset).is_ok());
            assert!(validate_source_range(source, offset, 9).is_ok());
        }

        for offset in [2, 3, 5, 6, 7] {
            assert!(!is_valid_source_range(source, offset, 9));
            assert!(!is_valid_source_range(source, 0, offset));
            assert!(validate_source_range(source, offset, offset).is_err());
        }

        assert!(validate_source_range(source, 8, 4).is_err()); // start > end
        assert!(validate_source_range(source, 0, 10).is_err()); // end > len
        assert!(validate_source_range(source, 10, 11).is_err()); // start > len
    }
}
