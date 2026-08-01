use std::{ops::Range, path::Path};

use typst::syntax::{LinkedNode, Side, Source, SyntaxKind, SyntaxMode, ast, parse};

use crate::{
    CompiledMappingSnapshot, DocumentStandaloneCopyCandidate, SourceMappingError,
    source::{
        normalize_source_range, position_for_offset, range_contains_range, selection_probe_offset,
        source_range_with_leading_code_marker,
    },
};

impl CompiledMappingSnapshot {
    /// Returns a larger source range only when the exact selection is not valid
    /// as an independent Typst markup fragment.
    pub fn standalone_copy_candidate_for_source_range(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<Option<DocumentStandaloneCopyCandidate>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        validate_selection(&source, start_offset, end_offset)?;
        let selection = normalize_source_range(start_offset, end_offset, source.text().len());
        if selection.is_empty() || is_standalone_source_range(&source, &selection) {
            return Ok(None);
        }

        let Some(candidate_range) = smallest_standalone_expression_range(&source, &selection)
            .or_else(|| smallest_standalone_boundary_expansion(&source, &selection))
        else {
            return Ok(None);
        };
        let protocol_path = self.path_for_id(source.id())?;
        let clipboard_text = self
            .selection_ladder_for_source_range(&protocol_path, selection.start, selection.end)?
            .into_iter()
            .find(|range| {
                range.file_path == protocol_path
                    && range.start.offset == candidate_range.start
                    && range.end.offset == candidate_range.end
            })
            .and_then(|range| range.clipboard_text);

        Ok(Some(DocumentStandaloneCopyCandidate {
            file_path: protocol_path.clone(),
            start: position_for_offset(&source, &protocol_path, candidate_range.start)?,
            end: position_for_offset(&source, &protocol_path, candidate_range.end)?,
            clipboard_text,
        }))
    }
}

fn smallest_standalone_boundary_expansion(
    source: &Source,
    selection: &Range<usize>,
) -> Option<Range<usize>> {
    let root = LinkedNode::new(source.root());
    if let Some(range) = sibling_closed_range(source, &root, selection)
        && is_standalone_source_range(source, &range)
    {
        return Some(range);
    }
    let mut starts = vec![selection.start];
    let mut ends = vec![selection.end];

    let mut current = root
        .leaf_at(selection.start, Side::After)
        .or_else(|| root.leaf_at(selection.start, Side::Before));
    while let Some(node) = current {
        let range = source_range_with_leading_code_marker(source.text(), node.range());
        if node.get().cast::<ast::Expr>().is_some()
            && range.start <= selection.start
            && selection.start < range.end
        {
            starts.push(range.start);
        }
        current = node.parent().cloned();
    }

    let mut current = root
        .leaf_at(selection.end, Side::Before)
        .or_else(|| root.leaf_at(selection.end, Side::After));
    while let Some(node) = current {
        let range = source_range_with_leading_code_marker(source.text(), node.range());
        if node.get().cast::<ast::Expr>().is_some()
            && range.start < selection.end
            && selection.end <= range.end
        {
            ends.push(range.end);
        }
        current = node.parent().cloned();
    }

    starts.sort_unstable();
    starts.dedup();
    ends.sort_unstable();
    ends.dedup();
    starts
        .into_iter()
        .flat_map(|start| ends.iter().copied().map(move |end| start..end))
        .filter(|range| {
            range_contains_range(range, selection)
                && *range != *selection
                && is_standalone_source_range(source, range)
        })
        .min_by_key(|range| range.len() - selection.len())
}

fn sibling_closed_range(
    source: &Source,
    root: &LinkedNode<'_>,
    selection: &Range<usize>,
) -> Option<Range<usize>> {
    let start_leaf = root
        .leaf_at(selection.start, Side::After)
        .or_else(|| root.leaf_at(selection.start, Side::Before))?;
    let end_leaf = root
        .leaf_at(selection.end, Side::Before)
        .or_else(|| root.leaf_at(selection.end, Side::After))?;
    let start_ancestors = ancestors(start_leaf.clone());
    let end_ancestors = ancestors(end_leaf.clone());
    let common = start_ancestors.iter().find(|start| {
        end_ancestors
            .iter()
            .any(|end| std::ptr::eq(start.get(), end.get()))
    })?;
    let start_branch = direct_child_under(start_leaf, common)?;
    let end_branch = direct_child_under(end_leaf, common)?;
    if start_branch.get().cast::<ast::Expr>().is_none()
        || end_branch.get().cast::<ast::Expr>().is_none()
    {
        return None;
    }
    let start = source_range_with_leading_code_marker(source.text(), start_branch.range()).start;
    let end = source_range_with_leading_code_marker(source.text(), end_branch.range()).end;
    (start <= selection.start && selection.end <= end && (start..end) != *selection)
        .then_some(start..end)
}

