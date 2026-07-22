use std::ops::Range;

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind};

use crate::{SourceCommandEdit, SourceCommandKind, SourceCommandPlan, SourceMappingError};

use self::paired_style::{PairedStyle, toggle_paired_style};

mod paired_style;
mod text_color;

pub fn prepare_source_command(
    source: &str,
    start_offset: usize,
    end_offset: usize,
    command: SourceCommandKind,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    prepare_source_command_with_value(source, start_offset, end_offset, command, None)
}

pub fn prepare_source_command_with_value(
    source: &str,
    start_offset: usize,
    end_offset: usize,
    command: SourceCommandKind,
    value: Option<&str>,
) -> Result<Option<SourceCommandPlan>, SourceMappingError> {
    validate_range(source, start_offset, end_offset)?;
    let selection = start_offset..end_offset;
    let plan = match command {
        SourceCommandKind::ToggleStrong => toggle_paired_style(
            source,
            selection,
            PairedStyle::Syntax {
                kind: SyntaxKind::Strong,
                open: "*",
                close: "*",
                fallback_function: "strong",
            },
        ),
        SourceCommandKind::ToggleEmphasis => toggle_paired_style(
            source,
            selection,
            PairedStyle::Syntax {
                kind: SyntaxKind::Emph,
                open: "_",
                close: "_",
                fallback_function: "emph",
            },
        ),
        SourceCommandKind::ToggleRaw => toggle_paired_style(source, selection, PairedStyle::Raw),
        SourceCommandKind::ToggleUnderline => {
            toggle_paired_style(source, selection, PairedStyle::Function("underline"))
        }
        SourceCommandKind::ToggleHighlight => {
            toggle_paired_style(source, selection, PairedStyle::Function("highlight"))
        }
        SourceCommandKind::ToggleStrikethrough => {
            toggle_paired_style(source, selection, PairedStyle::Function("strike"))
        }
        SourceCommandKind::ToggleSuperscript => {
            toggle_paired_style(source, selection, PairedStyle::Function("super"))
        }
        SourceCommandKind::ToggleSubscript => {
            toggle_paired_style(source, selection, PairedStyle::Function("sub"))
        }
        SourceCommandKind::SetTextColor => text_color::set_text_color(
            source,
            selection,
            value.ok_or_else(|| SourceMappingError::new("setTextColor requires a color value"))?,
        )?,
        SourceCommandKind::IncreaseHeading => change_heading(source, selection, true),
        SourceCommandKind::DecreaseHeading => change_heading(source, selection, false),
        SourceCommandKind::SetParagraph => set_block_kind(source, selection, BlockKind::Paragraph),
        SourceCommandKind::SetHeading1 => set_block_kind(source, selection, BlockKind::Heading(1)),
        SourceCommandKind::SetHeading2 => set_block_kind(source, selection, BlockKind::Heading(2)),
        SourceCommandKind::SetHeading3 => set_block_kind(source, selection, BlockKind::Heading(3)),
        SourceCommandKind::SetHeading4 => set_block_kind(source, selection, BlockKind::Heading(4)),
        SourceCommandKind::SetHeading5 => set_block_kind(source, selection, BlockKind::Heading(5)),
        SourceCommandKind::SetHeading6 => set_block_kind(source, selection, BlockKind::Heading(6)),
        SourceCommandKind::SetBulletList => {
            set_block_kind(source, selection, BlockKind::BulletList)
        }
        SourceCommandKind::SetNumberedList => {
            set_block_kind(source, selection, BlockKind::NumberedList)
        }
        SourceCommandKind::SetTermList => set_block_kind(source, selection, BlockKind::TermList),
        SourceCommandKind::DeleteBlock => delete_block(source, selection),
        SourceCommandKind::InsertParagraphBelow => insert_paragraph_below(source, selection),
        SourceCommandKind::ContinueList => continue_list(source, selection.end),
        SourceCommandKind::IndentList => change_list_indent(source, selection, true),
        SourceCommandKind::OutdentList => change_list_indent(source, selection, false),
        SourceCommandKind::IndentLines => change_line_indent(source, selection, true),
        SourceCommandKind::OutdentLines => change_line_indent(source, selection, false),
        SourceCommandKind::InsertPageBreak => insert_page_break(source, selection.end),
        SourceCommandKind::NormalizeOrderedLists => normalize_ordered_lists(source, selection),
    };
    Ok(plan)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum BlockKind {
    Paragraph,
    Heading(usize),
    BulletList,
    NumberedList,
    TermList,
}

fn set_block_kind(
    source: &str,
    selection: Range<usize>,
    target: BlockKind,
) -> Option<SourceCommandPlan> {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let leaf = root
        .leaf_at(selection.start, Side::After)
        .or_else(|| root.leaf_at(selection.start, Side::Before))?;
    if is_inside_non_markup(&leaf) {
        return None;
    }
    let block = ancestor_of_any_kind(
        &leaf,
        &[
            SyntaxKind::Heading,
            SyntaxKind::ListItem,
            SyntaxKind::EnumItem,
            SyntaxKind::TermItem,
        ],
    );
    let current = block.as_ref().and_then(block_kind_for_node);
    if current == Some(target) {
        return None;
    }
    let marker = block.as_ref().and_then(block_marker);
    let mut edits = vec![];
    if target == BlockKind::Paragraph {
        let block = block.as_ref()?;
        let marker = marker?;
        let mut end = marker.range().end;
        if let Some(space) = block
            .children()
            .find(|child| child.kind() == SyntaxKind::Space && child.range().start == end)
        {
            end = space.range().end;
        }
        edits.push(SourceCommandEdit {
            start_offset: marker.range().start,
            end_offset: end,
            replacement: String::new(),
        });
    } else {
        let replacement = block_marker_text(target)?;
        if let Some(marker) = marker {
            edits.push(SourceCommandEdit {
                start_offset: marker.range().start,
                end_offset: marker.range().end,
                replacement: replacement.into(),
            });
        } else {
            let line_start = source[..selection.start]
                .rfind('\n')
                .map_or(0, |offset| offset + 1);
            edits.push(SourceCommandEdit {
                start_offset: line_start,
                end_offset: line_start,
                replacement: format!("{replacement} "),
            });
        }
        if target == BlockKind::TermList {
            let content_end = block
                .as_ref()
                .map(|node| node.range().end)
                .or_else(|| (!selection.is_empty()).then_some(selection.end))
                .unwrap_or_else(|| {
                    source[selection.start..]
                        .find('\n')
                        .map_or(source.len(), |offset| selection.start + offset)
                });
            edits.push(SourceCommandEdit {
                start_offset: content_end,
                end_offset: content_end,
                replacement: ": ".into(),
            });
        }
    }
    let (start, end) = transform_selection_for_edits(selection, &edits);
    Some(SourceCommandPlan {
        edits,
        selection_start_offset: start,
        selection_end_offset: end,
    })
}

fn block_kind_for_node(node: &LinkedNode) -> Option<BlockKind> {
    match node.kind() {
        SyntaxKind::Heading => {
            let level = node
                .children()
                .find(|child| child.kind() == SyntaxKind::HeadingMarker)?
                .len();
            Some(BlockKind::Heading(level))
        }
        SyntaxKind::ListItem => Some(BlockKind::BulletList),
        SyntaxKind::EnumItem => Some(BlockKind::NumberedList),
        SyntaxKind::TermItem => Some(BlockKind::TermList),
        _ => None,
    }
}

fn block_marker<'a>(node: &'a LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    node.children().find(|child| {
        matches!(
            child.kind(),
            SyntaxKind::HeadingMarker
                | SyntaxKind::ListMarker
                | SyntaxKind::EnumMarker
                | SyntaxKind::TermMarker
        )
    })
}

