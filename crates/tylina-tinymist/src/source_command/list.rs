use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast};

use crate::SourceCommandPlan;

use super::{ancestor_of_any_kind, normalize_explicit_ordered_plan, single_edit_plan};

const DOCUMENT_PARAGRAPH_BREAK_SOURCE: &str = "~";

pub(super) fn continue_list(source: &str, selection: Range<usize>) -> Option<SourceCommandPlan> {
    let enter = EnterRange::new(source, selection)?;
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let leaf = root.leaf_at(enter.item_probe(), Side::Before)?;
    if is_inside_block_raw(&leaf, &enter) {
        return continue_plain_indentation(source, enter, true);
    }
    if let Some(item) = list_item_at_enter_boundary(&leaf) {
        return continue_item(source, enter, item);
    }

    continue_plain_indentation(source, enter, false)
}

pub(super) fn finish_document_paragraph_break(
    source: &str,
    selection: Range<usize>,
) -> Option<SourceCommandPlan> {
    if source.get(selection.clone())? != DOCUMENT_PARAGRAPH_BREAK_SOURCE {
        return None;
    }

    let mut candidate = source.to_owned();
    candidate.replace_range(selection.clone(), "\n\n");
    let break_range = selection.start..selection.start + 2;
    let (result, selection_start, selection_end) =
        if let Some(plan) = continue_list(&candidate, break_range) {
            let result = apply_source_command_plan(&candidate, &plan)?;
            (
                result,
                plan.selection_start_offset,
                plan.selection_end_offset,
            )
        } else {
            (candidate, selection.start + 2, selection.start + 2)
        };
    minimal_source_command_plan(source, &result, selection_start, selection_end)
}

fn apply_source_command_plan(source: &str, plan: &SourceCommandPlan) -> Option<String> {
    let mut result = source.to_owned();
    let mut edits = plan.edits.iter().collect::<Vec<_>>();
    edits.sort_by(|left, right| right.start_offset.cmp(&left.start_offset));
    let mut next_start = source.len();
    for edit in edits {
        if edit.start_offset > edit.end_offset
            || edit.end_offset > next_start
            || !result.is_char_boundary(edit.start_offset)
            || !result.is_char_boundary(edit.end_offset)
        {
            return None;
        }
        result.replace_range(edit.start_offset..edit.end_offset, &edit.replacement);
        next_start = edit.start_offset;
    }
    Some(result)
}

fn minimal_source_command_plan(
    source: &str,
    result: &str,
    selection_start: usize,
    selection_end: usize,
) -> Option<SourceCommandPlan> {
    if selection_start > selection_end || selection_end > result.len() {
        return None;
    }
    let mut prefix = source
        .bytes()
        .zip(result.bytes())
        .take_while(|(left, right)| left == right)
        .count();
    while !source.is_char_boundary(prefix) || !result.is_char_boundary(prefix) {
        prefix = prefix.checked_sub(1)?;
    }

    let source_tail = &source[prefix..];
    let result_tail = &result[prefix..];
    let mut suffix = source_tail
        .bytes()
        .rev()
        .zip(result_tail.bytes().rev())
        .take_while(|(left, right)| left == right)
        .count();
    while !source.is_char_boundary(source.len() - suffix)
        || !result.is_char_boundary(result.len() - suffix)
    {
        suffix = suffix.checked_sub(1)?;
    }

    Some(single_edit_plan(
        prefix..source.len() - suffix,
        result[prefix..result.len() - suffix].to_owned(),
        selection_start,
        selection_end,
    ))
}

struct EnterRange {
    edit: Range<usize>,
    tail_start: usize,
    expanded: bool,
}

