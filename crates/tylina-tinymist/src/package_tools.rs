use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::{
    CompiledMappingSnapshot, SourceEditPlan, SourceMappingError,
    document_setup::surround_for_prefix_insertion,
};

#[derive(Debug, Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PackagePrefixPreset {
    Cheq,
    Codly,
    Zebraw,
    Theorion,
    Cetz,
    Fletcher,
    Merman,
    Lovelace,
}

#[derive(Debug, Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TheorionVariant {
    Simple,
    Fancy,
    Rainbow,
    Clouds,
}

#[derive(Debug, Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TheorionBlockKind {
    Theorem,
    Lemma,
    Corollary,
    Proposition,
    Conjecture,
    Definition,
    Axiom,
    Postulate,
    Assumption,
    Property,
    Remark,
    Note,
    Example,
    Exercise,
    Problem,
    Proof,
    Solution,
    Conclusion,
    EmphasisBlock,
    QuoteBlock,
    NoteBlock,
    TipBlock,
    ImportantBlock,
    WarningBlock,
    CautionBlock,
    RemarkBlock,
}

impl TheorionVariant {
    fn module(self) -> &'static str {
        match self {
            Self::Simple => "simple",
            Self::Fancy => "fancy",
            Self::Rainbow => "rainbow",
            Self::Clouds => "clouds",
        }
    }
}

impl TheorionBlockKind {
    pub fn binding(self, numbered: bool) -> &'static str {
        match (self, numbered) {
            (Self::Theorem, false) => "theorem-box",
            (Self::Lemma, false) => "lemma-box",
            (Self::Corollary, false) => "corollary-box",
            (Self::Proposition, false) => "proposition-box",
            (Self::Conjecture, false) => "conjecture-box",
            (Self::Definition, false) => "definition-box",
            (Self::Axiom, false) => "axiom-box",
            (Self::Postulate, false) => "postulate-box",
            (Self::Assumption, false) => "assumption-box",
            (Self::Property, false) => "property-box",
            (Self::Remark, false) => "remark-box",
            (Self::Note, false) => "note-box",
            (Self::Example, false) => "example-box",
            (Self::Exercise, false) => "exercise-box",
            (Self::Problem, false) => "problem-box",
            (Self::Theorem, true) => "theorem",
            (Self::Lemma, true) => "lemma",
            (Self::Corollary, true) => "corollary",
            (Self::Proposition, true) => "proposition",
            (Self::Conjecture, true) => "conjecture",
            (Self::Definition, true) => "definition",
            (Self::Axiom, true) => "axiom",
            (Self::Postulate, true) => "postulate",
            (Self::Assumption, true) => "assumption",
            (Self::Property, true) => "property",
            (Self::Remark, true) => "remark",
            (Self::Note, true) => "note",
            (Self::Example, true) => "example",
            (Self::Exercise, true) => "exercise",
            (Self::Problem, true) => "problem",
            (Self::Proof, _) => "proof",
            (Self::Solution, _) => "solution",
            (Self::Conclusion, _) => "conclusion",
            (Self::EmphasisBlock, _) => "emph-block",
            (Self::QuoteBlock, _) => "quote-block",
            (Self::NoteBlock, _) => "note-block",
            (Self::TipBlock, _) => "tip-block",
            (Self::ImportantBlock, _) => "important-block",
            (Self::WarningBlock, _) => "warning-block",
            (Self::CautionBlock, _) => "caution-block",
            (Self::RemarkBlock, _) => "remark-block",
        }
    }

    pub fn supports_numbering(self) -> bool {
        matches!(
            self,
            Self::Theorem
                | Self::Lemma
                | Self::Corollary
                | Self::Proposition
                | Self::Conjecture
                | Self::Definition
                | Self::Axiom
                | Self::Postulate
                | Self::Assumption
                | Self::Property
                | Self::Remark
                | Self::Note
                | Self::Example
                | Self::Exercise
                | Self::Problem
        )
    }

    fn body_placeholder(self) -> &'static str {
        match self {
            Self::Theorem => "State the theorem here.",
            Self::Lemma => "Write the lemma here.",
            Self::Corollary => "Write the corollary here.",
            Self::Proposition => "Write the proposition here.",
            Self::Conjecture => "Write the conjecture here.",
            Self::Definition => "Write the definition here.",
            Self::Axiom => "Write the axiom here.",
            Self::Postulate => "Write the postulate here.",
            Self::Assumption => "Write the assumption here.",
            Self::Property => "Write the property here.",
            Self::Remark => "Write the remark here.",
            Self::Note => "Write the note here.",
            Self::Example => "Write the example here.",
            Self::Exercise => "Write the exercise here.",
            Self::Problem => "Write the problem here.",
            Self::Proof => "Write the proof here.",
            Self::Solution => "Write the solution here.",
            Self::Conclusion => "Write the conclusion here.",
            Self::EmphasisBlock => "Write the emphasized content here.",
            Self::QuoteBlock => "Write the quotation here.",
            Self::NoteBlock => "Write the note here.",
            Self::TipBlock => "Write the tip here.",
            Self::ImportantBlock => "Write the important note here.",
            Self::WarningBlock => "Write the warning here.",
            Self::CautionBlock => "Write the caution here.",
            Self::RemarkBlock => "Write the remark here.",
        }
    }
}

