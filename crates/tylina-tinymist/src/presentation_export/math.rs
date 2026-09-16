use std::collections::HashMap;

use typst::{
    World,
    layout::{Frame, FrameItem},
    syntax::{FileId, LinkedNode, SyntaxKind, ast},
    text::{FontFlags, TextItem},
};

#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub(super) struct EquationKey {
    file_id: FileId,
    start: usize,
    end: usize,
}

pub(super) struct MathEquationAnalysis {
    equations: HashMap<EquationKey, bool>,
}

impl MathEquationAnalysis {
    pub(super) fn editable_key(&self, world: &dyn World, text: &TextItem) -> Option<EquationKey> {
        let key = math_equation_key(world, text)?;
        self.equations
            .get(&key)
            .is_some_and(|complex| !complex)
            .then_some(key)
    }

    pub(super) fn complex_key(&self, world: &dyn World, text: &TextItem) -> Option<EquationKey> {
        let key = math_equation_key(world, text)?;
        self.equations
            .get(&key)
            .copied()
            .unwrap_or(false)
            .then_some(key)
    }
}

pub(super) fn analyze_math_equations(frame: &Frame, world: &dyn World) -> MathEquationAnalysis {
    fn visit(frame: &Frame, world: &dyn World, equations: &mut HashMap<EquationKey, bool>) {
        for (_, item) in frame.items() {
            match item {
                FrameItem::Group(group) => visit(&group.frame, world, equations),
                FrameItem::Text(text)
                    if text.font.font().info().flags.contains(FontFlags::MATH) =>
                {
                    let Some((key, syntax_is_complex)) = math_equation_info(world, text) else {
                        continue;
                    };
                    equations
                        .entry(key)
                        .and_modify(|current| *current |= syntax_is_complex)
                        .or_insert(syntax_is_complex);
                }
                _ => {}
            }
        }
    }

    let mut equations = HashMap::new();
    visit(frame, world, &mut equations);
    MathEquationAnalysis { equations }
}

fn math_equation_key(world: &dyn World, text: &TextItem) -> Option<EquationKey> {
    math_equation_info(world, text).map(|(key, _)| key)
}

fn math_equation_info(world: &dyn World, text: &TextItem) -> Option<(EquationKey, bool)> {
    let span = text
        .glyphs
        .iter()
        .map(|glyph| glyph.span.0)
        .find(|span| span.id().is_some())?;
    let file_id = span.id()?;
    let source = world.source(file_id).ok()?;
    let mut current = source.find(span)?;
    loop {
        if current.kind() == SyntaxKind::Equation {
            let range = current.range();
            let equation = current.cast::<ast::Equation>()?;
            return Some((
                EquationKey {
                    file_id,
                    start: range.start,
                    end: range.end,
                },
                equation.block() || has_complex_math_syntax(&current),
            ));
        }
        current = current.parent()?.clone();
    }
}

fn has_complex_math_syntax(node: &LinkedNode<'_>) -> bool {
    node.children().any(|child| {
        matches!(
            child.kind(),
            SyntaxKind::MathFrac
                | SyntaxKind::MathRoot
                | SyntaxKind::MathCall
                | SyntaxKind::MathAlignPoint
        ) || has_complex_math_syntax(&child)
    })
}
