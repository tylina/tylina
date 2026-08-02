use mitex_parser::syntax::{SyntaxKind as TexSyntaxKind, SyntaxNode as TexSyntaxNode};
use pulldown_cmark::{Event, Options, Parser, Tag};
use serde::Serialize;
use tylax::{core::latex2typst::context::MERGED_SPEC, latex_document_to_typst};
use typst::syntax::{LinkedNode, Source, SyntaxKind};

use crate::markdown::{
    MarkdownMathBindings, MarkdownPastePlan, MathConversionMode,
    convert_markdown_to_typst_with_mode, plan_markdown_paste,
};
use crate::markdown_math::normalize_markdown_math_delimiters;

#[derive(Debug, Clone, Copy, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ContentInputFormat {
    Plain,
    Markdown,
    Typst,
    Html,
    Tex,
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentPastePlan {
    pub detected_format: ContentInputFormat,
    pub plain_source: String,
    pub markdown_source: String,
    pub typst_source: String,
    pub tex_source: Option<String>,
    pub imported_math: crate::markdown::MarkdownMathRequirements,
}

pub fn prepare_content_paste(
    text: &str,
    bindings: MarkdownMathBindings,
) -> Result<ContentPastePlan, String> {
    prepare_content_paste_with_mode(text, bindings, MathConversionMode::default())
}

pub fn prepare_content_paste_with_mode(
    text: &str,
    bindings: MarkdownMathBindings,
    math_conversion_mode: MathConversionMode,
) -> Result<ContentPastePlan, String> {
    let detected_format = detect_content_input_format(text);
    let tex_source = convert_latex_to_typst(text);
    let MarkdownPastePlan {
        source: markdown_source,
        imported_math,
    } = plan_markdown_paste(
        convert_markdown_to_typst_with_mode(text, math_conversion_mode)?,
        bindings,
    );

    Ok(ContentPastePlan {
        detected_format,
        plain_source: escape_plain_text_to_typst(text),
        markdown_source,
        typst_source: text.to_owned(),
        tex_source,
        imported_math,
    })
}

pub fn detect_content_input_format(text: &str) -> ContentInputFormat {
    if text.trim().is_empty() {
        return ContentInputFormat::Plain;
    }

    let markdown = markdown_evidence(text);
    if markdown.html > markdown.markup && markdown.html > 0 {
        return ContentInputFormat::Html;
    }

    let typst = typst_evidence(text);
    let tex = tex_evidence(text);
    if tex.has_source_structure {
        return ContentInputFormat::Tex;
    }
    if typst.valid && typst.score > 0 && typst.score > markdown.markup {
        return ContentInputFormat::Typst;
    }
    if markdown.block_structure > 0 {
        return ContentInputFormat::Markdown;
    }
    if typst.valid && typst.score > 0 && typst.score >= markdown.markup {
        return ContentInputFormat::Typst;
    }
    if tex.valid && tex.score > 0 && tex.score > typst.score && tex.score > markdown.markup {
        return ContentInputFormat::Tex;
    }
    if markdown.markup > 0 && markdown.markup >= tex.score {
        return ContentInputFormat::Markdown;
    }
    if tex.valid && tex.score > 0 && tex.score >= markdown.markup {
        return ContentInputFormat::Tex;
    }
    if markdown.markup > 0 {
        return ContentInputFormat::Markdown;
    }
    ContentInputFormat::Plain
}

fn convert_latex_to_typst(text: &str) -> Option<String> {
    let source = latex_document_to_typst(text);
    (!source.trim().is_empty()).then_some(source)
}

#[derive(Default)]
struct TexEvidence {
    valid: bool,
    score: usize,
    has_source_structure: bool,
}

fn tex_evidence(text: &str) -> TexEvidence {
    let tree = mitex_parser::parse(text, MERGED_SPEC.clone());
    let mut evidence = TexEvidence {
        valid: true,
        score: 0,
        has_source_structure: false,
    };
    collect_tex_evidence(&tree, &mut evidence);
    evidence
}

fn collect_tex_evidence(node: &TexSyntaxNode, evidence: &mut TexEvidence) {
    if node.kind() == TexSyntaxKind::ItemCmd {
        let command_name = node
            .children_with_tokens()
            .filter_map(|element| element.into_token())
            .find(|token| token.kind() == TexSyntaxKind::ClauseCommandName)
            .map(|token| token.text().trim_start_matches('\\').to_owned());
        if command_name
            .as_deref()
            .is_some_and(|name| MERGED_SPEC.get(name).is_some())
        {
            evidence.score += 4;
        }
    }
    evidence.score += match node.kind() {
        TexSyntaxKind::ItemEnv => {
            evidence.has_source_structure = true;
            8
        }
        TexSyntaxKind::ItemFormula => 3,
        _ => 0,
    };
    for child in node.children() {
        collect_tex_evidence(&child, evidence);
    }
    if node
        .children_with_tokens()
        .filter_map(|element| element.into_token())
        .any(|token| token.kind() == TexSyntaxKind::TokenError)
    {
        evidence.valid = false;
    }
}

