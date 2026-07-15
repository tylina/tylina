use serde::{Deserialize, Serialize};
use tylax::latex_math_to_typst_with_diagnostics;
use typst::syntax::Source;

use crate::markdown::MathConversionMode;

const MITEX_PACKAGE: &str = "@preview/mitex:0.2.7";

#[derive(Debug, Clone, Copy, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MathPlacement {
    Inline,
    Display,
}

pub fn create_math_insertion_source(
    latex: &str,
    placement: MathPlacement,
    mode: MathConversionMode,
    binding_available: bool,
) -> Result<String, String> {
    let latex = latex.trim();
    if latex.is_empty() {
        return Err("formula is empty".into());
    }

    let source = match mode {
        MathConversionMode::Mitex => {
            let function = match placement {
                MathPlacement::Inline => "mi",
                MathPlacement::Display => "mitex",
            };
            let call = format!("#{function}({})", raw_literal(latex));
            if binding_available {
                call
            } else {
                format!(
                    "#{{\n  import \"{MITEX_PACKAGE}\": {function}\n  {function}({})\n}}",
                    raw_literal(latex)
                )
            }
        }
        MathConversionMode::NativeTypst => {
            let converted = latex_math_to_typst_with_diagnostics(latex);
            let expression = converted.output.trim();
            if expression.is_empty() {
                return Err("Tylax produced an empty Typst math expression".into());
            }
            match placement {
                MathPlacement::Inline => format!("${expression}$"),
                MathPlacement::Display => format!("$ {expression} $"),
            }
        }
    };

    let parsed = Source::detached(&source);
    let (errors, _) = parsed.root().errors_and_warnings();
    if let Some(error) = errors.first() {
        return Err(format!(
            "generated invalid Typst math source: {}",
            error.message
        ));
    }
    Ok(source)
}

pub(crate) fn raw_literal(value: &str) -> String {
    let longest = longest_backtick_run(value);
    let delimiter = "`".repeat(if longest == 0 {
        1
    } else {
        (longest + 1).max(3)
    });
    format!("{delimiter}{value}{delimiter}")
}

pub(crate) fn longest_backtick_run(value: &str) -> usize {
    let mut longest = 0;
    let mut current = 0;
    for character in value.chars() {
        if character == '`' {
            current += 1;
            longest = longest.max(current);
        } else {
            current = 0;
        }
    }
    longest
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_inline_mitex_call_when_binding_exists() {
        assert_eq!(
            create_math_insertion_source(
                r"E = mc^2",
                MathPlacement::Inline,
                MathConversionMode::Mitex,
                true,
            )
            .unwrap(),
            "#mi(`E = mc^2`)"
        );
    }

    #[test]
    fn scopes_missing_mitex_binding_without_breaking_inline_markup() {
        let source = create_math_insertion_source(
            r"\frac{a}{b}",
            MathPlacement::Inline,
            MathConversionMode::Mitex,
            false,
        )
        .unwrap();

        assert!(source.starts_with("#{\n  import \"@preview/mitex:0.2.7\": mi\n"));
        assert!(source.contains("mi(`\\frac{a}{b}`)"));
        assert!(!source.contains(";)"));
    }

    #[test]
    fn uses_display_mitex_binding() {
        let source = create_math_insertion_source(
            "x^2",
            MathPlacement::Display,
            MathConversionMode::Mitex,
            false,
        )
        .unwrap();

        assert!(source.contains(": mitex"));
        assert!(source.contains("mitex(`x^2`)"));
    }

    #[test]
    fn converts_latex_to_native_typst_with_tylax() {
        assert_eq!(
            create_math_insertion_source(
                r"\frac{a}{b}",
                MathPlacement::Inline,
                MathConversionMode::NativeTypst,
                false,
            )
            .unwrap(),
            "$a/b$"
        );
        assert_eq!(
            create_math_insertion_source(
                r"x^2",
                MathPlacement::Display,
                MathConversionMode::NativeTypst,
                false,
            )
            .unwrap(),
            "$ x^(2) $"
        );
    }

    #[test]
    fn chooses_a_safe_raw_delimiter() {
        assert_eq!(raw_literal("a`b"), "```a`b```");
    }

    #[test]
    fn rejects_an_empty_formula_before_source_planning() {
        assert_eq!(
            create_math_insertion_source(
                "  \n ",
                MathPlacement::Inline,
                MathConversionMode::Mitex,
                false,
            ),
            Err("formula is empty".into())
        );
    }
}
