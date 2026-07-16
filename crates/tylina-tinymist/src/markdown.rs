use std::ops::Range;

use cmarker_typst::{Flags, HeadingLabels, HtmlTagMap, Options};
use serde::{Deserialize, Serialize};
use tylax::latex_math_to_typst_with_diagnostics;
use typst::syntax::{LinkedNode, Source, SyntaxKind, ast, is_valid_label_literal_id};

use crate::markdown_math::normalize_markdown_math_delimiters;
use crate::math::{longest_backtick_run, raw_literal};

const MITEX_PACKAGE: &str = "@preview/mitex:0.2.7";

#[derive(Debug, Clone, Copy, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum MathConversionMode {
    Mitex,
    #[default]
    NativeTypst,
}

#[derive(Debug, Clone, Copy, Default, Eq, PartialEq, Serialize)]
pub struct MarkdownMathRequirements {
    pub inline: bool,
    pub display: bool,
}

#[derive(Debug, Clone, Eq, PartialEq)]
pub struct MarkdownConversion {
    pub source: String,
    pub math: MarkdownMathRequirements,
}

#[derive(Debug, Clone, Copy, Default, Eq, PartialEq)]
pub struct MarkdownMathBindings {
    pub inline: bool,
    pub display: bool,
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownPastePlan {
    pub source: String,
    pub imported_math: MarkdownMathRequirements,
}

pub fn convert_markdown_to_typst(markdown: &str) -> Result<MarkdownConversion, String> {
    convert_markdown_to_typst_with_mode(markdown, MathConversionMode::default())
}

pub fn convert_markdown_to_typst_with_mode(
    markdown: &str,
    math_conversion_mode: MathConversionMode,
) -> Result<MarkdownConversion, String> {
    let markdown = normalize_markdown_math_delimiters(markdown);
    let html_tags = HtmlTagMap::new();
    let output = cmarker_typst::run(
        &markdown,
        Options {
            html_tags: &html_tags,
            label_prefix: "",
            label_use_prefix: "",
            heading_labels: HeadingLabels::GitHub,
            flags: Flags::MATH | Flags::TASK_LISTS,
            h1_level: 1,
        },
    )?;
    let source = String::from_utf8(output)
        .map_err(|error| format!("cmarker produced invalid UTF-8: {error}"))?;
    normalize_cmarker_source(source, math_conversion_mode)
}

pub fn prepare_markdown_paste(
    markdown: &str,
    bindings: MarkdownMathBindings,
) -> Result<MarkdownPastePlan, String> {
    let conversion = convert_markdown_to_typst(markdown)?;
    Ok(plan_markdown_paste(conversion, bindings))
}

pub fn plan_markdown_paste(
    conversion: MarkdownConversion,
    bindings: MarkdownMathBindings,
) -> MarkdownPastePlan {
    let imported_math = MarkdownMathRequirements {
        inline: conversion.math.inline && !bindings.inline,
        display: conversion.math.display && !bindings.display,
    };
    let mut source = String::new();
    if imported_math.inline || imported_math.display {
        source.push_str("#import \"");
        source.push_str(MITEX_PACKAGE);
        source.push_str("\": ");
        if imported_math.inline {
            source.push_str("mi");
            if imported_math.display {
                source.push_str(", ");
            }
        }
        if imported_math.display {
            source.push_str("mitex");
        }
        source.push_str("\n\n");
    }
    source.push_str(&conversion.source);

    MarkdownPastePlan {
        source,
        imported_math,
    }
}

#[derive(Debug)]
struct MathCall {
    range: Range<usize>,
    latex: String,
    block: bool,
}

#[derive(Debug)]
struct RawBlockCall {
    body: String,
    lang: Option<String>,
}

#[derive(Debug)]
struct SourceRewrite {
    range: Range<usize>,
    replacement: String,
}

fn normalize_cmarker_source(
    mut source: String,
    math_conversion_mode: MathConversionMode,
) -> Result<MarkdownConversion, String> {
    let parsed = Source::detached(&source);
    let (errors, _) = parsed.root().errors_and_warnings();
    if let Some(error) = errors.first() {
        return Err(format!(
            "cmarker produced invalid Typst source: {}",
            error.message
        ));
    }

    let root = LinkedNode::new(parsed.root());
    let mut rewrites = Vec::new();
    let mut requirements = MarkdownMathRequirements::default();
    collect_cmarker_rewrites(
        &root,
        &mut rewrites,
        &mut requirements,
        math_conversion_mode,
    )?;
    rewrites.sort_by_key(|rewrite| rewrite.range.start);

    for pair in rewrites.windows(2) {
        if pair[0].range.end > pair[1].range.start {
            return Err("cmarker normalization produced overlapping source edits".into());
        }
    }
    for rewrite in rewrites.into_iter().rev() {
        source.replace_range(rewrite.range, &rewrite.replacement);
    }

    let normalized = Source::detached(&source);
    let (errors, _) = normalized.root().errors_and_warnings();
    if let Some(error) = errors.first() {
        return Err(format!(
            "cmarker normalization produced invalid Typst source: {}",
            error.message
        ));
    }

    Ok(MarkdownConversion {
        source,
        math: requirements,
    })
}

fn collect_cmarker_rewrites(
    node: &LinkedNode,
    rewrites: &mut Vec<SourceRewrite>,
    requirements: &mut MarkdownMathRequirements,
    math_conversion_mode: MathConversionMode,
) -> Result<(), String> {
    if node.kind() == SyntaxKind::Markup {
        collect_markup_rewrites(node, rewrites);
    }

    if node.kind() == SyntaxKind::Escape
        && let Some(escape) = node.get().cast::<ast::Escape>()
        && escape.get() == '.'
    {
        rewrites.push(SourceRewrite {
            range: node.range(),
            replacement: ".".into(),
        });
        return Ok(());
    }

    if node.kind() == SyntaxKind::FuncCall
        && let Some(call) = node.get().cast::<ast::FuncCall>()
        && let Some(math) = parse_cmarker_math_call(call, node.range())
    {
        let (range, replacement) = match math_conversion_mode {
            MathConversionMode::Mitex => {
                let function = if math.block {
                    requirements.display = true;
                    "mitex"
                } else {
                    requirements.inline = true;
                    "mi"
                };
                (
                    embedded_call_range_without_semicolon(node, math.range),
                    format!("{function}({})", raw_literal(&math.latex)),
                )
            }
            MathConversionMode::NativeTypst => {
                let converted = latex_math_to_typst_with_diagnostics(&math.latex);
                let expression = converted.output.trim();
                if expression.is_empty() && !math.latex.trim().is_empty() {
                    return Err("Tylax produced an empty Typst math expression".into());
                }
                let replacement = if math.block {
                    format!("$ {expression} $")
                } else {
                    format!("${expression}$")
                };
                (embedded_call_range_with_hash(node, math.range), replacement)
            }
        };
        rewrites.push(SourceRewrite { range, replacement });
        return Ok(());
    }

    for child in node.children() {
        collect_cmarker_rewrites(&child, rewrites, requirements, math_conversion_mode)?;
    }
    Ok(())
}

fn collect_markup_rewrites(markup: &LinkedNode, rewrites: &mut Vec<SourceRewrite>) {
    let children = markup.children().collect::<Vec<_>>();
    let mut index = 0;
    while index < children.len() {
        if children[index].kind() != SyntaxKind::Hash
            || index + 1 >= children.len()
            || children[index + 1].kind() != SyntaxKind::FuncCall
        {
            index += 1;
            continue;
        }

        let hash = &children[index];
        let call_node = &children[index + 1];
        let Some(call) = call_node.get().cast::<ast::FuncCall>() else {
            index += 1;
            continue;
        };

        if index + 2 < children.len()
            && children[index + 2].kind() == SyntaxKind::Semicolon
            && let Some(label) = parse_cmarker_label_call(call)
            && is_valid_label_literal_id(&label)
        {
            let semicolon = &children[index + 2];
            let (range, replacement) = if index >= 2
                && children[index - 2].kind() == SyntaxKind::Heading
                && children[index - 1].kind() == SyntaxKind::Space
            {
                (
                    children[index - 1].range().start..semicolon.range().end,
                    format!(" <{label}>"),
                )
            } else {
                (
                    hash.range().start..semicolon.range().end,
                    format!("<{label}>"),
                )
            };
            rewrites.push(SourceRewrite { range, replacement });
            index += 3;
            continue;
        }

        if let Some(raw) = parse_cmarker_raw_block_call(call)
            && let Some(replacement) = fenced_raw_block(&raw.body, raw.lang.as_deref())
        {
            let mut end = call_node.range().end;
            if index + 2 < children.len() && children[index + 2].kind() == SyntaxKind::Semicolon {
                end = children[index + 2].range().end;
            }
            rewrites.push(SourceRewrite {
                range: hash.range().start..end,
                replacement,
            });
        }

        index += 1;
    }
}

fn embedded_call_range_without_semicolon(
    node: &LinkedNode,
    mut range: Range<usize>,
) -> Range<usize> {
    if node.parent_kind() == Some(SyntaxKind::Markup)
        && node
            .prev_sibling_with_trivia()
            .is_some_and(|sibling| sibling.kind() == SyntaxKind::Hash)
        && let Some(semicolon) = node.next_sibling_with_trivia()
        && semicolon.kind() == SyntaxKind::Semicolon
    {
        range.end = semicolon.range().end;
    }
    range
}

fn embedded_call_range_with_hash(node: &LinkedNode, mut range: Range<usize>) -> Range<usize> {
    if node.parent_kind() == Some(SyntaxKind::Markup) {
        if let Some(hash) = node.prev_sibling_with_trivia()
            && hash.kind() == SyntaxKind::Hash
        {
            range.start = hash.range().start;
        }
        if let Some(semicolon) = node.next_sibling_with_trivia()
            && semicolon.kind() == SyntaxKind::Semicolon
        {
            range.end = semicolon.range().end;
        }
    }
    range
}

fn parse_cmarker_math_call(call: ast::FuncCall, range: Range<usize>) -> Option<MathCall> {
    let ast::Expr::Ident(callee) = call.callee() else {
        return None;
    };
    if callee.as_str() != "math" {
        return None;
    }

    let mut block = None;
    let mut latex = None;
    let mut item_count = 0;
    for item in call.args().items() {
        item_count += 1;
        match item {
            ast::Arg::Named(named) if named.name().as_str() == "block" => {
                let ast::Expr::Bool(value) = named.expr() else {
                    return None;
                };
                block = Some(value.get());
            }
            ast::Arg::Pos(ast::Expr::Str(value)) => {
                latex = Some(value.get().to_string());
            }
            _ => return None,
        }
    }

    (item_count == 2).then_some(MathCall {
        range,
        latex: latex?,
        block: block?,
    })
}

fn parse_cmarker_label_call(call: ast::FuncCall) -> Option<String> {
    let ast::Expr::Ident(callee) = call.callee() else {
        return None;
    };
    if callee.as_str() != "label" {
        return None;
    }

    let mut items = call.args().items();
    let ast::Arg::Pos(ast::Expr::Str(label)) = items.next()? else {
        return None;
    };
    items.next().is_none().then(|| label.get().to_string())
}

fn parse_cmarker_raw_block_call(call: ast::FuncCall) -> Option<RawBlockCall> {
    let ast::Expr::Ident(callee) = call.callee() else {
        return None;
    };
    if callee.as_str() != "raw" {
        return None;
    }

    let mut block = None;
    let mut lang = None;
    let mut saw_lang = false;
    let mut body = None;
    for item in call.args().items() {
        match item {
            ast::Arg::Named(named) if named.name().as_str() == "block" => {
                if block.is_some() {
                    return None;
                }
                let ast::Expr::Bool(value) = named.expr() else {
                    return None;
                };
                block = Some(value.get());
            }
            ast::Arg::Named(named) if named.name().as_str() == "lang" => {
                if saw_lang {
                    return None;
                }
                let ast::Expr::Str(value) = named.expr() else {
                    return None;
                };
                saw_lang = true;
                lang = Some(value.get().to_string());
            }
            ast::Arg::Pos(ast::Expr::Str(value)) => {
                if body.is_some() {
                    return None;
                }
                body = Some(value.get().to_string());
            }
            _ => return None,
        }
    }

    (block == Some(true)).then_some(RawBlockCall { body: body?, lang })
}

fn fenced_raw_block(body: &str, lang: Option<&str>) -> Option<String> {
    let delimiter = "`".repeat((longest_backtick_run(body) + 1).max(3));
    let trailing_newline = if body.ends_with('\n') { "" } else { "\n" };
    let candidate = format!(
        "{delimiter}{}\n{body}{trailing_newline}{delimiter}",
        lang.unwrap_or_default()
    );
    let parsed = Source::detached(&candidate);
    let (errors, _) = parsed.root().errors_and_warnings();
    if !errors.is_empty() {
        return None;
    }

    let markup = parsed.root().cast::<ast::Markup>()?;
    let mut expressions = markup.exprs();
    let ast::Expr::Raw(raw) = expressions.next()? else {
        return None;
    };
    if expressions.next().is_some() || !raw.block() {
        return None;
    }
    let parsed_lang = raw.lang().map(|value| value.get().as_str());
    let expected_lang = lang.filter(|value| !value.is_empty());
    (parsed_lang == expected_lang).then_some(candidate)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_commonmark_with_cmarker() {
        let converted = convert_markdown_to_typst("# Heading\n\n- first\n- **second** with `code`")
            .expect("markdown should convert");

        assert!(converted.source.contains("= Heading"));
        assert!(converted.source.contains("#list("));
        assert!(converted.source.contains("#strong[second]"));
        assert!(converted.source.contains("#raw(block:false,\"code\")"));
        assert!(converted.source.contains("<heading>"));
        assert_eq!(converted.math, MarkdownMathRequirements::default());
    }

    #[test]
    fn converts_inline_and_display_math_to_mitex_calls() {
        let converted = convert_markdown_to_typst_with_mode(
            "Inline $E = mc^2$.\n\n$$x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}$$",
            MathConversionMode::Mitex,
        )
        .expect("markdown math should convert");

        assert!(converted.source.contains("#mi(`E = mc^2`)"));
        assert!(
            converted
                .source
                .contains("#mitex(`x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}`)")
        );
        assert!(!converted.source.contains("#mi(`E = mc^2`);"));
        assert!(
            !converted
                .source
                .contains("#mitex(`x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}`);")
        );
        assert_eq!(
            converted.math,
            MarkdownMathRequirements {
                inline: true,
                display: true,
            }
        );
    }

    #[test]
    fn converts_bracket_and_dollar_markdown_math_delimiters() {
        let converted = convert_markdown_to_typst_with_mode(
            concat!(
                "Inline \\(E = mc^2\\).\n\n",
                "\\[\nx=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}\n\\]\n\n",
                "$$y=\\pi r^2$$"
            ),
            MathConversionMode::Mitex,
        )
        .expect("all supported Markdown math delimiters should convert");

        assert!(converted.source.contains("#mi(`E = mc^2`)"));
        assert!(
            converted
                .source
                .contains("#mitex(`\nx=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}\n`)"),
            "{}",
            converted.source
        );
        assert!(converted.source.contains("#mitex(`y=\\pi r^2`)"));
        assert_eq!(
            converted.math,
            MarkdownMathRequirements {
                inline: true,
                display: true,
            }
        );
    }

    #[test]
    fn chooses_a_safe_raw_delimiter_for_math() {
        let converted = convert_markdown_to_typst_with_mode("$a`b$", MathConversionMode::Mitex)
            .expect("math containing a backtick should convert");

        assert_eq!(converted.source, "#mi(```a`b```)");
    }

    #[test]
    fn normalizes_numbered_headings_labels_and_fenced_code() {
        let converted = convert_markdown_to_typst(concat!(
            "## 1. 行内公式\n\n",
            "爱因斯坦质能方程为 $E = mc^2$。\n\n",
            "Markdown 源码：\n\n",
            "```\n爱因斯坦质能方程为 \\(E = mc^2\\)。\n```"
        ))
        .expect("rich Markdown should normalize to idiomatic Typst source");

        assert!(converted.source.contains("== 1. 行内公式 <1-行内公式>"));
        assert!(!converted.source.contains("1\\."));
        assert!(!converted.source.contains("#label("));
        assert!(
            converted
                .source
                .contains("```\n爱因斯坦质能方程为 \\(E = mc^2\\)。\n```")
        );
        assert!(!converted.source.contains("#raw(block:true"));
    }

    #[test]
    fn chooses_a_safe_fence_for_code_containing_backticks() {
        let converted = convert_markdown_to_typst("````text\nbefore ``` after\n````")
            .expect("fenced code containing backticks should convert");

        assert!(
            converted
                .source
                .contains("````text\nbefore ``` after\n````")
        );
    }

    #[test]
    fn preserves_functional_raw_when_the_language_cannot_be_fenced_losslessly() {
        let converted = convert_markdown_to_typst("```C++\nint main() {}\n```")
            .expect("unusual language tags should remain valid Typst");

        assert!(converted.source.contains("#raw(block:true,lang:\"C++\""));
        assert!(!converted.source.contains("```C++"));
    }

    #[test]
    fn imports_required_math_bindings_once_per_paste() {
        let plan = plan_markdown_paste(
            convert_markdown_to_typst_with_mode(
                "Inline $x$.\n\n$$y$$\n\nMore $z$.",
                MathConversionMode::Mitex,
            )
            .expect("markdown math should convert"),
            MarkdownMathBindings::default(),
        );

        assert!(
            plan.source
                .starts_with("#import \"@preview/mitex:0.2.7\": mi, mitex\n\n")
        );
        assert_eq!(plan.source.matches("#import").count(), 1);
        assert_eq!(plan.source.matches("#mi(").count(), 2);
        assert_eq!(plan.source.matches("#mitex(").count(), 1);
        assert_eq!(
            plan.imported_math,
            MarkdownMathRequirements {
                inline: true,
                display: true,
            }
        );
    }

    #[test]
    fn reuses_available_math_bindings() {
        let plan = plan_markdown_paste(
            convert_markdown_to_typst_with_mode("$x$\n\n$$y$$", MathConversionMode::Mitex)
                .expect("markdown math should convert"),
            MarkdownMathBindings {
                inline: true,
                display: false,
            },
        );

        assert!(
            plan.source
                .starts_with("#import \"@preview/mitex:0.2.7\": mitex\n\n")
        );
        assert!(!plan.source.contains(": mi,"));
        assert_eq!(
            plan.imported_math,
            MarkdownMathRequirements {
                inline: false,
                display: true,
            }
        );
    }

    #[test]
    fn converts_gfm_tables_through_cmarker() {
        let converted = convert_markdown_to_typst(
            "| Name | Value |\n| :--- | ---: |\n| **Alpha** | [1](https://example.com/a) |",
        )
        .expect("GFM table should convert");

        assert!(converted.source.contains("#table("));
        assert!(converted.source.contains("table.header("));
        assert!(converted.source.contains("#strong[Alpha]"));
        assert!(
            converted
                .source
                .contains("#link(\"https://example.com/a\")")
        );
        assert_eq!(converted.math, MarkdownMathRequirements::default());
    }

    #[test]
    fn does_not_rewrite_literal_math_calls_inside_markdown_code() {
        let converted = convert_markdown_to_typst(
            "`#math(block:false,\"x\")`\n\n```typst\n#math(block:true,\"y\")\n```",
        )
        .expect("Markdown code should convert");

        assert!(converted.source.contains("#raw(block:false,"));
        assert!(
            converted
                .source
                .contains("```typst\n#math(block:true,\"y\")\n```")
        );
        assert!(!converted.source.contains("#mi("));
        assert!(!converted.source.contains("#mitex("));
        assert_eq!(converted.math, MarkdownMathRequirements::default());
    }

    #[test]
    fn converts_markdown_math_to_native_typst_with_tylax() {
        let converted = convert_markdown_to_typst_with_mode(
            "Energy \\(E = mc^2\\).\n\n\\[\nx=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}\n\\]",
            MathConversionMode::NativeTypst,
        )
        .expect("Tylax math should produce valid native Typst source");

        assert!(!converted.source.contains("#mi("));
        assert!(!converted.source.contains("#mitex("));
        assert!(!converted.source.contains("@preview/mitex"));
        assert!(converted.source.contains("$E"), "{}", converted.source);
        assert!(converted.source.contains("sqrt"));
        assert_eq!(converted.math, MarkdownMathRequirements::default());
    }
}