/// Produce markup source that renders the clipboard's text literally.
///
/// This is a character encoding operation, not source-language detection. Escaping
/// every Typst markup metacharacter keeps the result independent from line shape.
pub fn escape_plain_text_to_typst(text: &str) -> String {
    let mut source = String::with_capacity(text.len());
    for character in text.chars() {
        if matches!(
            character,
            '*' | '_'
                | '`'
                | '<'
                | '@'
                | '='
                | '-'
                | '+'
                | '.'
                | '/'
                | '$'
                | '\\'
                | '\''
                | '"'
                | '~'
                | '#'
                | '['
                | ']'
        ) {
            source.push('\\');
        }
        source.push(character);
    }
    source
}

#[derive(Default)]
struct MarkdownEvidence {
    markup: usize,
    html: usize,
    block_structure: usize,
}

fn markdown_evidence(text: &str) -> MarkdownEvidence {
    let text = normalize_markdown_math_delimiters(text);
    let options = Options::ENABLE_TABLES
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_MATH
        | Options::ENABLE_GFM;
    let mut evidence = MarkdownEvidence::default();
    for event in Parser::new_ext(&text, options) {
        match event {
            Event::Start(tag) => {
                let (markup, block_structure) = match tag {
                    Tag::Heading { .. } | Tag::CodeBlock(_) | Tag::Table(_) => (4, 4),
                    Tag::BlockQuote(_)
                    | Tag::List(_)
                    | Tag::FootnoteDefinition(_)
                    | Tag::DefinitionList => (3, 3),
                    Tag::Link { .. } | Tag::Image { .. } | Tag::Strong => (3, 0),
                    Tag::Emphasis | Tag::Strikethrough => (2, 0),
                    Tag::HtmlBlock => {
                        evidence.html += 5;
                        (0, 0)
                    }
                    _ => (0, 0),
                };
                evidence.markup += markup;
                evidence.block_structure += block_structure;
            }
            Event::Code(_) | Event::InlineMath(_) | Event::DisplayMath(_) => {
                evidence.markup += 2;
            }
            Event::Html(_) | Event::InlineHtml(_) => evidence.html += 4,
            Event::Rule => {
                evidence.markup += 3;
                evidence.block_structure += 3;
            }
            Event::FootnoteReference(_) | Event::TaskListMarker(_) => {
                evidence.markup += 3;
            }
            _ => {}
        }
    }
    evidence
}

#[derive(Default)]
struct TypstEvidence {
    valid: bool,
    score: usize,
}

fn typst_evidence(text: &str) -> TypstEvidence {
    let source = Source::detached(text);
    let (errors, _) = source.root().errors_and_warnings();
    if !errors.is_empty() {
        return TypstEvidence::default();
    }

    let mut evidence = TypstEvidence {
        valid: true,
        score: 0,
    };
    collect_typst_evidence(&LinkedNode::new(source.root()), &mut evidence);
    evidence
}

