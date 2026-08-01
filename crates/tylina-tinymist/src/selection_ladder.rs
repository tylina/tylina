use std::{ops::Range, path::Path};

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, ast};

use crate::{
    CompiledMappingSnapshot, DocumentSelectAllScope, DocumentSelectionLadderRange,
    SourceMappingError,
    document::{
        attached_label_source_owner_node, document_paragraph_range_for_node,
        document_target_semantic_node_for_node, document_target_source_range,
        is_document_content_markup,
    },
    source::{
        normalize_source_range, position_for_offset, range_contains_range, selection_probe_offset,
    },
};

#[derive(Debug, Clone, PartialEq, Eq)]
struct SourceSelectionLadderRange {
    range: Range<usize>,
    select_all_scope: Option<DocumentSelectAllScope>,
    clipboard_text: Option<String>,
}

fn selection_ladder_ranges_for_source_range(
    source: &Source,
    start_offset: usize,
    end_offset: usize,
) -> Vec<SourceSelectionLadderRange> {
    let source_len = source.text().len();
    let selection = normalize_source_range(start_offset, end_offset, source_len);
    let root = LinkedNode::new(source.root());
    let probe_offset = selection_probe_offset(source.text(), &selection);
    let Some(node) = selection_ladder_leaf_at(&root, probe_offset, selection.is_empty()) else {
        return Vec::new();
    };

    let raw_block = block_raw_ancestor(&node);
    let attached_label_owner = attached_label_source_owner_node(&node);
    let mut ranges = Vec::new();
    if let Some(raw_node) = raw_block.as_ref()
        && let Some(content) = raw_block_content_selection(raw_node)
        && should_include_selection_ladder_range(&content.range, &selection)
    {
        ranges.push(content);
    }
    if raw_block.is_none()
        && let Some(range) =
            document_paragraph_range_for_node(attached_label_owner.as_ref().unwrap_or(&node))
        && should_include_selection_ladder_range(&range, &selection)
    {
        ranges.push(SourceSelectionLadderRange {
            range,
            select_all_scope: Some(DocumentSelectAllScope::Content),
            clipboard_text: None,
        });
    }

    if let Some(owner) = attached_label_owner.as_ref() {
        push_attached_label_owner_range(&mut ranges, owner, &selection);
    }
    if let Some(owner) = document_target_semantic_node_for_node(&node) {
        push_semantic_node_range(&mut ranges, &owner, &selection);
    }

    let mut current = raw_block.or(attached_label_owner).or(Some(node));
    while let Some(current_node) = current {
        push_semantic_node_range(&mut ranges, &current_node, &selection);
        current = current_node.parent().cloned();
    }

    ranges.sort_by(|left, right| {
        left.range
            .len()
            .cmp(&right.range.len())
            .then_with(|| left.range.start.cmp(&right.range.start))
            .then_with(|| left.range.end.cmp(&right.range.end))
            .then_with(|| {
                right
                    .select_all_scope
                    .is_some()
                    .cmp(&left.select_all_scope.is_some())
            })
    });
    ranges.dedup_by(|left, right| {
        left.range.start == right.range.start && left.range.end == right.range.end
    });
    ranges
}

fn push_attached_label_owner_range(
    ranges: &mut Vec<SourceSelectionLadderRange>,
    owner: &LinkedNode<'_>,
    selection: &Range<usize>,
) {
    let range = document_target_source_range(owner);
    if should_include_selection_ladder_range(&range, selection) {
        ranges.push(SourceSelectionLadderRange {
            range,
            select_all_scope: None,
            clipboard_text: None,
        });
    }
}

fn push_semantic_node_range(
    ranges: &mut Vec<SourceSelectionLadderRange>,
    node: &LinkedNode<'_>,
    selection: &Range<usize>,
) {
    if !is_semantic_selection_ladder_node(node) {
        return;
    }
    let range = document_target_source_range(node);
    if !should_include_selection_ladder_range(&range, selection) {
        return;
    }

    ranges.push(SourceSelectionLadderRange {
        range,
        select_all_scope: if is_block_raw_node(node) {
            Some(DocumentSelectAllScope::Structure)
        } else if is_select_all_content_node(node) {
            Some(DocumentSelectAllScope::Content)
        } else {
            None
        },
        clipboard_text: None,
    });
}

fn is_select_all_content_node(node: &LinkedNode<'_>) -> bool {
    (node.kind() == SyntaxKind::Markup && node.parent().is_some())
        || matches!(
            node.kind(),
            SyntaxKind::Heading
                | SyntaxKind::ListItem
                | SyntaxKind::EnumItem
                | SyntaxKind::TermItem
                | SyntaxKind::Equation
        )
}

fn is_semantic_selection_ladder_node(node: &LinkedNode<'_>) -> bool {
    match node.kind() {
        SyntaxKind::Markup => is_document_content_markup(node),
        // These parser nodes add only invisible delimiters or lexical detail.
        // Their semantic owner is represented by the paragraph, expression,
        // content-slot Markup, or complete call already present in the ladder.
        SyntaxKind::ContentBlock
        | SyntaxKind::Text
        | SyntaxKind::Space
        | SyntaxKind::Linebreak
        | SyntaxKind::Parbreak
        | SyntaxKind::Math => false,
        _ => node.get().cast::<ast::Expr>().is_some(),
    }
}

