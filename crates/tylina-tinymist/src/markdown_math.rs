use markdown_it::parser::inline::{InlineRule, InlineState};
use markdown_it::plugins::cmark::inline::escape::EscapeScanner;
use markdown_it::{MarkdownIt, Node, NodeValue};

#[derive(Debug)]
struct BracketMath {
    display: bool,
}

impl NodeValue for BracketMath {}

struct BracketMathScanner;

impl InlineRule for BracketMathScanner {
    const MARKER: char = '\\';

    fn run(state: &mut InlineState) -> Option<(Node, usize)> {
        let input = &state.src[state.pos..state.pos_max];
        let (closing, display) = if input.starts_with("\\(") {
            ("\\)", false)
        } else if input.starts_with("\\[") {
            ("\\]", true)
        } else {
            return None;
        };

        let mut cursor = 2;
        while cursor < input.len() {
            if input[cursor..].starts_with(closing) {
                return (cursor > 2)
                    .then(|| (Node::new(BracketMath { display }), cursor + closing.len()));
            }
            if input[cursor..].starts_with("\\\\") {
                cursor += 2;
                continue;
            }
            let character = input[cursor..].chars().next()?;
            if !display && matches!(character, '\r' | '\n') {
                return None;
            }
            cursor += character.len_utf8();
        }
        None
    }
}

#[derive(Debug)]
struct MathReplacement {
    start: usize,
    end: usize,
    display: bool,
}

/// Run the bracket-delimiter extension as part of a CommonMark parse, then
/// translate only parser-confirmed math nodes into cmarker's native delimiters.
pub(crate) fn normalize_markdown_math_delimiters(markdown: &str) -> String {
    let mut parser = MarkdownIt::new();
    markdown_it::plugins::cmark::add(&mut parser);
    markdown_it::plugins::extra::add(&mut parser);
    parser
        .inline
        .add_rule::<BracketMathScanner>()
        .before::<EscapeScanner>();

    let root = parser.parse(markdown);
    let mut replacements = Vec::new();
    root.walk(|node, _| {
        let Some(math) = node.cast::<BracketMath>() else {
            return;
        };
        let Some(source) = node.srcmap else {
            return;
        };
        let (start, end) = source.get_byte_offsets();
        replacements.push(MathReplacement {
            start,
            end,
            display: math.display,
        });
    });
    if replacements.is_empty() {
        return markdown.to_owned();
    }

    replacements.sort_by_key(|replacement| replacement.start);
    let mut normalized = markdown.to_owned();
    for replacement in replacements.into_iter().rev() {
        let content = &markdown[(replacement.start + 2)..(replacement.end - 2)];
        let delimiter = if replacement.display { "$$" } else { "$" };
        normalized.replace_range(
            replacement.start..replacement.end,
            &format!("{delimiter}{content}{delimiter}"),
        );
    }
    normalized
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_only_parser_confirmed_bracket_math_nodes() {
        assert_eq!(
            normalize_markdown_math_delimiters("Inline \\(x_i\\).\n\n\\[y^2\\]"),
            "Inline $x_i$.\n\n$$y^2$$"
        );
        assert_eq!(
            normalize_markdown_math_delimiters(
                "`\\(code\\)`\n\n```text\n\\[also code\\]\n```\n\nUnmatched \\(text"
            ),
            "`\\(code\\)`\n\n```text\n\\[also code\\]\n```\n\nUnmatched \\(text"
        );
        assert_eq!(
            normalize_markdown_math_delimiters(r"Escaped \\(text\\)"),
            r"Escaped \\(text\\)"
        );
    }
}