fn block_marker_text(kind: BlockKind) -> Option<String> {
    match kind {
        BlockKind::Paragraph => None,
        BlockKind::Heading(level) => Some("=".repeat(level)),
        BlockKind::BulletList => Some("-".into()),
        BlockKind::NumberedList => Some("+".into()),
        BlockKind::TermList => Some("/".into()),
    }
}

fn insert_paragraph_below(source: &str, selection: Range<usize>) -> Option<SourceCommandPlan> {
    if selection.start == selection.end || selection.end > source.len() {
        return None;
    }

    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let following_parbreak = root
        .leaf_at(selection.end, Side::After)
        .filter(|node| node.kind() == SyntaxKind::Parbreak && node.range().start == selection.end);

    let (insertion_offset, replacement, caret) = if let Some(parbreak) = following_parbreak {
        // Preserve the existing paragraph break before the new slot, then add a
        // second break after the caret so typed content becomes its own paragraph.
        let insertion_offset = parbreak.range().end;
        (insertion_offset, "\n\n", insertion_offset)
    } else if selection.end == source.len() {
        // At EOF, the caret belongs after the paragraph break. Typing there starts
        // a new paragraph without requiring a preview-only source placeholder.
        (selection.end, "\n\n", selection.end + 2)
    } else {
        // There is no parser-confirmed paragraph break at the boundary. Create
        // one on each side of the caret and leave all following source untouched.
        (selection.end, "\n\n\n\n", selection.end + 2)
    };
    Some(single_edit_plan(
        insertion_offset..insertion_offset,
        replacement.into(),
        caret,
        caret,
    ))
}