#[derive(Debug, Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ZebrawTheme {
    Default,
    Zebra,
    ZebraReverse,
}

#[derive(Debug, Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MermanMode {
    Function,
    RawBlocks,
}

#[derive(Debug, Clone, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackagePrefixModel {
    pub preset: PackagePrefixPreset,
    pub theorion_variant: TheorionVariant,
    pub cheq_extras: bool,
    pub codly_languages: bool,
    pub zebraw_theme: ZebrawTheme,
    pub merman_mode: MermanMode,
}

impl Default for PackagePrefixModel {
    fn default() -> Self {
        Self {
            preset: PackagePrefixPreset::Theorion,
            theorion_variant: TheorionVariant::Fancy,
            cheq_extras: false,
            codly_languages: true,
            zebraw_theme: ZebrawTheme::Default,
            merman_mode: MermanMode::Function,
        }
    }
}

impl CompiledMappingSnapshot {
    pub fn prepare_package_prefix(
        &self,
        file_path: impl AsRef<Path>,
        model: &PackagePrefixModel,
    ) -> Result<SourceEditPlan, SourceMappingError> {
        let file_path = file_path.as_ref();
        let source = self
            .artifact
            .world()
            .source_by_path(file_path)
            .map_err(|error| {
                SourceMappingError::new(format!("failed to resolve source: {error}"))
            })?;
        let prefix = self.document_prefix_range(file_path)?;
        let insertion_offset = prefix.end.offset;
        let package_source = create_package_prefix_source(model);
        Ok(SourceEditPlan {
            replacement: surround_for_prefix_insertion(
                source.text(),
                insertion_offset,
                &package_source,
            ),
            blank_preview_source: None,
            trailing_separator: None,
            selection_offset: None,
            replace_start_offset: Some(insertion_offset),
            replace_end_offset: Some(insertion_offset),
            document_input_state: None,
        })
    }

    pub fn prepare_theorem_insertion(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
        block_kind: TheorionBlockKind,
        numbered: bool,
        binding_available: bool,
        variant: Option<TheorionVariant>,
    ) -> Result<SourceEditPlan, SourceMappingError> {
        let file_path = file_path.as_ref();
        let source = self
            .artifact
            .world()
            .source_by_path(file_path)
            .map_err(|error| {
                SourceMappingError::new(format!("failed to resolve source: {error}"))
            })?;
        validate_source_range(source.text(), start_offset, end_offset)?;
        let theorem_source = create_theorion_block_source(block_kind, numbered);
        let theorem =
            surround_for_block_insertion(source.text(), start_offset, end_offset, &theorem_source);
        if binding_available {
            return Ok(SourceEditPlan {
                selection_offset: Some(theorem.len()),
                replacement: theorem,
                blank_preview_source: None,
                trailing_separator: None,
                replace_start_offset: Some(start_offset),
                replace_end_offset: Some(end_offset),
                document_input_state: None,
            });
        }

        let variant = variant.ok_or_else(|| {
            SourceMappingError::new(
                "a Theorion variant is required when the selected environment is unavailable",
            )
        })?;
        let prefix_range = self.document_prefix_range(file_path)?;
        let prefix_offset = prefix_range.end.offset;
        let prefix = create_package_prefix_source(&PackagePrefixModel {
            theorion_variant: variant,
            ..PackagePrefixModel::default()
        });
        let blank_preview_source = format!("{prefix}\n\n{theorem_source}");
        let prefix_insertion = surround_for_prefix_insertion(source.text(), prefix_offset, &prefix);
        let (replace_start, replace_end, replacement, theorem_end) =
            if prefix_offset <= start_offset {
                let between = source
                    .text()
                    .get(prefix_offset..start_offset)
                    .ok_or_else(|| {
                        SourceMappingError::new("theorem insertion range is not valid UTF-8")
                    })?;
                let mut replacement = prefix_insertion;
                replacement.push_str(between);
                replacement.push_str(&theorem);
                let theorem_end = replacement.len();
                (prefix_offset, end_offset, replacement, theorem_end)
            } else {
                let replacement = surround_for_block_insertion(
                    source.text(),
                    start_offset,
                    end_offset,
                    &blank_preview_source,
                );
                let theorem_end = replacement.len();
                (start_offset, end_offset, replacement, theorem_end)
            };
        Ok(SourceEditPlan {
            replacement,
            blank_preview_source: Some(blank_preview_source),
            trailing_separator: None,
            selection_offset: Some(theorem_end),
            replace_start_offset: Some(replace_start),
            replace_end_offset: Some(replace_end),
            document_input_state: None,
        })
    }
}

