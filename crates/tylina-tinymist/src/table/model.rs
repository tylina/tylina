use std::collections::BTreeSet;

use super::{MAX_COLUMNS, MAX_ROWS, TableEditorModel};
use crate::SourceMappingError;

pub(super) fn validate_model(model: &TableEditorModel) -> Result<(), SourceMappingError> {
    if model.columns == 0 || model.columns > MAX_COLUMNS {
        return Err(SourceMappingError::new(format!(
            "a table must have between 1 and {MAX_COLUMNS} columns"
        )));
    }
    if model.rows.is_empty() || model.rows.len() > MAX_ROWS {
        return Err(SourceMappingError::new(format!(
            "a table must have between 1 and {MAX_ROWS} rows"
        )));
    }
    if model.header_rows > model.rows.len() {
        return Err(SourceMappingError::new(
            "table header rows cannot exceed the table row count",
        ));
    }
    if model.rows.iter().any(|row| row.len() != model.columns) {
        return Err(SourceMappingError::new(
            "every table row must match the table column count",
        ));
    }
    if !model.cell_modes.is_empty()
        && (model.cell_modes.len() != model.rows.len()
            || model
                .cell_modes
                .iter()
                .any(|row| row.len() != model.columns))
    {
        return Err(SourceMappingError::new(
            "table cell modes must match the table dimensions",
        ));
    }
    if !model.column_track_origins.is_empty() && model.column_track_origins.len() != model.columns {
        return Err(SourceMappingError::new(
            "table column track origins must match the table column count",
        ));
    }
    if !model.cell_source_origins.is_empty()
        && (model.cell_source_origins.len() != model.rows.len()
            || model
                .cell_source_origins
                .iter()
                .any(|row| row.len() != model.columns))
    {
        return Err(SourceMappingError::new(
            "table cell source origins must match the table dimensions",
        ));
    }
    let mut occupied = BTreeSet::new();
    for span in &model.spans {
        let row_end = span.row.checked_add(span.rowspan);
        let column_end = span.column.checked_add(span.colspan);
        if span.rowspan == 0
            || span.colspan == 0
            || (span.rowspan == 1 && span.colspan == 1)
            || row_end.is_none_or(|end| end > model.rows.len())
            || column_end.is_none_or(|end| end > model.columns)
        {
            return Err(SourceMappingError::new(
                "a merged table cell must have a valid in-bounds span",
            ));
        }
        let row_end = row_end.expect("validated merged cell row end");
        let column_end = column_end.expect("validated merged cell column end");
        if span.row < model.header_rows && row_end > model.header_rows {
            return Err(SourceMappingError::new(
                "a merged table cell cannot cross the table header boundary",
            ));
        }
        for row in span.row..row_end {
            for column in span.column..column_end {
                if !occupied.insert((row, column)) {
                    return Err(SourceMappingError::new("merged table cells cannot overlap"));
                }
                if (row != span.row || column != span.column) && !model.rows[row][column].is_empty()
                {
                    return Err(SourceMappingError::new(
                        "covered table cells must not contain hidden source",
                    ));
                }
            }
        }
    }
    Ok(())
}