fn delete_block(source: &str, selection: Range<usize>) -> Option<SourceCommandPlan> {
    if selection.is_empty() || selection.end > source.len() {
        return None;
    }
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let mut deletion = selection.clone();
    if let Some(following) = root.leaf_at(selection.end, Side::After)
        && following.kind() == SyntaxKind::Parbreak
        && following.range().start == selection.end
    {
        deletion.end = following.range().end;
    } else if let Some(preceding) = root.leaf_at(selection.start, Side::Before)
        && preceding.kind() == SyntaxKind::Parbreak
        && preceding.range().end == selection.start
    {
        deletion.start = preceding.range().start;
    }
    let caret = deletion.start;
    Some(single_edit_plan(deletion, String::new(), caret, caret))
}

fn change_heading(
    source: &str,
    selection: Range<usize>,
    increase: bool,
) -> Option<SourceCommandPlan> {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let leaf = root
        .leaf_at(selection.start, Side::After)
        .or_else(|| root.leaf_at(selection.start, Side::Before))?;
    let heading = ancestor_of_kind(&leaf, SyntaxKind::Heading);

    if let Some(heading) = heading {
        let marker = heading
            .children()
            .find(|child| child.kind() == SyntaxKind::HeadingMarker)?;
        let depth = marker.len();
        if increase {
            if depth >= 6 {
                return None;
            }
            let edit = marker.range();
            let replacement = "=".repeat(depth + 1);
            let (start, end) = transform_selection(&selection, &edit, replacement.len());
            return Some(single_edit_plan(edit, replacement, start, end));
        }

        let mut edit = marker.range();
        let replacement = if depth > 1 {
            "=".repeat(depth - 1)
        } else {
            if let Some(space) = heading
                .children()
                .find(|child| child.kind() == SyntaxKind::Space && child.range().start == edit.end)
            {
                edit.end = space.range().end;
            }
            String::new()
        };
        let (start, end) = transform_selection(&selection, &edit, replacement.len());
        return Some(single_edit_plan(edit, replacement, start, end));
    }

    if !increase || is_inside_non_markup(&leaf) {
        return None;
    }
    let line_start = source[..selection.start]
        .rfind('\n')
        .map_or(0, |offset| offset + 1);
    let edit = line_start..line_start;
    let (start, end) = transform_selection(&selection, &edit, 2);
    Some(single_edit_plan(edit, "= ".into(), start, end))
}