fn collect_typst_evidence(node: &LinkedNode, evidence: &mut TypstEvidence) {
    evidence.score += match node.kind() {
        SyntaxKind::Hash
        | SyntaxKind::Heading
        | SyntaxKind::Label
        | SyntaxKind::Ref
        | SyntaxKind::TermItem => 4,
        SyntaxKind::ListItem | SyntaxKind::EnumItem | SyntaxKind::Equation => 3,
        SyntaxKind::Strong | SyntaxKind::Emph | SyntaxKind::Raw => 1,
        _ => 0,
    };
    for child in node.children() {
        collect_typst_evidence(&child, evidence);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn distinguishes_plain_markdown_typst_and_html_with_real_parsers() {
        assert_eq!(
            detect_content_input_format("这是一段普通正文。"),
            ContentInputFormat::Plain
        );
        assert_eq!(
            detect_content_input_format(
                "# 一级标题\n\n包含 **粗体** 和 [链接](https://typst.app)。"
            ),
            ContentInputFormat::Markdown
        );
        assert_eq!(
            detect_content_input_format("#let answer = 42\n\n= Typst heading"),
            ContentInputFormat::Typst
        );
        assert_eq!(
            detect_content_input_format("<h1>HTML heading</h1><p>Body</p>"),
            ContentInputFormat::Html
        );
        assert_eq!(
            detect_content_input_format(
                "\\documentclass{article}\n\\begin{document}Hello\\end{document}"
            ),
            ContentInputFormat::Tex
        );
        assert_eq!(
            detect_content_input_format(
                "\\documentclass{article}\n\\usepackage{graphicx}\n\\section{Introduction}"
            ),
            ContentInputFormat::Tex
        );
        assert_eq!(
            detect_content_input_format(r"C:\\Users\\orange\\document.typ"),
            ContentInputFormat::Plain
        );
    }

    #[test]
    fn ambiguous_shared_markup_has_a_deterministic_default() {
        assert_eq!(
            detect_content_input_format("*strong* and _emphasis_"),
            ContentInputFormat::Markdown
        );
        let latex_with_markdown_like_body = format!(
            "\\documentclass{{article}}\n\\begin{{document}}\n{}\\end{{document}}",
            "Text with _underscores_ and [brackets].\n".repeat(32)
        );
        assert_eq!(
            detect_content_input_format(&latex_with_markdown_like_body),
            ContentInputFormat::Tex
        );
    }

    #[test]
    fn complete_touying_source_outranks_its_nested_list_markup() {
        let source =
            include_str!("../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
        assert_eq!(
            detect_content_input_format(source),
            ContentInputFormat::Typst
        );
    }

    #[test]
    fn markdown_document_with_latex_math_delimiters_is_not_a_tex_document() {
        let markdown = concat!(
            "# 数学公式 Markdown 示例\n\n",
            "这是一份包含常见数学公式的完整 Markdown 示例。\n\n",
            "## 1. 行内公式\n\n",
            "爱因斯坦的质能方程为 \\(E=mc^2\\)。\n\n",
            "圆的面积公式为 \\(S=\\pi r^2\\)，周长公式为 \\(C=2\\pi r\\)。\n\n",
            "## 2. 独立公式\n\n",
            "一元二次方程\n\n",
            "\\[\nax^2+bx+c=0\n\\]\n\n",
            "的求根公式为\n\n",
            "\\[\nx=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}\n\\]\n\n",
            "其中 \\(a\\ne 0\\)。\n"
        );

        let markdown_evidence = markdown_evidence(markdown);
        let tex_evidence = tex_evidence(markdown);
        let typst_evidence = typst_evidence(markdown);
        assert_eq!(
            detect_content_input_format(markdown),
            ContentInputFormat::Markdown,
            "markdown={}, tex={} (structure={}), typst={}",
            markdown_evidence.markup,
            tex_evidence.score,
            tex_evidence.has_source_structure,
            typst_evidence.score
        );
    }

    #[test]
    fn plain_text_is_encoded_without_line_shape_rules() {
        assert_eq!(
            escape_plain_text_to_typst("# title\n- item $x$"),
            "\\# title\n\\- item \\$x\\$"
        );
    }

    #[test]
    fn prepares_switchable_candidates_and_math_imports() {
        let plan = prepare_content_paste_with_mode(
            "Formula: $x^2$",
            MarkdownMathBindings::default(),
            MathConversionMode::Mitex,
        )
        .unwrap();
        assert_eq!(plan.detected_format, ContentInputFormat::Typst);
        assert!(
            plan.markdown_source
                .starts_with("#import \"@preview/mitex:0.2.7\": mi")
        );
        assert_eq!(plan.typst_source, "Formula: $x^2$");
        assert_eq!(plan.plain_source, "Formula: \\$x^2\\$");
    }

    #[test]
    fn prepares_an_ast_converted_latex_candidate() {
        let plan = prepare_content_paste(
            "\\documentclass{article}\n\\begin{document}\\section{Intro}Hello\\end{document}",
            MarkdownMathBindings::default(),
        )
        .unwrap();

        assert_eq!(plan.detected_format, ContentInputFormat::Tex);
        let source = plan
            .tex_source
            .expect("valid LaTeX should produce a Typst candidate");
        assert!(source.contains("= Intro"), "converted source: {source}");
        assert!(source.contains("Hello"), "converted source: {source}");
    }

    #[test]
    fn keeps_the_converter_result_available_for_diagnostic_preview() {
        let plan = prepare_content_paste(
            "\\documentclass{article}\n\\begin{document}",
            MarkdownMathBindings::default(),
        )
        .unwrap();

        assert_eq!(plan.detected_format, ContentInputFormat::Tex);
        assert!(plan.tex_source.is_some());
    }
}
