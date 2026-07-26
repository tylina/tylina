use std::path::Path;

use serde::{Deserialize, Serialize};
use typst::foundations::Repr;

use crate::{CompiledMappingSnapshot, SourceEditPlan, SourceMappingError};

#[derive(Debug, Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PagePaper {
    A4,
    A5,
    UsLetter,
    Presentation16x9,
    Presentation4x3,
}

impl PagePaper {
    fn typst_name(self) -> &'static str {
        match self {
            Self::A4 => "a4",
            Self::A5 => "a5",
            Self::UsLetter => "us-letter",
            Self::Presentation16x9 => "presentation-16-9",
            Self::Presentation4x3 => "presentation-4-3",
        }
    }

    fn is_landscape(self) -> bool {
        matches!(self, Self::Presentation16x9 | Self::Presentation4x3)
    }
}

#[derive(Debug, Clone, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentSetupModel {
    pub include_page: bool,
    pub include_text: bool,
    pub include_paragraph: bool,
    pub paper: PagePaper,
    pub landscape: bool,
    pub margin_horizontal_mm: f64,
    pub margin_vertical_mm: f64,
    pub columns: usize,
    pub page_numbering: bool,
    pub font_family: String,
    pub font_size_pt: f64,
    pub justify: bool,
    pub leading_em: f64,
    pub paragraph_spacing_em: f64,
    pub first_line_indent_em: f64,
}

impl Default for DocumentSetupModel {
    fn default() -> Self {
        Self {
            include_page: true,
            include_text: true,
            include_paragraph: true,
            paper: PagePaper::A4,
            landscape: false,
            margin_horizontal_mm: 20.0,
            margin_vertical_mm: 20.0,
            columns: 1,
            page_numbering: false,
            font_family: "Libertinus Serif".into(),
            font_size_pt: 11.0,
            justify: false,
            leading_em: 0.65,
            paragraph_spacing_em: 1.2,
            first_line_indent_em: 0.0,
        }
    }
}

impl CompiledMappingSnapshot {
    pub fn prepare_preamble_insertion(
        &self,
        file_path: impl AsRef<Path>,
        preamble: &str,
    ) -> Result<SourceEditPlan, SourceMappingError> {
        if preamble.trim().is_empty() {
            return Err(SourceMappingError::new(
                "preamble insertion source must not be empty",
            ));
        }
        if preamble.chars().count() > 65_536 {
            return Err(SourceMappingError::new(
                "preamble insertion source is too long",
            ));
        }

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
        Ok(SourceEditPlan {
            replacement: surround_for_prefix_insertion(source.text(), insertion_offset, preamble),
            blank_preview_source: None,
            trailing_separator: None,
            selection_offset: None,
            replace_start_offset: Some(insertion_offset),
            replace_end_offset: Some(insertion_offset),
            document_input_state: None,
        })
    }

    pub fn prepare_document_setup(
        &self,
        file_path: impl AsRef<Path>,
        model: &DocumentSetupModel,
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
        let setup = create_document_setup_source(model)?;
        let replacement = surround_for_prefix_insertion(source.text(), insertion_offset, &setup);
        Ok(SourceEditPlan {
            replacement,
            blank_preview_source: None,
            trailing_separator: None,
            selection_offset: None,
            replace_start_offset: Some(insertion_offset),
            replace_end_offset: Some(insertion_offset),
            document_input_state: None,
        })
    }
}

pub fn create_document_setup_source(
    model: &DocumentSetupModel,
) -> Result<String, SourceMappingError> {
    validate_model(model)?;
    let mut blocks = Vec::new();
    if model.include_page {
        let mut lines = vec![format!("  paper: {:?},", model.paper.typst_name())];
        if model.landscape != model.paper.is_landscape() {
            lines.push("  flipped: true,".into());
        }
        lines.push(format!(
            "  margin: (x: {}mm, y: {}mm),",
            number(model.margin_horizontal_mm),
            number(model.margin_vertical_mm)
        ));
        lines.push(format!("  columns: {},", model.columns));
        if model.page_numbering {
            lines.push("  numbering: \"1\",".into());
        }
        blocks.push(format!("#set page(\n{}\n)", lines.join("\n")));
    }
    if model.include_text {
        let mut lines = Vec::new();
        let font_family = model.font_family.trim();
        if !font_family.is_empty() {
            lines.push(format!("  font: {},", font_family.repr()));
        }
        lines.push(format!("  size: {}pt,", number(model.font_size_pt)));
        blocks.push(format!("#set text(\n{}\n)", lines.join("\n")));
    }
    if model.include_paragraph {
        blocks.push(format!(
            "#set par(\n  justify: {},\n  leading: {}em,\n  spacing: {}em,\n  first-line-indent: {}em,\n)",
            model.justify,
            number(model.leading_em),
            number(model.paragraph_spacing_em),
            number(model.first_line_indent_em)
        ));
    }
    Ok(blocks.join("\n"))
}

fn validate_model(model: &DocumentSetupModel) -> Result<(), SourceMappingError> {
    if !model.include_page && !model.include_text && !model.include_paragraph {
        return Err(SourceMappingError::new(
            "document setup must include at least one section",
        ));
    }
    validate_number("horizontal margin", model.margin_horizontal_mm, 0.0, 200.0)?;
    validate_number("vertical margin", model.margin_vertical_mm, 0.0, 200.0)?;
    validate_number("font size", model.font_size_pt, 4.0, 144.0)?;
    validate_number("line leading", model.leading_em, 0.0, 10.0)?;
    validate_number("paragraph spacing", model.paragraph_spacing_em, 0.0, 20.0)?;
    validate_number("first-line indent", model.first_line_indent_em, -20.0, 20.0)?;
    if !(1..=4).contains(&model.columns) {
        return Err(SourceMappingError::new(
            "document setup columns must be between 1 and 4",
        ));
    }
    if model.font_family.chars().count() > 200 {
        return Err(SourceMappingError::new("font family name is too long"));
    }
    Ok(())
}