fn continue_list(source: &str, offset: usize) -> Option<SourceCommandPlan> {
    if offset == 0 {
        return None;
    }
    let line_start = source[..offset]
        .rfind('\n')
        .map_or(0, |position| position + 1);
    if !source[line_start..offset]
        .bytes()
        .all(|byte| matches!(byte, b' ' | b'\t'))
    {
        return None;
    }
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let leaf = root.leaf_at(line_start.saturating_sub(1), Side::Before)?;
    if let Some(item) = list_item_at_enter_boundary(&leaf) {
        let marker = item.children().find(|child| {
            matches!(
                child.kind(),
                SyntaxKind::ListMarker | SyntaxKind::EnumMarker
            )
        })?;
        let body = item
            .children()
            .find(|child| child.kind() == SyntaxKind::Markup)?;
        let marker_text = match marker.kind() {
            SyntaxKind::ListMarker if has_task_list_marker(&body) => "- [ ]".into(),
            SyntaxKind::ListMarker => "-".into(),
            SyntaxKind::EnumMarker => {
                let text = marker.get().leaf_text();
                if text == "+" {
                    "+".into()
                } else {
                    let number = text.trim_end_matches('.').parse::<u64>().ok()?;
                    format!("{}.", number + 1)
                }
            }
            _ => return None,
        };
        let explicit_ordered = marker.kind() == SyntaxKind::EnumMarker && marker_text != "+";
        let item_line_start = source[..marker.range().start]
            .rfind('\n')
            .map_or(0, |position| position + 1);
        let indentation = &source[item_line_start..marker.range().start];
        let current_line_end = source[offset..]
            .find('\n')
            .map_or(source.len(), |position| offset + position);
        let current_line_has_content = source[offset..current_line_end]
            .chars()
            .any(|character| !character.is_whitespace());
        if source[body.range()].trim().is_empty() && !current_line_has_content {
            if !indentation.is_empty() {
                let remove = indentation.len().min(2);
                let replacement = format!(
                    "{}{marker_text} ",
                    &indentation[..indentation.len() - remove]
                );
                let next = item_line_start + replacement.len();
                let plan = single_edit_plan(item_line_start..offset, replacement, next, next);
                return Some(normalize_explicit_ordered_plan(
                    source,
                    plan,
                    explicit_ordered,
                ));
            }
            let next = item_line_start + 1;
            return Some(single_edit_plan(
                item_line_start..offset,
                "\n".into(),
                next,
                next,
            ));
        }

        let replacement = format!("{}{marker_text} ", indentation);
        let next = line_start + replacement.len();
        let plan = single_edit_plan(line_start..offset, replacement, next, next);
        return Some(normalize_explicit_ordered_plan(
            source,
            plan,
            explicit_ordered,
        ));
    }

    let previous_line_start = source[..line_start.saturating_sub(1)]
        .rfind('\n')
        .map_or(0, |position| position + 1);
    let indentation_len = source[previous_line_start..line_start.saturating_sub(1)]
        .bytes()
        .take_while(|byte| matches!(byte, b' ' | b'\t'))
        .count();
    let indentation = &source[previous_line_start..previous_line_start + indentation_len];
    if indentation == &source[line_start..offset] {
        return None;
    }
    let next = line_start + indentation.len();
    Some(single_edit_plan(
        line_start..offset,
        indentation.into(),
        next,
        next,
    ))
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

fn list_item_at_enter_boundary<'a>(leaf: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    if let Some(item) = ancestor_of_any_kind(leaf, &[SyntaxKind::ListItem, SyntaxKind::EnumItem]) {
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
    matches!(node.kind(), SyntaxKind::ListItem | SyntaxKind::EnumItem).then(|| node.clone())
}

fn change_list_indent(
    source: &str,
    selection: Range<usize>,
    indent: bool,
) -> Option<SourceCommandPlan> {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let probe = selection.start.min(source.len().saturating_sub(1));
    let leaf = root
        .leaf_at(probe, Side::After)
        .or_else(|| root.leaf_at(probe, Side::Before))?;
    list_item_at_enter_boundary(&leaf)?;

    change_line_indent(source, selection, indent)
}