pub fn create_package_prefix_source(model: &PackagePrefixModel) -> String {
    match model.preset {
        PackagePrefixPreset::Cheq => format!(
            "#import \"@preview/cheq:0.4.0\": checklist\n#show: {}",
            if model.cheq_extras {
                "checklist.with(extras: true)"
            } else {
                "checklist"
            }
        ),
        PackagePrefixPreset::Codly => {
            let mut lines = vec![
                "#import \"@preview/codly:1.3.0\": *".to_owned(),
                "#show: codly-init".to_owned(),
            ];
            if model.codly_languages {
                lines.insert(
                    1,
                    "#import \"@preview/codly-languages:0.1.10\": *".to_owned(),
                );
                lines.push("#codly(languages: codly-languages)".to_owned());
            }
            lines.join("\n")
        }
        PackagePrefixPreset::Zebraw => {
            let show = match model.zebraw_theme {
                ZebrawTheme::Default => "zebraw",
                ZebrawTheme::Zebra => "zebraw.with(..zebraw-themes.zebra)",
                ZebrawTheme::ZebraReverse => "zebraw.with(..zebraw-themes.zebra-reverse)",
            };
            format!("#import \"@preview/zebraw:0.6.3\": *\n#show: {show}")
        }
        PackagePrefixPreset::Theorion => format!(
            "#import \"@preview/theorion:0.6.0\": *\n\
             #import cosmos.{}: *\n\
             #show: show-theorion",
            model.theorion_variant.module()
        ),
        PackagePrefixPreset::Cetz => "#import \"@preview/cetz:0.5.2\"".to_owned(),
        PackagePrefixPreset::Fletcher => {
            "#import \"@preview/fletcher:0.5.8\" as fletcher: diagram, node, edge".to_owned()
        }
        PackagePrefixPreset::Merman => match model.merman_mode {
            MermanMode::Function => "#import \"@preview/merman:0.1.0\": mermaid".to_owned(),
            MermanMode::RawBlocks => "#import \"@preview/merman:0.1.0\": show-mermaid-blocks\n\
                 #show raw.where(lang: \"mermaid\"): show-mermaid-blocks(width: 100%)"
                .to_owned(),
        },
        PackagePrefixPreset::Lovelace => "#import \"@preview/lovelace:0.3.1\": *".to_owned(),
    }
}

pub fn create_theorem_source() -> &'static str {
    "#theorem[Euclid's Theorem][\n  There are infinitely many prime numbers.\n] <thm:euclid>"
}

pub fn create_theorion_block_source(kind: TheorionBlockKind, numbered: bool) -> String {
    if kind == TheorionBlockKind::Theorem && numbered {
        return create_theorem_source().to_owned();
    }
    let binding = kind.binding(numbered);
    let body = kind.body_placeholder();
    format!("#{binding}[\n  {body}\n]")
}

fn validate_source_range(
    source: &str,
    start_offset: usize,
    end_offset: usize,
) -> Result<(), SourceMappingError> {
    if start_offset > end_offset
        || end_offset > source.len()
        || !source.is_char_boundary(start_offset)
        || !source.is_char_boundary(end_offset)
    {
        return Err(SourceMappingError::new(
            "theorem insertion range is not a valid UTF-8 source range",
        ));
    }
    Ok(())
}

