use pulldown_cmark::{Event, Options, Parser, Tag};
use serde::Serialize;
use typst::syntax::{LinkedNode, Source, SyntaxKind};

use crate::markdown::{
    MarkdownMathBindings, MarkdownPastePlan, convert_markdown_to_typst, plan_markdown_paste,
};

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
    pub imported_math: crate::markdown::MarkdownMathRequirements,
}

pub fn prepare_content_paste(
    text: &str,
    bindings: MarkdownMathBindings,
) -> Result<ContentPastePlan, String> {
    let detected_format = detect_content_input_format(text);
    let MarkdownPastePlan {
        source: markdown_source,
        imported_math,
    } = plan_markdown_paste(convert_markdown_to_typst(text)?, bindings);

    Ok(ContentPastePlan {
        detected_format,
        plain_source: escape_plain_text_to_typst(text),
        markdown_source,
        typst_source: text.to_owned(),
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
    if typst.valid && typst.score > 0 && typst.score >= markdown.markup {
        return ContentInputFormat::Typst;
    }
    if markdown.markup > 0 {
        return ContentInputFormat::Markdown;
    }
    ContentInputFormat::Plain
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
}

fn markdown_evidence(text: &str) -> MarkdownEvidence {
    let options = Options::ENABLE_TABLES
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_MATH
        | Options::ENABLE_GFM;
    let mut evidence = MarkdownEvidence::default();
    for event in Parser::new_ext(text, options) {
        match event {
            Event::Start(tag) => {
                evidence.markup += match tag {
                    Tag::Heading { .. } | Tag::CodeBlock(_) | Tag::Table(_) => 4,
                    Tag::BlockQuote(_)
                    | Tag::List(_)
                    | Tag::FootnoteDefinition(_)
                    | Tag::DefinitionList => 3,
                    Tag::Link { .. } | Tag::Image { .. } | Tag::Strong => 3,
                    Tag::Emphasis | Tag::Strikethrough => 2,
                    Tag::HtmlBlock => {
                        evidence.html += 5;
                        0
                    }
                    _ => 0,
                };
            }
            Event::Code(_) | Event::InlineMath(_) | Event::DisplayMath(_) => {
                evidence.markup += 2;
            }
            Event::Html(_) | Event::InlineHtml(_) => evidence.html += 4,
            Event::FootnoteReference(_) | Event::Rule | Event::TaskListMarker(_) => {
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
    }

    #[test]
    fn ambiguous_shared_markup_has_a_deterministic_default() {
        assert_eq!(
            detect_content_input_format("*strong* and _emphasis_"),
            ContentInputFormat::Markdown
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
        let plan =
            prepare_content_paste("Formula: $x^2$", MarkdownMathBindings::default()).unwrap();
        assert_eq!(plan.detected_format, ContentInputFormat::Typst);
        assert!(
            plan.markdown_source
                .starts_with("#import \"@preview/mitex:0.2.7\": mi")
        );
        assert_eq!(plan.typst_source, "Formula: $x^2$");
        assert_eq!(plan.plain_source, "Formula: \\$x^2\\$");
    }
}
