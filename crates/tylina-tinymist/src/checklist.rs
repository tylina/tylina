use std::path::Path;

use serde::{Deserialize, Serialize};
use typst::syntax::Source;

use crate::{CompiledMappingSnapshot, SourceEditPlan, SourceMappingError};

const CHEQ_PACKAGE: &str = "@preview/cheq:0.3.0";
const MAX_CHECKLIST_ITEMS: usize = 200;
const MAX_CHECKLIST_TEXT_BYTES: usize = 1_000_000;

#[derive(Debug, Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ChecklistItemStatus {
    Unchecked,
    Checked,
    InProgress,
    Canceled,
}

impl ChecklistItemStatus {
    fn marker(self) -> &'static str {
        match self {
            Self::Unchecked => " ",
            Self::Checked => "x",
            Self::InProgress => "/",
            Self::Canceled => "-",
        }
    }
}

#[derive(Debug, Clone, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChecklistItem {
    pub status: ChecklistItemStatus,
    pub text: String,
}

#[derive(Debug, Clone, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChecklistEditorModel {
    pub items: Vec<ChecklistItem>,
    pub light: bool,
}

impl Default for ChecklistEditorModel {
    fn default() -> Self {
        Self {
            items: vec![
                ChecklistItem {
                    status: ChecklistItemStatus::Unchecked,
                    text: "Plan the task".into(),
                },
                ChecklistItem {
                    status: ChecklistItemStatus::InProgress,
                    text: "Work in progress".into(),
                },
                ChecklistItem {
                    status: ChecklistItemStatus::Checked,
                    text: "Completed item".into(),
                },
            ],
            light: false,
        }
    }
}

impl CompiledMappingSnapshot {
    pub fn prepare_checklist_insertion(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
        model: &ChecklistEditorModel,
    ) -> Result<SourceEditPlan, SourceMappingError> {
        let source = self
            .artifact
            .world()
            .source_by_path(file_path.as_ref())
            .map_err(|error| {
                SourceMappingError::new(format!("failed to resolve source: {error}"))
            })?;
        validate_range(source.text(), start_offset, end_offset)?;

        Ok(SourceEditPlan {
            replacement: create_checklist_source(model)?,
            trailing_separator: None,
            selection_offset: None,
            replace_start_offset: None,
            replace_end_offset: None,
            document_input_state: None,
        })
    }
}

pub fn create_checklist_source(model: &ChecklistEditorModel) -> Result<String, SourceMappingError> {
    validate_model(model)?;
    let mut source = format!(
        "#{{\n  import \"{CHEQ_PACKAGE}\": checklist\n  show: checklist.with(light: {})\n  [\n",
        model.light
    );
    for item in &model.items {
        source.push_str("    - [");
        source.push_str(item.status.marker());
        source.push_str("] #text(");
        source.push_str(&encode_typst_string(&item.text));
        source.push_str(")\n");
    }
    source.push_str("  ]\n}");

    let parsed = Source::detached(&source);
    let (errors, _) = parsed.root().errors_and_warnings();
    if let Some(error) = errors.first() {
        return Err(SourceMappingError::new(format!(
            "generated invalid Typst checklist source: {}",
            error.message
        )));
    }
    Ok(source)
}

fn encode_typst_string(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len() + 2);
    encoded.push('"');
    for character in value.chars() {
        match character {
            '"' => encoded.push_str("\\\""),
            '\\' => encoded.push_str("\\\\"),
            '\n' => encoded.push_str("\\n"),
            '\r' => encoded.push_str("\\r"),
            '\t' => encoded.push_str("\\t"),
            character => encoded.push(character),
        }
    }
    encoded.push('"');
    encoded
}

fn validate_model(model: &ChecklistEditorModel) -> Result<(), SourceMappingError> {
    if model.items.is_empty() {
        return Err(SourceMappingError::new(
            "a visual checklist must contain at least one item",
        ));
    }
    if model.items.len() > MAX_CHECKLIST_ITEMS {
        return Err(SourceMappingError::new(
            "the visual checklist exceeds the item limit",
        ));
    }
    let text_bytes = model
        .items
        .iter()
        .map(|item| item.text.len())
        .sum::<usize>();
    if text_bytes > MAX_CHECKLIST_TEXT_BYTES {
        return Err(SourceMappingError::new(
            "the visual checklist exceeds the text size limit",
        ));
    }
    Ok(())
}

fn validate_range(source: &str, start: usize, end: usize) -> Result<(), SourceMappingError> {
    if start > end
        || end > source.len()
        || !source.is_char_boundary(start)
        || !source.is_char_boundary(end)
    {
        return Err(SourceMappingError::new(
            "checklist insertion range is not a valid UTF-8 source range",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{MemoryWorkspace, TinymistSourceMapper};

    const MAIN_FILE: &str = "/workspace/main.typ";

    #[test]
    fn generates_source_for_all_standard_cheq_statuses() {
        let source = create_checklist_source(&ChecklistEditorModel {
            items: vec![
                item(ChecklistItemStatus::Unchecked, "Todo"),
                item(ChecklistItemStatus::Checked, "Done"),
                item(ChecklistItemStatus::InProgress, "Working"),
                item(ChecklistItemStatus::Canceled, "Canceled"),
            ],
            light: true,
        })
        .unwrap();

        assert!(source.contains("@preview/cheq:0.3.0"));
        assert!(source.contains("checklist.with(light: true)"));
        assert!(source.contains("- [ ] #text(\"Todo\")"));
        assert!(source.contains("- [x] #text(\"Done\")"));
        assert!(source.contains("- [/] #text(\"Working\")"));
        assert!(source.contains("- [-] #text(\"Canceled\")"));
    }

    #[test]
    fn generated_checklist_compiles_with_real_cheq() {
        let source = create_checklist_source(&ChecklistEditorModel::default()).unwrap();
        TinymistSourceMapper::compile(
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source),
        )
        .unwrap_or_else(|error| panic!("generated checklist should compile: {error}"));
    }

    #[test]
    fn encodes_task_text_as_plain_typst_content() {
        let source = create_checklist_source(&ChecklistEditorModel {
            items: vec![item(
                ChecklistItemStatus::Unchecked,
                "Use #set, [brackets], \\ and \"quotes\"\nnext line",
            )],
            light: false,
        })
        .unwrap();

        assert!(
            source.contains("#text(\"Use #set, [brackets], \\\\ and \\\"quotes\\\"\\nnext line\")")
        );
        TinymistSourceMapper::compile(
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source),
        )
        .unwrap_or_else(|error| panic!("escaped checklist text should compile: {error}"));
    }

    fn item(status: ChecklistItemStatus, text: &str) -> ChecklistItem {
        ChecklistItem {
            status,
            text: text.into(),
        }
    }
}