fn surround_for_block_insertion(
    source: &str,
    start_offset: usize,
    end_offset: usize,
    block: &str,
) -> String {
    let before = &source[..start_offset];
    let after = &source[end_offset..];
    let leading = if before.is_empty() || before.ends_with("\n\n") {
        ""
    } else if before.ends_with('\n') {
        "\n"
    } else {
        "\n\n"
    };
    let trailing = if after.is_empty() || after.starts_with("\n\n") {
        ""
    } else if after.starts_with('\n') {
        "\n"
    } else {
        "\n\n"
    };
    format!("{leading}{block}{trailing}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{MemoryWorkspace, TinymistSourceMapper};

    const MAIN_FILE: &str = "/workspace/main.typ";

    #[test]
    fn generates_the_official_package_prefixes_and_options() {
        let cases = [
            (PackagePrefixPreset::Cheq, "@preview/cheq:0.4.0"),
            (PackagePrefixPreset::Codly, "@preview/codly:1.3.0"),
            (PackagePrefixPreset::Zebraw, "@preview/zebraw:0.6.3"),
            (PackagePrefixPreset::Theorion, "@preview/theorion:0.6.0"),
            (PackagePrefixPreset::Cetz, "@preview/cetz:0.5.2"),
            (PackagePrefixPreset::Fletcher, "@preview/fletcher:0.5.8"),
            (PackagePrefixPreset::Merman, "@preview/merman:0.1.0"),
            (PackagePrefixPreset::Lovelace, "@preview/lovelace:0.3.1"),
        ];
        for (preset, package) in cases {
            let source = create_package_prefix_source(&PackagePrefixModel {
                preset,
                ..PackagePrefixModel::default()
            });
            assert!(source.contains(package), "{source}");
        }
        let theorion = create_package_prefix_source(&PackagePrefixModel {
            theorion_variant: TheorionVariant::Clouds,
            ..PackagePrefixModel::default()
        });
        assert!(theorion.contains("#import cosmos.clouds: *"));
        assert!(theorion.contains("#show: show-theorion"));
    }

    #[test]
    fn generates_each_official_theorion_environment_family() {
        assert_eq!(
            create_theorion_block_source(TheorionBlockKind::Lemma, true),
            "#lemma[\n  Write the lemma here.\n]"
        );
        assert_eq!(
            create_theorion_block_source(TheorionBlockKind::Definition, false),
            "#definition-box[\n  Write the definition here.\n]"
        );
        assert_eq!(
            create_theorion_block_source(TheorionBlockKind::Proof, true),
            "#proof[\n  Write the proof here.\n]"
        );
        assert_eq!(
            create_theorion_block_source(TheorionBlockKind::WarningBlock, true),
            "#warning-block[\n  Write the warning here.\n]"
        );
    }

    #[test]
    fn inserts_an_available_theorem_at_the_requested_source_range() {
        let source = "#let theorem(title, body) = block[#title: #body]\n\n= Notes\n\n";
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).unwrap();
        let offset = source.len();
        let plan = snapshot
            .prepare_theorem_insertion(
                MAIN_FILE,
                offset,
                offset,
                TheorionBlockKind::Theorem,
                true,
                true,
                None,
            )
            .unwrap();
        assert_eq!(plan.replace_start_offset, Some(offset));
        assert!(plan.replacement.starts_with("#theorem[Euclid's Theorem]"));
    }

    #[test]
    fn requires_a_variant_before_installing_theorion() {
        let source = "= Notes\n";
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).unwrap();
        assert!(
            snapshot
                .prepare_theorem_insertion(
                    MAIN_FILE,
                    source.len(),
                    source.len(),
                    TheorionBlockKind::Theorem,
                    true,
                    false,
                    None,
                )
                .is_err()
        );
        let plan = snapshot
            .prepare_theorem_insertion(
                MAIN_FILE,
                source.len(),
                source.len(),
                TheorionBlockKind::Theorem,
                true,
                false,
                Some(TheorionVariant::Rainbow),
            )
            .unwrap();
        assert!(plan.replacement.contains("@preview/theorion:0.6.0"));
        assert!(plan.replacement.contains("#import cosmos.rainbow: *"));
        assert!(plan.replacement.contains("#theorem[Euclid's Theorem]"));
    }

    #[test]
    fn installs_theorion_before_a_theorem_inserted_inside_the_existing_prefix() {
        let source = "// Existing prefix\n#let helper = 1\n\n= Notes\n";
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).unwrap();
        let plan = snapshot
            .prepare_theorem_insertion(
                MAIN_FILE,
                0,
                0,
                TheorionBlockKind::Theorem,
                true,
                false,
                Some(TheorionVariant::Simple),
            )
            .unwrap();
        assert_eq!(plan.replace_start_offset, Some(0));
        assert_eq!(plan.replace_end_offset, Some(0));
        assert!(
            plan.replacement.find("@preview/theorion").unwrap()
                < plan.replacement.find("#theorem[").unwrap()
        );

        let start = plan.replace_start_offset.unwrap();
        let end = plan.replace_end_offset.unwrap();
        let updated = format!("{}{}{}", &source[..start], plan.replacement, &source[end..]);
        let compiled = TinymistSourceMapper::compile(
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, updated),
        )
        .unwrap();
        compiled.success_document().unwrap();
    }
}