impl EnterRange {
    fn new(source: &str, selection: Range<usize>) -> Option<Self> {
        if selection.end == 0 {
            return None;
        }
        if selection.is_empty() {
            let line_start = source[..selection.end]
                .rfind('\n')
                .map_or(0, |position| position + 1);
            if !source[line_start..selection.end]
                .bytes()
                .all(|byte| matches!(byte, b' ' | b'\t'))
            {
                return None;
            }
            return Some(Self {
                edit: line_start..selection.end,
                tail_start: selection.end,
                expanded: false,
            });
        }

        if !matches!(&source[selection.clone()], "\n" | "\n\n") {
            return None;
        }
        Some(Self {
            edit: selection.clone(),
            tail_start: selection.end,
            expanded: true,
        })
    }

    fn item_probe(&self) -> usize {
        if self.expanded {
            self.edit.start
        } else {
            self.edit.start.saturating_sub(1)
        }
    }

    fn command_end(&self) -> usize {
        self.edit.end
    }

    fn item_end(&self) -> usize {
        if self.expanded {
            self.edit.start
        } else {
            self.edit.start.saturating_sub(1)
        }
    }

    fn prefix(&self) -> &'static str {
        if self.expanded { "\n" } else { "" }
    }
}

fn continue_item(
    source: &str,
    enter: EnterRange,
    item: LinkedNode<'_>,
) -> Option<SourceCommandPlan> {
    if !item_reaches_enter_boundary(source, item.range().end, enter.item_end(), !enter.expanded) {
        return None;
    }
    let marker = item.children().find(|child| {
        matches!(
            child.kind(),
            SyntaxKind::ListMarker | SyntaxKind::EnumMarker | SyntaxKind::TermMarker
        )
    })?;
    let continuation = continuation_marker(&item, &marker)?;
    let explicit_ordered = marker.kind() == SyntaxKind::EnumMarker && continuation.source != "+";
    let item_line_start = source[..marker.range().start]
        .rfind('\n')
        .map_or(0, |position| position + 1);
    let indentation = &source[item_line_start..marker.range().start];
    let current_line_end = source[enter.tail_start..]
        .find('\n')
        .map_or(source.len(), |position| enter.tail_start + position);
    let current_text = &source[enter.tail_start..current_line_end];
    let current_line_has_content = current_text
        .chars()
        .any(|character| !character.is_whitespace());

    if item_is_empty(source, &item) && !current_line_has_content {
        let parent_level = parent_list_item(&item).and_then(|parent| {
            let marker = parent.children().find(|child| {
                matches!(
                    child.kind(),
                    SyntaxKind::ListMarker | SyntaxKind::EnumMarker | SyntaxKind::TermMarker
                )
            })?;
            let continuation = continuation_marker(&parent, &marker)?;
            let line_start = source[..marker.range().start]
                .rfind('\n')
                .map_or(0, |position| position + 1);
            Some((
                &source[line_start..marker.range().start],
                continuation,
                marker.kind() == SyntaxKind::EnumMarker && marker.get().leaf_text() != "+",
            ))
        });
        return exit_or_outdent_empty_item(
            source,
            &enter,
            item_line_start,
            indentation,
            parent_level,
        );
    }

    let plan = if marker.kind() == SyntaxKind::TermMarker
        && enter.expanded
        && term_label_contains_offset(&item, enter.edit.start)
    {
        split_term_label(&enter, indentation)
    } else if marker.kind() == SyntaxKind::TermMarker {
        continue_term_item(&enter, indentation, current_text, current_line_end)
    } else {
        let replacement = format!(
            "{}{}{continuation} ",
            enter.prefix(),
            indentation,
            continuation = continuation.source,
        );
        let next = enter.edit.start + replacement.len();
        single_edit_plan(enter.edit, replacement, next, next)
    };
    Some(normalize_explicit_ordered_plan(
        source,
        plan,
        explicit_ordered,
    ))
}

fn item_reaches_enter_boundary(
    source: &str,
    item_end: usize,
    enter_start: usize,
    allow_spanning_tail: bool,
) -> bool {
    if item_end > enter_start {
        return allow_spanning_tail;
    }
    source[item_end..enter_start]
        .bytes()
        .all(|byte| matches!(byte, b' ' | b'\t'))
}