fn ancestors(mut node: LinkedNode<'_>) -> Vec<LinkedNode<'_>> {
    let mut nodes = vec![node.clone()];
    while let Some(parent) = node.parent().cloned() {
        nodes.push(parent.clone());
        node = parent;
    }
    nodes
}

fn direct_child_under<'a>(
    mut node: LinkedNode<'a>,
    ancestor: &LinkedNode<'a>,
) -> Option<LinkedNode<'a>> {
    loop {
        let parent = node.parent()?;
        if std::ptr::eq(parent.get(), ancestor.get()) {
            return Some(node);
        }
        node = parent.clone();
    }
}

fn smallest_standalone_expression_range(
    source: &Source,
    selection: &Range<usize>,
) -> Option<Range<usize>> {
    let root = LinkedNode::new(source.root());
    let probe_offset = selection_probe_offset(source.text(), selection);
    let mut current = root
        .leaf_at(probe_offset, Side::Before)
        .or_else(|| root.leaf_at(probe_offset, Side::After));

    while let Some(node) = current {
        let range = source_range_with_leading_code_marker(source.text(), node.range());
        if range_contains_range(&range, selection)
            && (range.start < selection.start || selection.end < range.end)
            && node.get().cast::<ast::Expr>().is_some()
            && is_standalone_source_range(source, &range)
        {
            return Some(range);
        }
        current = node.parent().cloned();
    }
    None
}

fn is_standalone_source_range(source: &Source, range: &Range<usize>) -> bool {
    let fragment = &source.text()[range.clone()];
    let parsed = parse(fragment);
    if parsed.diagnosis().errors {
        return false;
    }

    let original_root = LinkedNode::new(source.root());
    let parsed_root = LinkedNode::new(&parsed);
    let original_expression = exact_expression_for_range(&original_root, source.text(), range);
    let parsed_expression =
        exact_expression_for_range(&parsed_root, fragment, &(0..fragment.len()));
    match (original_expression, parsed_expression) {
        (Some(original), Some(standalone)) => original.kind() == standalone.kind(),
        (Some(_), None) => false,
        (None, _) => selection_starts_in_markup(&original_root, range),
    }
}

fn exact_expression_for_range<'a>(
    node: &LinkedNode<'a>,
    source_text: &str,
    range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    for child in node.children() {
        let child_range = source_range_with_leading_code_marker(source_text, child.range());
        if range_contains_range(&child_range, range)
            && let Some(expression) = exact_expression_for_range(&child, source_text, range)
        {
            return Some(expression);
        }
    }

    (source_range_with_leading_code_marker(source_text, node.range()) == *range
        && node.get().cast::<ast::Expr>().is_some())
    .then(|| node.clone())
}

fn selection_starts_in_markup(root: &LinkedNode<'_>, range: &Range<usize>) -> bool {
    let Some(first) = root
        .leaf_at(range.start, Side::After)
        .or_else(|| root.leaf_at(range.start, Side::Before))
    else {
        return false;
    };
    (first.kind() == SyntaxKind::Hash && first.range().start == range.start)
        || first.mode_after() == Some(SyntaxMode::Markup)
}

fn validate_selection(
    source: &Source,
    start_offset: usize,
    end_offset: usize,
) -> Result<(), SourceMappingError> {
    if start_offset > source.text().len()
        || end_offset > source.text().len()
        || !source.text().is_char_boundary(start_offset)
        || !source.text().is_char_boundary(end_offset)
    {
        return Err(SourceMappingError::new(
            "standalone copy selection range is invalid",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::is_standalone_source_range;
    use std::ops::Range;
    use typst::syntax::Source;

    fn standalone(source: &str, range: Range<usize>) -> bool {
        is_standalone_source_range(&Source::detached(source), &range)
    }

    #[test]
    fn rejects_unbalanced_cross_structure_fragments() {
        let table_fragment = "test], [text";
        let markup_fragment = "strong*";
        assert!(!standalone(table_fragment, 0..table_fragment.len()));
        assert!(!standalone(markup_fragment, 0..markup_fragment.len()));
    }

    #[test]
    fn accepts_plain_text_and_complete_typst_structures() {
        assert!(standalone("test", 0..4));
        assert!(standalone("[test], [text]", 0..14));
        assert!(standalone("#table([test], [text])", 0..22));
    }

    #[test]
    fn rejects_code_and_math_fragments_that_reparse_as_plain_markup() {
        let code = "#outer(node([body]), color: rgb(0, 0, 0))";
        let code_start = code.find("node(").unwrap();
        let code_end = code_start + "node([body])".len();
        assert!(!standalone(code, code_start..code_end));

        let math = "Before $x + y$ after";
        let math_start = math.find("x + y").unwrap();
        assert!(!standalone(math, math_start..math_start + "x + y".len()));
    }

    #[test]
    fn accepts_explicit_markup_boundaries_but_not_nested_code_content() {
        let source = "#outer([body], value: 1)";
        let content_start = source.find("[body]").unwrap();
        assert!(!standalone(
            source,
            content_start..content_start + "[body]".len()
        ));
        assert!(standalone(source, 0..source.len()));
        assert!(standalone("*strong*", 0.."*strong*".len()));
    }
}
