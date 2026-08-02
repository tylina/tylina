use std::{ops::Range, path::Path};

use serde::{Deserialize, Serialize};
use typst::syntax::{LinkedNode, Source, ast};

use crate::{
    CompiledMappingSnapshot, SourceEditPlan, SourceMappingError, SourceRange, position_for_offset,
};

const MERMAID_RENDERER_PACKAGE: &str = "@preview/mmdr:0.2.2";
const DEFAULT_MERMAID_SOURCE: &str = "flowchart TD\n  N1(\"Start\")\n  N2[\"Finish\"]\n  N1 --> N2";
const MAX_MERMAID_SOURCE_BYTES: usize = 1_000_000;

#[derive(Debug, Clone, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MermaidEditorModel {
    pub source: String,
}

impl Default for MermaidEditorModel {
    fn default() -> Self {
        Self {
            source: DEFAULT_MERMAID_SOURCE.into(),
        }
    }
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MermaidEditorInspection {
    pub model: MermaidEditorModel,
    pub existing: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub range: Option<SourceRange>,
}

impl CompiledMappingSnapshot {
    pub fn inspect_mermaid_for_source_range(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<MermaidEditorInspection, SourceMappingError> {
        let file_path = file_path.as_ref();
        let world = self.artifact.world();
        let source = world.source_by_path(file_path).map_err(|error| {
            SourceMappingError::new(format!("failed to resolve source: {error}"))
        })?;
        validate_range(source.text(), start_offset, end_offset)?;
        let resolved_path = self.path_for_id(source.id())?;
        let root = LinkedNode::new(source.root());
        let mut candidates = Vec::new();
        collect_mermaid_raw_nodes(&root, start_offset, end_offset, &mut candidates);
        candidates.sort_by_key(|candidate| candidate.range.len());

        let Some(candidate) = candidates.first() else {
            return Ok(MermaidEditorInspection {
                model: MermaidEditorModel::default(),
                existing: false,
                range: None,
            });
        };
        let range = SourceRange {
            file_path: resolved_path.clone(),
            start: position_for_offset(&source, &resolved_path, candidate.range.start)?,
            end: position_for_offset(&source, &resolved_path, candidate.range.end)?,
        };
        Ok(MermaidEditorInspection {
            model: MermaidEditorModel {
                source: candidate.source.clone(),
            },
            existing: true,
            range: Some(range),
        })
    }

    pub fn prepare_mermaid_edit(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
        model: &MermaidEditorModel,
    ) -> Result<SourceEditPlan, SourceMappingError> {
        validate_model(model)?;
        let inspection =
            self.inspect_mermaid_for_source_range(file_path, start_offset, end_offset)?;
        let replacement = if inspection.existing {
            create_mermaid_raw_block(&model.source)
        } else {
            create_mermaid_source(model)?
        };
        let (replace_start_offset, replace_end_offset) = inspection
            .range
            .map(|range| (Some(range.start.offset), Some(range.end.offset)))
            .unwrap_or((None, None));
        Ok(SourceEditPlan {
            replacement,
            blank_preview_source: None,
            trailing_separator: None,
            selection_offset: None,
            replace_start_offset,
            replace_end_offset,
            document_input_state: None,
        })
    }
}

pub fn create_mermaid_source(model: &MermaidEditorModel) -> Result<String, SourceMappingError> {
    validate_model(model)?;
    let raw = create_mermaid_raw_block(&model.source);
    let source = format!(
        "#{{\n  import \"{MERMAID_RENDERER_PACKAGE}\": mermaid\n  mermaid(\n({raw}).text\n  )\n}}"
    );
    let parsed = Source::detached(&source);
    let (errors, _) = parsed.root().errors_and_warnings();
    if let Some(error) = errors.first() {
        return Err(SourceMappingError::new(format!(
            "generated invalid Typst Mermaid source: {}",
            error.message
        )));
    }
    Ok(source)
}

#[derive(Debug)]
struct MermaidRawCandidate {
    range: Range<usize>,
    source: String,
}

fn collect_mermaid_raw_nodes(
    node: &LinkedNode,
    selection_start: usize,
    selection_end: usize,
    output: &mut Vec<MermaidRawCandidate>,
) {
    let range = node.range();
    if !range_matches_selection(&range, selection_start, selection_end) {
        return;
    }
    if let Some(raw) = node.get().cast::<ast::Raw>()
        && raw.block()
        && raw
            .lang()
            .is_some_and(|language| language.get() == "mermaid")
    {
        output.push(MermaidRawCandidate {
            range,
            source: raw
                .lines()
                .map(|line| line.get().as_str())
                .collect::<Vec<_>>()
                .join("\n"),
        });
        return;
    }
    for child in node.children() {
        collect_mermaid_raw_nodes(&child, selection_start, selection_end, output);
    }
}

fn create_mermaid_raw_block(source: &str) -> String {
    let delimiter = "`".repeat(longest_backtick_run(source).saturating_add(1).max(3));
    let trailing_newline = if source.ends_with('\n') { "" } else { "\n" };
    format!("{delimiter}mermaid\n{source}{trailing_newline}{delimiter}")
}

fn longest_backtick_run(source: &str) -> usize {
    let mut longest = 0;
    let mut current = 0;
    for character in source.chars() {
        if character == '`' {
            current += 1;
            longest = longest.max(current);
        } else {
            current = 0;
        }
    }
    longest
}

fn validate_model(model: &MermaidEditorModel) -> Result<(), SourceMappingError> {
    if model.source.trim().is_empty() {
        return Err(SourceMappingError::new("Mermaid source is empty"));
    }
    if model.source.len() > MAX_MERMAID_SOURCE_BYTES {
        return Err(SourceMappingError::new(
            "Mermaid source exceeds the visual editor size limit",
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
            "Mermaid editor range is not a valid UTF-8 source range",
        ));
    }
    Ok(())
}

fn range_matches_selection(
    range: &Range<usize>,
    selection_start: usize,
    selection_end: usize,
) -> bool {
    if selection_start == selection_end {
        selection_start >= range.start && selection_start <= range.end
    } else {
        selection_start < range.end && selection_end > range.start
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{MemoryWorkspace, TinymistSourceMapper};

    const MAIN_FILE: &str = "/workspace/main.typ";

    #[test]
    fn generates_a_source_backed_mermaid_raw_block() {
        let source = create_mermaid_source(&MermaidEditorModel {
            source: "flowchart TD\n  A --> B".into(),
        })
        .unwrap();

        assert!(source.contains("@preview/mmdr:0.2.2"));
        assert!(source.contains("```mermaid\nflowchart TD\n  A --> B\n```"));
        let parsed = Source::detached(&source);
        assert!(parsed.root().errors_and_warnings().0.is_empty());
    }

    #[test]
    fn supported_visual_families_compile_with_real_renderer() {
        let diagrams = [
            ("flowchart", "flowchart TD\n  A[Write] --> B[Render]"),
            (
                "state",
                "stateDiagram-v2\n  [*] --> Editing\n  Editing --> Preview",
            ),
            (
                "sequence",
                "sequenceDiagram\n  participant A\n  participant B\n  A->>B: Hello",
            ),
            (
                "class",
                "classDiagram\n  class Document\n  class Editor\n  Editor --> Document",
            ),
            (
                "entity relationship",
                "erDiagram\n  AUTHOR ||--o{ DOCUMENT : writes",
            ),
            (
                "mind map",
                "mindmap\n  root((Idea))\n    Research\n    Draft",
            ),
            (
                "journey",
                "journey\n  title Writing\n  section Draft\n    Research: 5: Author",
            ),
            (
                "architecture",
                "architecture-beta\n  service api(server)[API]\n  service db(database)[Database]\n  api:R --> L:db",
            ),
            (
                "edited flowchart",
                "flowchart LR\n  Start([\"Start\"])\n  Decide{\"Ready?\"}\n  Finish(\"Finish\")\n  Node4(\"Node4\")\n  Start --> Decide\n  Decide -->|\"Yes\"| Finish\n  Decide -->|\"No\"| Start",
            ),
            (
                "edited state",
                "stateDiagram-v2\n  direction TB\n  state \"Editing\" as Editing\n  state \"Preview\" as Preview\n  state \"Node4\" as Node4\n  [*] --> Editing\n  Editing --> Preview\n  Preview --> Editing",
            ),
            (
                "edited sequence",
                "sequenceDiagram\n  participant A as Alice\n  participant B as Bob\n  participant Participant3\n  A->>B: Hello\n  B-->>A: Hi",
            ),
            (
                "edited class",
                "classDiagram\n  class Document\n  class Editor\n  class Class3\n  Editor --> Document",
            ),
            (
                "edited entity relationship",
                "erDiagram\n  AUTHOR {\n    string name\n  }\n  DOCUMENT {\n    string title\n  }\n  ENTITY3 {\n  }\n  AUTHOR ||--o{ DOCUMENT : writes",
            ),
            (
                "edited mind map",
                "mindmap\nroot((Idea))\n  Research\n  Draft\n  Review\nNode5",
            ),
            (
                "edited journey",
                "journey\n  title Writing flow\n  section Draft\n    Research: 5: Author\n    Write: 3: Author\n  section General\n    Node3: 3",
            ),
            (
                "edited architecture",
                "architecture-beta\n  group cloud[Cloud]\n  service api(server)[API] in cloud\n  service db(database)[Database] in cloud\n  service Node4(server)[Node4]\n  api:R --> L:db",
            ),
        ];

        let mut failures = Vec::new();
        for (name, diagram) in diagrams {
            let source = create_mermaid_source(&MermaidEditorModel {
                source: diagram.into(),
            })
            .unwrap();
            if let Err(error) = TinymistSourceMapper::compile(
                MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source),
            ) {
                failures.push(format!("{name}: {error}"));
            }
        }
        assert!(
            failures.is_empty(),
            "visual Mermaid families must compile:\n{}",
            failures.join("\n")
        );
    }

    #[test]
    fn chooses_a_safe_fence_for_mermaid_source_with_backticks() {
        let source = create_mermaid_source(&MermaidEditorModel {
            source: "flowchart TD\n  A[```] --> B".into(),
        })
        .unwrap();

        assert!(source.contains("````mermaid\nflowchart TD\n  A[```] --> B\n````"));
    }

    #[test]
    fn reopens_and_replaces_an_ast_confirmed_mermaid_raw_block() {
        let existing = "#show raw.where(lang: \"mermaid\"): it => rect[Diagram]\n\n```mermaid\nflowchart TD\n  A --> B\n```\n";
        let raw_start = existing.find("```mermaid").unwrap();
        let snapshot = TinymistSourceMapper::compile(
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, existing),
        )
        .unwrap();
        let inspection = snapshot
            .inspect_mermaid_for_source_range(MAIN_FILE, raw_start, existing.len())
            .unwrap();

        assert!(inspection.existing);
        assert_eq!(inspection.model.source, "flowchart TD\n  A --> B");
        let range = inspection.range.unwrap();
        assert_eq!(range.start.offset, raw_start);
        assert_eq!(
            &existing[range.start.offset..range.end.offset],
            "```mermaid\nflowchart TD\n  A --> B\n```"
        );

        let plan = snapshot
            .prepare_mermaid_edit(
                MAIN_FILE,
                raw_start,
                existing.len(),
                &MermaidEditorModel {
                    source: "sequenceDiagram\n  A->>B: Hello".into(),
                },
            )
            .unwrap();
        assert_eq!(plan.replace_start_offset, Some(range.start.offset));
        assert_eq!(plan.replace_end_offset, Some(range.end.offset));
        assert_eq!(
            plan.replacement,
            "```mermaid\nsequenceDiagram\n  A->>B: Hello\n```"
        );
    }

    #[test]
    fn ignores_other_raw_languages_without_guessing_from_content() {
        let source = "```text\nflowchart TD\n  A --> B\n```";
        let snapshot = TinymistSourceMapper::compile(
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
        )
        .unwrap();
        let inspection = snapshot
            .inspect_mermaid_for_source_range(MAIN_FILE, 0, source.len())
            .unwrap();

        assert!(!inspection.existing);
        assert_eq!(inspection.model, MermaidEditorModel::default());
    }
}