struct ContinuationMarker {
    source: String,
    empty_caret: usize,
}

fn continuation_marker(
    item: &LinkedNode<'_>,
    marker: &LinkedNode<'_>,
) -> Option<ContinuationMarker> {
    let source = match marker.kind() {
        SyntaxKind::ListMarker => {
            let body = item
                .children()
                .find(|child| child.kind() == SyntaxKind::Markup)?;
            if has_task_list_marker(&body) {
                "- [ ]".into()
            } else {
                "-".into()
            }
        }
        SyntaxKind::EnumMarker => {
            let text = marker.get().leaf_text();
            if text == "+" {
                "+".into()
            } else {
                let number = text.trim_end_matches('.').parse::<u64>().ok()?;
                format!("{}.", number + 1)
            }
        }
        SyntaxKind::TermMarker => "/ :".into(),
        _ => return None,
    };
    let empty_caret = if marker.kind() == SyntaxKind::TermMarker {
        "/ ".len()
    } else {
        source.len() + 1
    };
    Some(ContinuationMarker {
        source,
        empty_caret,
    })
}

fn continue_term_item(
    enter: &EnterRange,
    indentation: &str,
    current_text: &str,
    current_line_end: usize,
) -> SourceCommandPlan {
    let replacement = format!("{}{indentation}/ {current_text}:", enter.prefix(),);
    let next = enter.edit.start + enter.prefix().len() + indentation.len() + "/ ".len();
    single_edit_plan(enter.edit.start..current_line_end, replacement, next, next)
}

fn term_label_contains_offset(item: &LinkedNode<'_>, offset: usize) -> bool {
    item.children()
        .find(|child| child.kind() == SyntaxKind::Markup)
        .is_some_and(|label| label.range().start <= offset && offset <= label.range().end)
}

fn split_term_label(enter: &EnterRange, indentation: &str) -> SourceCommandPlan {
    let replacement = format!(":{}{indentation}/ ", enter.prefix());
    let next = enter.edit.start + replacement.len();
    single_edit_plan(enter.edit.clone(), replacement, next, next)
}

fn exit_or_outdent_empty_item(
    source: &str,
    enter: &EnterRange,
    item_line_start: usize,
    base_indentation: &str,
    parent_level: Option<(&str, ContinuationMarker, bool)>,
) -> Option<SourceCommandPlan> {
    if let Some((indentation, continuation, explicit_ordered)) = parent_level {
        let suffix = if continuation.source == "/ :" {
            ""
        } else {
            " "
        };
        let replacement = format!("{indentation}{}{suffix}", continuation.source,);
        let next = item_line_start + indentation.len() + continuation.empty_caret;
        let plan = single_edit_plan(
            item_line_start..enter.command_end(),
            replacement,
            next,
            next,
        );
        return Some(normalize_explicit_ordered_plan(
            source,
            plan,
            explicit_ordered,
        ));
    }
    let replacement = format!("\n{base_indentation}");
    let next = item_line_start + replacement.len();
    Some(single_edit_plan(
        item_line_start..enter.command_end(),
        replacement,
        next,
        next,
    ))
}

fn item_is_empty(source: &str, item: &LinkedNode<'_>) -> bool {
    if item.kind() == SyntaxKind::TermItem {
        return item
            .children()
            .filter(|child| child.kind() == SyntaxKind::Markup)
            .all(|body| source[body.range()].trim().is_empty());
    }
    item.children()
        .find(|child| child.kind() == SyntaxKind::Markup)
        .is_some_and(|body| source[body.range()].trim().is_empty())
}

fn parent_list_item<'a>(item: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    let mut current = item.parent().cloned();
    while let Some(node) = current {
        if matches!(
            node.kind(),
            SyntaxKind::ListItem | SyntaxKind::EnumItem | SyntaxKind::TermItem
        ) {
            return Some(node);
        }
        current = node.parent().cloned();
    }
    None
}