fn validate_number(
    label: &str,
    value: f64,
    minimum: f64,
    maximum: f64,
) -> Result<(), SourceMappingError> {
    if !value.is_finite() || value < minimum || value > maximum {
        return Err(SourceMappingError::new(format!(
            "{label} must be between {minimum} and {maximum}",
        )));
    }
    Ok(())
}

fn number(value: f64) -> String {
    let mut value = format!("{value:.3}");
    while value.contains('.') && value.ends_with('0') {
        value.pop();
    }
    if value.ends_with('.') {
        value.pop();
    }
    value
}

pub(crate) fn surround_for_prefix_insertion(source: &str, offset: usize, setup: &str) -> String {
    let before = &source[..offset];
    let after = &source[offset..];
    let leading = if before.is_empty() || before.ends_with('\n') {
        ""
    } else {
        "\n\n"
    };
    let trailing = if after.is_empty() {
        "\n"
    } else if after.starts_with("\n\n") {
        ""
    } else if after.starts_with('\n') {
        "\n"
    } else {
        "\n\n"
    };
    format!("{leading}{setup}{trailing}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{MemoryWorkspace, TinymistSourceMapper};

    const MAIN_FILE: &str = "/workspace/main.typ";

    #[test]
    fn generated_document_setup_compiles_for_all_page_presets() {
        for paper in [
            PagePaper::A4,
            PagePaper::A5,
            PagePaper::UsLetter,
            PagePaper::Presentation16x9,
            PagePaper::Presentation4x3,
        ] {
            let model = DocumentSetupModel {
                paper,
                landscape: paper.is_landscape(),
                justify: true,
                page_numbering: true,
                ..DocumentSetupModel::default()
            };
            let setup = create_document_setup_source(&model).expect("setup should generate");
            let source = format!("{setup}\n\n= Preview\n\nDocument setup preview text.");
            let workspace =
                MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source);
            TinymistSourceMapper::compile(workspace)
                .unwrap_or_else(|error| panic!("{paper:?} should compile: {error}\n{source}"));
        }
    }

    #[test]
    fn setup_is_inserted_at_the_semantic_prefix_end() {
        let source = "// Configuration\n#import \"lib.typ\": *\n\n= Existing heading\n";
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE)
            .with_file(MAIN_FILE, source)
            .with_file("/workspace/lib.typ", "#let helper = 1");
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
        let plan = snapshot
            .prepare_document_setup(MAIN_FILE, &DocumentSetupModel::default())
            .expect("setup plan should generate");
        let insertion = plan.replace_start_offset.expect("insertion offset");
        assert_eq!(plan.replace_end_offset, Some(insertion));
        assert!(insertion > source.find("#import").unwrap());
        assert!(insertion <= source.find("= Existing").unwrap());
        let edited = format!(
            "{}{}{}",
            &source[..insertion],
            plan.replacement,
            &source[insertion..]
        );
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE)
            .with_file(MAIN_FILE, edited)
            .with_file("/workspace/lib.typ", "#let helper = 1");
        TinymistSourceMapper::compile(workspace).expect("edited source should compile");
    }

    #[test]
    fn arbitrary_preamble_is_inserted_at_the_semantic_prefix_end() {
        let source = "// Configuration\n#import \"lib.typ\": *\n\n= Existing heading\n";
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE)
            .with_file(MAIN_FILE, source)
            .with_file("/workspace/lib.typ", "#let helper = 1");
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
        let plan = snapshot
            .prepare_preamble_insertion(MAIN_FILE, r#"#set text(font: "Libertinus Serif")"#)
            .expect("preamble plan should generate");
        let insertion = plan.replace_start_offset.expect("insertion offset");
        assert_eq!(plan.replace_end_offset, Some(insertion));
        assert!(insertion > source.find("#import").unwrap());
        assert!(insertion <= source.find("= Existing").unwrap());

        let edited = format!(
            "{}{}{}",
            &source[..insertion],
            plan.replacement,
            &source[insertion..]
        );
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE)
            .with_file(MAIN_FILE, edited)
            .with_file("/workspace/lib.typ", "#let helper = 1");
        TinymistSourceMapper::compile(workspace).expect("edited source should compile");
    }

    #[test]
    fn font_family_is_encoded_as_a_typst_string() {
        let source = create_document_setup_source(&DocumentSetupModel {
            font_family: "A \"quoted\" font".into(),
            ..DocumentSetupModel::default()
        })
        .expect("setup should generate");
        assert!(source.contains(r#"font: "A \"quoted\" font""#), "{source}");
    }

    #[test]
    fn absolute_orientation_is_encoded_relative_to_the_paper_preset() {
        let a4_landscape = create_document_setup_source(&DocumentSetupModel {
            landscape: true,
            ..DocumentSetupModel::default()
        })
        .expect("A4 landscape should generate");
        assert!(a4_landscape.contains("flipped: true"));

        let presentation_landscape = create_document_setup_source(&DocumentSetupModel {
            paper: PagePaper::Presentation16x9,
            landscape: true,
            ..DocumentSetupModel::default()
        })
        .expect("landscape presentation should generate");
        assert!(!presentation_landscape.contains("flipped: true"));

        let presentation_portrait = create_document_setup_source(&DocumentSetupModel {
            paper: PagePaper::Presentation16x9,
            landscape: false,
            ..DocumentSetupModel::default()
        })
        .expect("portrait presentation should generate");
        assert!(presentation_portrait.contains("flipped: true"));
    }
}