fn change_line_indent(
    source: &str,
    selection: Range<usize>,
    indent: bool,
) -> Option<SourceCommandPlan> {
    let first_line_start = source[..selection.start]
        .rfind('\n')
        .map_or(0, |position| position + 1);
    let effective_end = if selection.end > selection.start
        && source.as_bytes().get(selection.end - 1) == Some(&b'\n')
    {
        selection.end - 1
    } else {
        selection.end
    };
    let last_line_start = source[..effective_end]
        .rfind('\n')
        .map_or(0, |position| position + 1);
    let mut line_start = first_line_start;
    let mut edits = vec![];
    loop {
        if indent {
            edits.push(SourceCommandEdit {
                start_offset: line_start,
                end_offset: line_start,
                replacement: "  ".into(),
            });
        } else {
            let line = &source[line_start..];
            let whitespace_len = if line.starts_with('\t') {
                1
            } else {
                line.bytes()
                    .take_while(|byte| *byte == b' ')
                    .take(2)
                    .count()
            };
            if whitespace_len > 0 {
                edits.push(SourceCommandEdit {
                    start_offset: line_start,
                    end_offset: line_start + whitespace_len,
                    replacement: String::new(),
                });
            }
        }
        if line_start == last_line_start {
            break;
        }
        line_start = next_line_start(source, line_start)?;
    }
    if edits.is_empty() {
        return None;
    }
    let (start, end) = if selection.is_empty() {
        let offset = transform_offset_for_edits_with_affinity(selection.start, &edits, true);
        (offset, offset)
    } else {
        transform_selection_for_edits(selection, &edits)
    };
    let indentation_plan = SourceCommandPlan {
        edits,
        selection_start_offset: start,
        selection_end_offset: end,
    };
    let last_line_end = source[last_line_start..]
        .find('\n')
        .map_or(source.len(), |position| last_line_start + position);
    let affected_range = transform_offset_for_edits(first_line_start, &indentation_plan.edits)
        ..transform_offset_for_edits_with_affinity(last_line_end, &indentation_plan.edits, true);
    let indented_source = apply_command_edits(source, &indentation_plan.edits);
    let mut normalized_source = indented_source;
    let mut normalized_selection = start..end;
    let mut semantic_selection =
        first_enum_item_range_overlapping(&normalized_source, affected_range)
            .map(|range| range.start..range.start)
            .unwrap_or_else(|| normalized_selection.clone());
    let mut changed_numbering = false;
    if indent
        && let Some(reset) =
            normalize_selected_new_ordered_run(&normalized_source, semantic_selection.clone())
    {
        normalized_source = apply_command_edits(&normalized_source, &reset.edits);
        let (selection_start, selection_end) =
            transform_selection_for_edits(normalized_selection, &reset.edits);
        normalized_selection = selection_start..selection_end;
        semantic_selection = reset.selection_start_offset..reset.selection_end_offset;
        changed_numbering = true;
    }
    if let Some(normalized) = normalize_ordered_lists(&normalized_source, semantic_selection) {
        normalized_source = apply_command_edits(&normalized_source, &normalized.edits);
        let (selection_start, selection_end) =
            transform_selection_for_edits(normalized_selection, &normalized.edits);
        normalized_selection = selection_start..selection_end;
        changed_numbering = true;
    }
    if !changed_numbering {
        return Some(indentation_plan);
    }
    Some(minimal_replacement_plan(
        source,
        &normalized_source,
        normalized_selection.start,
        normalized_selection.end,
    ))
}

fn first_enum_item_range_overlapping(source: &str, range: Range<usize>) -> Option<Range<usize>> {
    let parsed = Source::detached(source);
    find_first_enum_item_overlapping(&LinkedNode::new(parsed.root()), &range)
        .map(|item| item.range())
}

fn find_first_enum_item_overlapping<'a>(
    node: &LinkedNode<'a>,
    range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    let node_range = node.range();
    if node_range.end <= range.start || node_range.start >= range.end {
        return None;
    }
    node.children()
        .find_map(|child| find_first_enum_item_overlapping(&child, range))
        .or_else(|| (node.kind() == SyntaxKind::EnumItem).then(|| node.clone()))
}