fn is_inside_block_raw(leaf: &LinkedNode<'_>, enter: &EnterRange) -> bool {
    let mut current = Some(leaf.clone());
    while let Some(candidate) = current {
        if candidate.kind() == SyntaxKind::Raw
            && candidate
                .get()
                .cast::<ast::Raw>()
                .is_some_and(|raw| raw.block())
        {
            let range = candidate.range();
            return range.start < enter.edit.start && enter.edit.end < range.end;
        }
        current = candidate.parent().cloned();
    }
    false
}

fn continue_plain_indentation(
    source: &str,
    enter: EnterRange,
    normalize_paragraph_break: bool,
) -> Option<SourceCommandPlan> {
    let inserted_break = enter
        .expanded
        .then(|| source.get(enter.edit.clone()))
        .flatten();
    if enter.expanded
        && inserted_break != Some("\n")
        && !(normalize_paragraph_break && inserted_break == Some("\n\n"))
    {
        return None;
    }
    let previous_line_end = if enter.expanded {
        enter.edit.start
    } else {
        enter.edit.start.saturating_sub(1)
    };
    let previous_line_start = source[..previous_line_end]
        .rfind('\n')
        .map_or(0, |position| position + 1);
    let indentation_len = source[previous_line_start..previous_line_end]
        .bytes()
        .take_while(|byte| matches!(byte, b' ' | b'\t'))
        .count();
    let indentation = &source[previous_line_start..previous_line_start + indentation_len];
    let current_indentation = if enter.expanded {
        ""
    } else {
        &source[enter.edit.clone()]
    };
    if indentation == current_indentation && inserted_break != Some("\n\n") {
        return None;
    }
    let replacement = format!("{}{indentation}", enter.prefix());
    let next = enter.edit.start + replacement.len();
    Some(single_edit_plan(enter.edit, replacement, next, next))
}

fn has_task_list_marker(body: &LinkedNode<'_>) -> bool {
    let children = body.children().take(4).collect::<Vec<_>>();
    if children.len() < 3
        || children[0].kind() != SyntaxKind::Text
        || children[0].get().leaf_text() != "["
        || children[2].kind() != SyntaxKind::Text
        || children[2].get().leaf_text() != "]"
    {
        return false;
    }
    let state = &children[1];
    let is_task_state = (state.kind() == SyntaxKind::Space && state.get().leaf_text() == " ")
        || (state.kind() == SyntaxKind::Text && state.get().leaf_text() == "x");
    let marker_is_delimited = children
        .get(3)
        .is_none_or(|next| next.kind() == SyntaxKind::Space);
    is_task_state && marker_is_delimited
}

pub(super) fn list_item_at_enter_boundary<'a>(leaf: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    if let Some(item) = ancestor_of_any_kind(
        leaf,
        &[
            SyntaxKind::ListItem,
            SyntaxKind::EnumItem,
            SyntaxKind::TermItem,
        ],
    ) {
        return Some(item);
    }
    let mut current = Some(leaf.clone());
    while let Some(node) = current {
        if matches!(node.kind(), SyntaxKind::Space | SyntaxKind::Parbreak)
            && let Some(previous) = node.prev_sibling()
            && let Some(item) = deepest_trailing_list_item(&previous, previous.range().end)
        {
            return Some(item);
        }
        current = node.parent().cloned();
    }
    None
}

fn deepest_trailing_list_item<'a>(
    node: &LinkedNode<'a>,
    boundary: usize,
) -> Option<LinkedNode<'a>> {
    for child in node.children().collect::<Vec<_>>().into_iter().rev() {
        if child.range().end == boundary
            && let Some(item) = deepest_trailing_list_item(&child, boundary)
        {
            return Some(item);
        }
    }
    matches!(
        node.kind(),
        SyntaxKind::ListItem | SyntaxKind::EnumItem | SyntaxKind::TermItem
    )
    .then(|| node.clone())
}
