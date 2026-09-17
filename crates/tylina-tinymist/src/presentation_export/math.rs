use std::collections::{HashMap, HashSet};

use typst::{
    World,
    introspection::{Location, Tag},
    layout::{Frame, FrameItem},
    math::EquationElem,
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
    complex_locations: HashSet<Location>,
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

    pub(super) fn location_is_complex(&self, location: Location) -> bool {
        self.complex_locations.contains(&location)
    }
}

pub(super) fn analyze_math_equations(frame: &Frame, world: &dyn World) -> MathEquationAnalysis {
    fn mark_active_complex(active: &[Location], complex_locations: &mut HashSet<Location>) {
        complex_locations.extend(active.iter().copied());
    }

    fn visit(
        frame: &Frame,
        world: &dyn World,
        equations: &mut HashMap<EquationKey, bool>,
        active: &mut Vec<Location>,
        complex_locations: &mut HashSet<Location>,
    ) {
        for (_, item) in frame.items() {
            match item {
                FrameItem::Tag(Tag::Start(content, _)) => {
                    let Some(equation) = content.to_packed::<EquationElem>() else {
                        continue;
                    };
                    let location = content
                        .location()
                        .expect("frame equation start tags must be located");
                    active.push(location);
                    if equation
                        .block
                        .as_option()
                        .as_ref()
                        .copied()
                        .unwrap_or(false)
                    {
                        complex_locations.insert(location);
                    }
                }
                FrameItem::Tag(Tag::End(location, ..)) => {
                    if let Some(index) = active.iter().rposition(|candidate| candidate == location)
                    {
                        active.truncate(index);
                    }
                }
                FrameItem::Group(group) => {
                    visit(&group.frame, world, equations, active, complex_locations)
                }
                FrameItem::Text(text) => {
                    let is_math_font = text.font.font().info().flags.contains(FontFlags::MATH);
                    let info = (is_math_font || !active.is_empty())
                        .then(|| math_equation_info(world, text))
                        .flatten();
                    let Some((key, syntax_is_complex)) = info else {
                        if !active.is_empty() {
                            mark_active_complex(active, complex_locations);
                        }
                        continue;
                    };
                    equations
                        .entry(key)
                        .and_modify(|current| *current |= syntax_is_complex)
                        .or_insert(syntax_is_complex);
                    if syntax_is_complex {
                        mark_active_complex(active, complex_locations);
                    }
                }
                FrameItem::Shape(..) | FrameItem::Image(..) if !active.is_empty() => {
                    mark_active_complex(active, complex_locations);
                }
                _ => {}
            }
        }
    }

    let mut equations = HashMap::new();
    let mut active = vec![];
    let mut complex_locations = HashSet::new();
    visit(
        frame,
        world,
        &mut equations,
        &mut active,
        &mut complex_locations,
    );
    MathEquationAnalysis {
        equations,
        complex_locations,
    }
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