fn next_line_start(source: &str, line_start: usize) -> Option<usize> {
    source[line_start..]
        .find('\n')
        .map(|offset| line_start + offset + 1)
}

fn insert_page_break(source: &str, offset: usize) -> Option<SourceCommandPlan> {
    let line_end = source[offset..]
        .find('\n')
        .map_or(source.len(), |position| offset + position);
    let replacement = "#pagebreak()\n".to_owned();
    let caret = line_end + replacement.len();
    Some(single_edit_plan(
        line_end..line_end,
        replacement,
        caret,
        caret,
    ))
}

fn normalize_ordered_lists(source: &str, selection: Range<usize>) -> Option<SourceCommandPlan> {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let probe = selection.start.min(source.len().saturating_sub(1));
    let leaf = root
        .leaf_at(probe, Side::After)
        .or_else(|| root.leaf_at(probe, Side::Before))?;
    let selected_item = ancestor_of_kind(&leaf, SyntaxKind::EnumItem).or_else(|| {
        list_item_at_enter_boundary(&leaf).filter(|item| item.kind() == SyntaxKind::EnumItem)
    })?;
    let mut current = Some(selected_item);
    let mut topmost_item = None;
    while let Some(node) = current {
        if node.kind() == SyntaxKind::EnumItem {
            topmost_item = Some(node.clone());
        }
        current = node.parent().cloned();
    }
    let topmost_item = topmost_item?;
    let parent = topmost_item.parent()?.clone();
    let children: Vec<_> = parent.children().collect();
    let selected_index = children.iter().position(|child| {
        child.kind() == SyntaxKind::EnumItem && child.range() == topmost_item.range()
    })?;
    let (run_start, run_end) = ordered_run_bounds(&children, selected_index);
    let mut edits = vec![];
    normalize_direct_ordered_run(&children[run_start..run_end], &mut edits, None);
    for item in &children[run_start..run_end] {
        if item.kind() == SyntaxKind::EnumItem {
            collect_nested_ordered_run_edits(item, &mut edits);
        }
    }
    if edits.is_empty() {
        return None;
    }
    let (start, end) = transform_selection_for_edits(selection, &edits);
    Some(SourceCommandPlan {
        edits,
        selection_start_offset: start,
        selection_end_offset: end,
    })
}

fn normalize_explicit_ordered_plan(
    source: &str,
    plan: SourceCommandPlan,
    explicit_ordered: bool,
) -> SourceCommandPlan {
    if !explicit_ordered {
        return plan;
    }
    let edited_source = apply_command_edits(source, &plan.edits);
    let Some(normalized) = normalize_ordered_lists(
        &edited_source,
        plan.selection_start_offset..plan.selection_end_offset,
    ) else {
        return plan;
    };
    let normalized_source = apply_command_edits(&edited_source, &normalized.edits);
    minimal_replacement_plan(
        source,
        &normalized_source,
        normalized.selection_start_offset,
        normalized.selection_end_offset,
    )
}

fn normalize_selected_new_ordered_run(
    source: &str,
    selection: Range<usize>,
) -> Option<SourceCommandPlan> {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    let probe = selection.start.min(source.len().saturating_sub(1));
    let leaf = root
        .leaf_at(probe, Side::After)
        .or_else(|| root.leaf_at(probe, Side::Before))?;
    let selected_item = ancestor_of_kind(&leaf, SyntaxKind::EnumItem).or_else(|| {
        list_item_at_enter_boundary(&leaf).filter(|item| item.kind() == SyntaxKind::EnumItem)
    })?;
    let parent = selected_item.parent()?.clone();
    let children: Vec<_> = parent.children().collect();
    let selected_index = children.iter().position(|child| {
        child.kind() == SyntaxKind::EnumItem && child.range() == selected_item.range()
    })?;
    let (run_start, run_end) = ordered_run_bounds(&children, selected_index);
    let first_item = children[run_start..run_end]
        .iter()
        .find(|child| child.kind() == SyntaxKind::EnumItem)?;
    if first_item.range() != selected_item.range() {
        return None;
    }
    let mut edits = vec![];
    normalize_direct_ordered_run(&children[run_start..run_end], &mut edits, Some(1));
    if edits.is_empty() {
        return None;
    }
    let (start, end) = transform_selection_for_edits(selection, &edits);
    Some(SourceCommandPlan {
        edits,
        selection_start_offset: start,
        selection_end_offset: end,
    })
}