fn block_raw_ancestor<'a>(node: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    let mut current = Some(node.clone());
    while let Some(candidate) = current {
        if is_block_raw_node(&candidate) {
            return Some(candidate);
        }
        current = candidate.parent().cloned();
    }
    None
}

fn raw_block_content_selection(raw_node: &LinkedNode<'_>) -> Option<SourceSelectionLadderRange> {
    raw_node.get().cast::<ast::Raw>()?;
    let lines = raw_node
        .children()
        .filter(|child| child.kind() == SyntaxKind::Text)
        .collect::<Vec<_>>();
    let first = lines.first()?.range();
    let last = lines.last()?.range();
    let clipboard_text = lines
        .iter()
        .map(|line| line.get().leaf_text().as_str())
        .collect::<Vec<_>>()
        .join("\n");

    Some(SourceSelectionLadderRange {
        range: first.start..last.end,
        select_all_scope: Some(DocumentSelectAllScope::Content),
        clipboard_text: Some(clipboard_text),
    })
}

fn is_block_raw_node(node: &LinkedNode<'_>) -> bool {
    node.kind() == SyntaxKind::Raw && node.get().cast::<ast::Raw>().is_some_and(|raw| raw.block())
}

fn selection_ladder_leaf_at<'a>(
    root: &'a LinkedNode<'a>,
    probe_offset: usize,
    is_collapsed: bool,
) -> Option<LinkedNode<'a>> {
    if is_collapsed {
        return root
            .leaf_at(probe_offset, Side::After)
            .or_else(|| root.leaf_at(probe_offset, Side::Before));
    }

    root.leaf_at(probe_offset, Side::Before)
        .or_else(|| root.leaf_at(probe_offset, Side::After))
}

fn should_include_selection_ladder_range(range: &Range<usize>, selection: &Range<usize>) -> bool {
    range.start < range.end
        && range_contains_range(range, selection)
        && (range.start < selection.start || selection.end < range.end)
}

impl CompiledMappingSnapshot {
    pub fn selection_ladder_for_source_range(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<Vec<DocumentSelectionLadderRange>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let file_path = self.path_for_id(source.id())?;
        let selection = normalize_source_range(start_offset, end_offset, source.text().len());

        let mut ranges =
            selection_ladder_ranges_for_source_range(&source, selection.start, selection.end)
                .into_iter()
                .map(|candidate| {
                    Ok(DocumentSelectionLadderRange {
                        file_path: file_path.clone(),
                        start: position_for_offset(&source, &file_path, candidate.range.start)?,
                        end: position_for_offset(&source, &file_path, candidate.range.end)?,
                        select_all_scope: candidate.select_all_scope,
                        clipboard_text: candidate.clipboard_text,
                    })
                })
                .collect::<Result<Vec<_>, SourceMappingError>>()?;

        if let Ok(inspection) =
            self.inspect_table_for_source_range(&file_path, selection.start, selection.end)
        {
            let clipboard_text = inspection.clipboard_text.clone();
            if inspection.existing
                && let Some(range) = inspection.range
                && range.file_path == file_path
                && range.start.offset <= selection.start
                && selection.end <= range.end.offset
            {
                ranges.push(DocumentSelectionLadderRange {
                    file_path: range.file_path,
                    start: range.start,
                    end: range.end,
                    select_all_scope: Some(DocumentSelectAllScope::Structure),
                    clipboard_text,
                });
            }
        }

        sort_and_merge_ranges(&mut ranges);
        Ok(ranges)
    }
}

fn sort_and_merge_ranges(ranges: &mut Vec<DocumentSelectionLadderRange>) {
    ranges.sort_by(|left, right| {
        range_length(left)
            .cmp(&range_length(right))
            .then_with(|| left.start.offset.cmp(&right.start.offset))
            .then_with(|| left.end.offset.cmp(&right.end.offset))
    });

    let mut merged: Vec<DocumentSelectionLadderRange> = Vec::with_capacity(ranges.len());
    for range in ranges.drain(..) {
        if let Some(previous) = merged.last_mut()
            && same_range(previous, &range)
        {
            if previous.clipboard_text.is_none() {
                previous.clipboard_text = range.clipboard_text;
            }
            previous.select_all_scope =
                stronger_scope(previous.select_all_scope, range.select_all_scope);
            continue;
        }
        merged.push(range);
    }
    *ranges = merged;
}

fn range_length(range: &DocumentSelectionLadderRange) -> usize {
    range.end.offset.saturating_sub(range.start.offset)
}

fn same_range(left: &DocumentSelectionLadderRange, right: &DocumentSelectionLadderRange) -> bool {
    left.file_path == right.file_path
        && left.start.offset == right.start.offset
        && left.end.offset == right.end.offset
}

fn stronger_scope(
    left: Option<DocumentSelectAllScope>,
    right: Option<DocumentSelectAllScope>,
) -> Option<DocumentSelectAllScope> {
    if left == Some(DocumentSelectAllScope::Structure)
        || right == Some(DocumentSelectAllScope::Structure)
    {
        Some(DocumentSelectAllScope::Structure)
    } else {
        left.or(right)
    }
}
