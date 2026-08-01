use std::ops::Range;

use typst::syntax::{
    LinkedNode, SyntaxKind,
    ast::{self, AstNode},
};

use crate::{DocumentNodeKind, document::document_target_source_range};

use super::{BuiltHeading, NodeCandidate};

const PREVIEW_CHARACTER_LIMIT: usize = 72;
const HEADING_TITLE_CHARACTER_LIMIT: usize = 256;

pub(super) fn collect_markup_candidates<'a>(markup: &LinkedNode<'a>) -> Vec<NodeCandidate<'a>> {
    let mut candidates = Vec::new();
    let mut pending = Vec::new();

    for child in markup.children() {
        if candidates
            .last()
            .is_some_and(|candidate: &NodeCandidate<'_>| {
                candidate.range.start <= child.range().start
                    && child.range().end <= candidate.range.end
            })
        {
            continue;
        }
        if child.kind() == SyntaxKind::Parbreak {
            flush_pending(&mut candidates, &mut pending);
            continue;
        }
        let Some(kind) = standalone_kind(&child) else {
            pending.push(child);
            continue;
        };

        let leading_hash = pending
            .last()
            .filter(|candidate| {
                candidate.kind() == SyntaxKind::Hash && candidate.range().end == child.range().start
            })
            .cloned();
        if leading_hash.is_some() {
            pending.pop();
        }
        flush_pending(&mut candidates, &mut pending);
        let range = document_target_source_range(&child);
        candidates.push(NodeCandidate {
            kind,
            heading: heading_metadata(&child),
            range,
            roots: vec![child],
        });
    }
    flush_pending(&mut candidates, &mut pending);
    candidates
}

fn flush_pending<'a>(candidates: &mut Vec<NodeCandidate<'a>>, pending: &mut Vec<LinkedNode<'a>>) {
    let Some(first) = pending.iter().position(|node| !is_edge_trivia(node.kind())) else {
        pending.clear();
        return;
    };
    let last = pending
        .iter()
        .rposition(|node| !is_edge_trivia(node.kind()))
        .unwrap_or(first);
    let roots = pending[first..=last].to_vec();
    let kind = pending_kind(&roots);
    candidates.push(NodeCandidate {
        kind,
        heading: None,
        range: roots[0].range().start..roots.last().unwrap().range().end,
        roots,
    });
    pending.clear();
}

fn is_edge_trivia(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        SyntaxKind::Space | SyntaxKind::Parbreak | SyntaxKind::End
    )
}

fn standalone_kind(node: &LinkedNode) -> Option<DocumentNodeKind> {
    Some(match node.kind() {
        SyntaxKind::Heading => DocumentNodeKind::Heading,
        SyntaxKind::ListItem => DocumentNodeKind::BulletItem,
        SyntaxKind::EnumItem => DocumentNodeKind::NumberedItem,
        SyntaxKind::TermItem => DocumentNodeKind::TermItem,
        SyntaxKind::Equation
            if node
                .get()
                .cast::<ast::Equation>()
                .is_some_and(|equation| equation.block()) =>
        {
            DocumentNodeKind::Equation
        }
        SyntaxKind::Raw if node.get().cast::<ast::Raw>().is_some_and(|raw| raw.block()) => {
            DocumentNodeKind::Raw
        }
        SyntaxKind::LetBinding => DocumentNodeKind::Binding,
        SyntaxKind::SetRule | SyntaxKind::ShowRule => DocumentNodeKind::Rule,
        SyntaxKind::ModuleImport => DocumentNodeKind::Import,
        SyntaxKind::ModuleInclude => DocumentNodeKind::Include,
        SyntaxKind::LineComment | SyntaxKind::BlockComment | SyntaxKind::Shebang => {
            DocumentNodeKind::Comment
        }
        SyntaxKind::Error => DocumentNodeKind::Error,
        _ => return None,
    })
}

fn heading_metadata(node: &LinkedNode) -> Option<BuiltHeading> {
    let heading = node.get().cast::<ast::Heading>()?;
    let body = heading.body().to_untyped();
    let title_range = node
        .children()
        .find(|child| std::ptr::eq(child.get(), body))?
        .range();
    Some(BuiltHeading {
        level: heading.depth().get(),
        title_range,
    })
}

fn pending_kind(roots: &[LinkedNode]) -> DocumentNodeKind {
    if roots.iter().any(contains_error) {
        return DocumentNodeKind::Error;
    }
    let significant = roots
        .iter()
        .filter(|node| !node.kind().is_trivia())
        .collect::<Vec<_>>();
    if significant.len() == 2 && significant[0].kind() == SyntaxKind::Hash {
        return DocumentNodeKind::Code;
    }
    DocumentNodeKind::Paragraph
}

fn contains_error(node: &LinkedNode) -> bool {
    node.kind() == SyntaxKind::Error || node.children().any(|child| contains_error(&child))
}

pub(super) fn source_preview(source: &str, range: &Range<usize>) -> String {
    bounded_source_preview(source, range, PREVIEW_CHARACTER_LIMIT)
}

pub(super) fn heading_title(source: &str, range: &Range<usize>) -> String {
    bounded_source_preview(source, range, HEADING_TITLE_CHARACTER_LIMIT)
}

fn bounded_source_preview(source: &str, range: &Range<usize>, character_limit: usize) -> String {
    let normalized = source
        .get(range.clone())
        .unwrap_or_default()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let mut characters = normalized.chars();
    let preview = characters
        .by_ref()
        .take(character_limit)
        .collect::<String>();
    if characters.next().is_some() {
        format!("{preview}…")
    } else {
        preview
    }
}