fn ordered_run_bounds(children: &[LinkedNode], selected_index: usize) -> (usize, usize) {
    let mut start = selected_index;
    while start > 0 && is_ordered_run_member_or_separator(&children[start - 1]) {
        start -= 1;
    }
    let mut end = selected_index + 1;
    while end < children.len() && is_ordered_run_member_or_separator(&children[end]) {
        end += 1;
    }
    (start, end)
}

fn is_ordered_run_member_or_separator(node: &LinkedNode) -> bool {
    node.kind() == SyntaxKind::EnumItem
        || (node.kind().is_trivia() && node.kind() != SyntaxKind::Parbreak)
}

fn normalize_direct_ordered_run(
    nodes: &[LinkedNode],
    edits: &mut Vec<SourceCommandEdit>,
    mut expected: Option<u64>,
) {
    for node in nodes {
        if node.kind() != SyntaxKind::EnumItem {
            continue;
        }
        let Some(marker) = node
            .children()
            .find(|candidate| candidate.kind() == SyntaxKind::EnumMarker)
        else {
            continue;
        };
        let marker_text = marker.get().leaf_text();
        if marker_text == "+" {
            expected = None;
            continue;
        }
        let current = marker_text.trim_end_matches('.').parse::<u64>().ok();
        let next = expected.unwrap_or(current.unwrap_or(1));
        if current != Some(next) {
            edits.push(SourceCommandEdit {
                start_offset: marker.range().start,
                end_offset: marker.range().end,
                replacement: format!("{next}."),
            });
        }
        expected = Some(next + 1);
    }
}

fn collect_nested_ordered_run_edits(node: &LinkedNode, edits: &mut Vec<SourceCommandEdit>) {
    let children: Vec<_> = node.children().collect();
    let mut index = 0;
    while index < children.len() {
        if children[index].kind() != SyntaxKind::EnumItem {
            collect_nested_ordered_run_edits(&children[index], edits);
            index += 1;
            continue;
        }
        let (start, end) = ordered_run_bounds(&children, index);
        normalize_direct_ordered_run(&children[start..end], edits, None);
        for item in &children[start..end] {
            if item.kind() == SyntaxKind::EnumItem {
                collect_nested_ordered_run_edits(item, edits);
            }
        }
        index = end;
    }
}

fn apply_command_edits(source: &str, edits: &[SourceCommandEdit]) -> String {
    let mut output = source.to_owned();
    let mut sorted = edits.to_vec();
    sorted.sort_by_key(|edit| std::cmp::Reverse(edit.start_offset));
    for edit in sorted {
        output.replace_range(edit.start_offset..edit.end_offset, &edit.replacement);
    }
    output
}

fn minimal_replacement_plan(
    source: &str,
    replacement_source: &str,
    selection_start_offset: usize,
    selection_end_offset: usize,
) -> SourceCommandPlan {
    let common_len = source.len().min(replacement_source.len());
    let mut prefix = 0;
    while prefix < common_len && source.as_bytes()[prefix] == replacement_source.as_bytes()[prefix]
    {
        prefix += 1;
    }
    while !source.is_char_boundary(prefix) || !replacement_source.is_char_boundary(prefix) {
        prefix -= 1;
    }

    let mut suffix = 0;
    while suffix < source.len() - prefix
        && suffix < replacement_source.len() - prefix
        && source.as_bytes()[source.len() - suffix - 1]
            == replacement_source.as_bytes()[replacement_source.len() - suffix - 1]
    {
        suffix += 1;
    }
    while !source.is_char_boundary(source.len() - suffix)
        || !replacement_source.is_char_boundary(replacement_source.len() - suffix)
    {
        suffix -= 1;
    }

    single_edit_plan(
        prefix..source.len() - suffix,
        replacement_source[prefix..replacement_source.len() - suffix].into(),
        selection_start_offset,
        selection_end_offset,
    )
}

fn ancestor_of_kind<'a>(node: &LinkedNode<'a>, kind: SyntaxKind) -> Option<LinkedNode<'a>> {
    ancestor_of_any_kind(node, &[kind])
}

fn ancestor_of_any_kind<'a>(node: &LinkedNode<'a>, kinds: &[SyntaxKind]) -> Option<LinkedNode<'a>> {
    let mut current = Some(node.clone());
    while let Some(candidate) = current {
        if kinds.contains(&candidate.kind()) {
            return Some(candidate);
        }
        current = candidate.parent().cloned();
    }
    None
}

fn is_inside_non_markup(node: &LinkedNode) -> bool {
    let mut current = Some(node.clone());
    while let Some(candidate) = current {
        if matches!(
            candidate.kind(),
            SyntaxKind::Raw | SyntaxKind::LineComment | SyntaxKind::BlockComment | SyntaxKind::Code
        ) {
            return true;
        }
        current = candidate.parent().cloned();
    }
    false
}

fn single_edit_plan(
    range: Range<usize>,
    replacement: String,
    selection_start_offset: usize,
    selection_end_offset: usize,
) -> SourceCommandPlan {
    SourceCommandPlan {
        edits: vec![SourceCommandEdit {
            start_offset: range.start,
            end_offset: range.end,
            replacement,
        }],
        selection_start_offset,
        selection_end_offset,
    }
}

fn transform_selection(
    selection: &Range<usize>,
    edit: &Range<usize>,
    replacement_len: usize,
) -> (usize, usize) {
    (
        transform_offset(selection.start, edit, replacement_len),
        transform_offset(selection.end, edit, replacement_len),
    )
}

fn transform_selection_for_edits(
    selection: Range<usize>,
    edits: &[SourceCommandEdit],
) -> (usize, usize) {
    (
        transform_offset_for_edits(selection.start, edits),
        transform_offset_for_edits(selection.end, edits),
    )
}

fn transform_offset_for_edits(offset: usize, edits: &[SourceCommandEdit]) -> usize {
    transform_offset_for_edits_with_affinity(offset, edits, false)
}

fn transform_offset_for_edits_with_affinity(
    offset: usize,
    edits: &[SourceCommandEdit],
    move_after_insert_at_offset: bool,
) -> usize {
    let mut sorted = edits.to_vec();
    sorted.sort_by_key(|edit| edit.start_offset);
    let mut delta: isize = 0;
    for edit in sorted {
        if offset < edit.start_offset {
            break;
        }
        if offset == edit.start_offset {
            if move_after_insert_at_offset && edit.start_offset == edit.end_offset {
                delta += edit.replacement.len() as isize;
                continue;
            }
            break;
        }
        if offset < edit.end_offset {
            return ((edit.start_offset as isize + delta)
                + (offset - edit.start_offset).min(edit.replacement.len()) as isize)
                as usize;
        }
        delta += edit.replacement.len() as isize - (edit.end_offset - edit.start_offset) as isize;
    }
    (offset as isize + delta) as usize
}

fn transform_offset(offset: usize, edit: &Range<usize>, replacement_len: usize) -> usize {
    if offset <= edit.start {
        offset
    } else if offset >= edit.end {
        offset - edit.len() + replacement_len
    } else {
        edit.start + (offset - edit.start).min(replacement_len)
    }
}

fn validate_range(
    source: &str,
    start_offset: usize,
    end_offset: usize,
) -> Result<(), SourceMappingError> {
    if start_offset > end_offset
        || end_offset > source.len()
        || !source.is_char_boundary(start_offset)
        || !source.is_char_boundary(end_offset)
    {
        return Err(SourceMappingError::new(
            "source command range is not a valid UTF-8 range",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests;
