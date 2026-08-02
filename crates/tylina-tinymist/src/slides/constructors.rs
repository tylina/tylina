use std::{
    collections::{BTreeMap, BTreeSet},
    ops::Range,
    path::Path,
};

use serde::{Deserialize, Serialize};
use typst::syntax::{LinkedNode, Source, SyntaxKind, ast, ast::AstNode};

use crate::{
    MemoryWorkspace, SourceCommandPlan, SourceMappingError, TinymistSourceSession,
    WorkspaceDiagnosticSeverity, WorkspaceValidation,
};

use super::{SlideDeckInspection, SlideEditAction};

const MAX_CONSTRUCTOR_CANDIDATES: usize = 512;
const MAX_CONSTRUCTOR_LABEL_BYTES: usize = 256;
const MAX_CONSTRUCTOR_INSERT_TEXT_BYTES: usize = 2_048;
const BODY_PLACEHOLDER: &str = "Slide content";

#[derive(Debug, Clone, Copy, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SlideConstructorTextFormat {
    PlainText,
    Snippet,
}

#[derive(Debug, Clone, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideConstructorCandidate {
    pub label: String,
    pub insert_text: String,
    pub insert_text_format: SlideConstructorTextFormat,
}

#[derive(Debug, Clone, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideConstructorInsertion {
    pub label: String,
    pub source: String,
    pub selection_start_offset: usize,
    pub selection_end_offset: usize,
}

pub fn discover_slide_constructors(
    workspace: MemoryWorkspace,
    file_path: impl AsRef<Path>,
    candidates: &[SlideConstructorCandidate],
    after_logical_slide_index: Option<usize>,
) -> Result<Vec<SlideConstructorInsertion>, SourceMappingError> {
    let file_path = file_path.as_ref();
    let mut session = TinymistSourceSession::new(workspace)?;
    let base_snapshot = session.compile()?;
    let base_source = base_snapshot
        .artifact
        .world()
        .source_by_path(file_path)
        .map_err(|err| SourceMappingError::new(format!("failed to resolve slide source: {err}")))?
        .text()
        .to_owned();
    let base_inspection = base_snapshot.inspect_slide_deck(file_path)?;
    let mut seen_sources = BTreeSet::new();
    let normalized = candidates
        .iter()
        .take(MAX_CONSTRUCTOR_CANDIDATES)
        .flat_map(normalize_slide_constructor_candidate)
        .filter(|constructor| has_slide_constructor_suffix(&constructor.label))
        .filter(|constructor| seen_sources.insert(constructor.source.clone()))
        .collect::<Vec<_>>();
    let mut constructors = Vec::new();
    probe_constructor_group(
        &mut session,
        &base_snapshot,
        &base_source,
        file_path,
        &base_inspection,
        &normalized,
        after_logical_slide_index,
        &mut constructors,
    )?;
    Ok(prefer_one_constructor_per_callee(constructors))
}

fn prefer_one_constructor_per_callee(
    constructors: Vec<SlideConstructorInsertion>,
) -> Vec<SlideConstructorInsertion> {
    let mut preferred = Vec::<SlideConstructorInsertion>::new();
    let mut index_by_label = BTreeMap::<String, usize>::new();
    for constructor in constructors {
        let Some(index) = index_by_label.get(&constructor.label).copied() else {
            index_by_label.insert(constructor.label.clone(), preferred.len());
            preferred.push(constructor);
            continue;
        };
        if preferred[index].selection_start_offset == preferred[index].selection_end_offset
            && constructor.selection_start_offset < constructor.selection_end_offset
        {
            preferred[index] = constructor;
        }
    }
    preferred
}

#[allow(clippy::too_many_arguments)]
fn probe_constructor_group(
    session: &mut TinymistSourceSession,
    base_snapshot: &crate::CompiledMappingSnapshot,
    base_source: &str,
    file_path: &Path,
    base_inspection: &SlideDeckInspection,
    constructors: &[SlideConstructorInsertion],
    after_logical_slide_index: Option<usize>,
    accepted: &mut Vec<SlideConstructorInsertion>,
) -> Result<(), SourceMappingError> {
    let Some(probe) = prepare_constructor_batch(
        base_snapshot,
        base_source,
        file_path,
        constructors,
        after_logical_slide_index,
    )?
    else {
        return Ok(());
    };
    session.update_file(file_path, probe.source.clone())?;
    let (validation, snapshot) = session.compile_with_validation();
    let inspection = snapshot
        .as_ref()
        .map(|snapshot| snapshot.inspect_slide_deck(file_path))
        .transpose();
    session.update_file(file_path, base_source.to_owned())?;

    if let (Ok(Some(inspection)), Some(snapshot)) = (&inspection, snapshot.as_ref()) {
        if constructors.len() == 1 && is_single_semantic_slide_addition(base_inspection, inspection)
        {
            if constructor_body_is_rendered(snapshot, file_path, &probe.inserted[0]) {
                accepted.push(constructors[0].clone());
            }
            return Ok(());
        }
        let Some(owned) =
            classify_owned_slide_additions(base_inspection, inspection, &probe.inserted)
        else {
            return bisect_constructor_group(
                session,
                base_snapshot,
                base_source,
                file_path,
                base_inspection,
                constructors,
                after_logical_slide_index,
                accepted,
            );
        };
        if owned.len() == constructors.len() {
            accepted.extend(
                constructors
                    .iter()
                    .zip(&probe.inserted)
                    .filter(|(_, inserted)| {
                        constructor_body_is_rendered(snapshot, file_path, inserted)
                    })
                    .map(|(constructor, _)| constructor.clone()),
            );
            return Ok(());
        }
        if owned.is_empty() {
            return Ok(());
        }

        let owned = owned
            .into_iter()
            .map(|index| constructors[index].clone())
            .collect::<Vec<_>>();
        probe_constructor_group(
            session,
            base_snapshot,
            base_source,
            file_path,
            base_inspection,
            &owned,
            after_logical_slide_index,
            accepted,
        )?;
        return Ok(());
    }

    if !validation.valid {
        let diagnosed =
            diagnosed_constructor_indices(&validation, file_path, &probe.source, &probe.inserted);
        if !diagnosed.is_empty() {
            let remaining = constructors
                .iter()
                .enumerate()
                .filter(|(index, _)| !diagnosed.contains(index))
                .map(|(_, constructor)| constructor.clone())
                .collect::<Vec<_>>();
            if !remaining.is_empty() {
                probe_constructor_group(
                    session,
                    base_snapshot,
                    base_source,
                    file_path,
                    base_inspection,
                    &remaining,
                    after_logical_slide_index,
                    accepted,
                )?;
            }
            return Ok(());
        }
    }

    bisect_constructor_group(
        session,
        base_snapshot,
        base_source,
        file_path,
        base_inspection,
        constructors,
        after_logical_slide_index,
        accepted,
    )
}

fn constructor_body_is_rendered(
    snapshot: &crate::CompiledMappingSnapshot,
    file_path: &Path,
    inserted: &InsertedConstructorRange,
) -> bool {
    inserted.selection.is_empty()
        || snapshot
            .rendered_selection_boxes_for_source_range(
                file_path,
                inserted.selection.start,
                inserted.selection.end,
            )
            .is_ok_and(|boxes| !boxes.is_empty())
}

#[allow(clippy::too_many_arguments)]
fn bisect_constructor_group(
    session: &mut TinymistSourceSession,
    base_snapshot: &crate::CompiledMappingSnapshot,
    base_source: &str,
    file_path: &Path,
    base_inspection: &SlideDeckInspection,
    constructors: &[SlideConstructorInsertion],
    after_logical_slide_index: Option<usize>,
    accepted: &mut Vec<SlideConstructorInsertion>,
) -> Result<(), SourceMappingError> {
    if constructors.len() <= 1 {
        return Ok(());
    }
    let midpoint = constructors.len() / 2;
    probe_constructor_group(
        session,
        base_snapshot,
        base_source,
        file_path,
        base_inspection,
        &constructors[..midpoint],
        after_logical_slide_index,
        accepted,
    )?;
    probe_constructor_group(
        session,
        base_snapshot,
        base_source,
        file_path,
        base_inspection,
        &constructors[midpoint..],
        after_logical_slide_index,
        accepted,
    )
}

struct ConstructorBatchProbe {
    source: String,
    inserted: Vec<InsertedConstructorRange>,
}

struct InsertedConstructorRange {
    source: Range<usize>,
    selection: Range<usize>,
}

fn prepare_constructor_batch(
    base_snapshot: &crate::CompiledMappingSnapshot,
    base_source: &str,
    file_path: &Path,
    constructors: &[SlideConstructorInsertion],
    after_logical_slide_index: Option<usize>,
) -> Result<Option<ConstructorBatchProbe>, SourceMappingError> {
    let Some(first) = constructors.first() else {
        return Ok(None);
    };
    let Some(single_plan) = base_snapshot.prepare_slide_edit(
        file_path,
        &SlideEditAction::InsertConstructor {
            constructor: first.clone(),
            after_logical_slide_index,
        },
    )?
    else {
        return Ok(None);
    };
    let [single_edit] = single_plan.edits.as_slice() else {
        return Ok(None);
    };
    let Some(source_start) = single_plan
        .selection_start_offset
        .checked_sub(first.selection_start_offset)
    else {
        return Ok(None);
    };
    let Some(prefix_len) = source_start.checked_sub(single_edit.start_offset) else {
        return Ok(None);
    };
    let source_end = prefix_len + first.source.len();
    if single_edit.replacement.get(prefix_len..source_end) != Some(first.source.as_str()) {
        return Ok(None);
    }
    let prefix = &single_edit.replacement[..prefix_len];
    let suffix = &single_edit.replacement[source_end..];
    if single_edit.start_offset != single_edit.end_offset
        || single_edit.start_offset > base_source.len()
    {
        return Ok(None);
    }

    let mut replacement = prefix.to_owned();
    let mut inserted = Vec::with_capacity(constructors.len());
    for (index, constructor) in constructors.iter().enumerate() {
        if index > 0 {
            replacement.push_str("\n\n");
        }
        let start = single_edit.start_offset + replacement.len();
        replacement.push_str(&constructor.source);
        inserted.push(InsertedConstructorRange {
            source: start..start + constructor.source.len(),
            selection: start + constructor.selection_start_offset
                ..start + constructor.selection_end_offset,
        });
    }
    replacement.push_str(suffix);
    let Some(first_inserted) = inserted.first() else {
        return Ok(None);
    };
    let plan = SourceCommandPlan {
        edits: vec![crate::SourceCommandEdit {
            start_offset: single_edit.start_offset,
            end_offset: single_edit.end_offset,
            replacement,
        }],
        selection_start_offset: first_inserted.selection.start,
        selection_end_offset: first_inserted.selection.end,
    };
    let mut source = base_source.to_owned();
    source.insert_str(single_edit.start_offset, &plan.edits[0].replacement);
    Ok(Some(ConstructorBatchProbe { source, inserted }))
}

fn classify_owned_slide_additions(
    base: &SlideDeckInspection,
    candidate: &SlideDeckInspection,
    inserted: &[InsertedConstructorRange],
) -> Option<Vec<usize>> {
    if candidate.kind != base.kind {
        return None;
    }
    let added_count = candidate
        .logical_slides
        .len()
        .checked_sub(base.logical_slides.len())?;
    let mut owners = BTreeSet::new();
    let mut owned = Vec::new();
    for (inserted_index, inserted_range) in inserted.iter().enumerate() {
        let matching = candidate
            .logical_slides
            .iter()
            .enumerate()
            .filter(|(_, slide)| {
                slide.range.as_ref().is_some_and(|range| {
                    let slide_range = range.start.offset..range.end.offset;
                    contains_range(&inserted_range.source, &slide_range)
                        && contains_range(&slide_range, &inserted_range.selection)
                })
            })
            .map(|(index, _)| index)
            .collect::<Vec<_>>();
        let [owner] = matching.as_slice() else {
            continue;
        };
        if !owners.insert(*owner) {
            return None;
        }
        owned.push(inserted_index);
    }
    (owners.len() == added_count).then_some(owned)
}

fn diagnosed_constructor_indices(
    validation: &WorkspaceValidation,
    file_path: &Path,
    source: &str,
    inserted: &[InsertedConstructorRange],
) -> BTreeSet<usize> {
    validation
        .diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.severity == WorkspaceDiagnosticSeverity::Error)
        .filter_map(|diagnostic| diagnostic.range.as_ref())
        .filter(|range| Path::new(&range.file_path) == file_path)
        .filter_map(|range| {
            let start = byte_offset_at_utf16(source, range.start.offset)?;
            let end = byte_offset_at_utf16(source, range.end.offset)?;
            let diagnostic_range = start..end;
            let matching = inserted
                .iter()
                .enumerate()
                .filter(|(_, inserted_range)| {
                    contains_range(&inserted_range.source, &diagnostic_range)
                })
                .map(|(index, _)| index)
                .collect::<Vec<_>>();
            let [index] = matching.as_slice() else {
                return None;
            };
            Some(*index)
        })
        .collect()
}

fn byte_offset_at_utf16(source: &str, target: usize) -> Option<usize> {
    let mut utf16_offset = 0;
    for (byte_offset, character) in source.char_indices() {
        if utf16_offset == target {
            return Some(byte_offset);
        }
        utf16_offset += character.len_utf16();
        if utf16_offset > target {
            return None;
        }
    }
    (utf16_offset == target).then_some(source.len())
}

fn is_single_semantic_slide_addition(
    base: &SlideDeckInspection,
    candidate: &SlideDeckInspection,
) -> bool {
    if candidate.kind != base.kind
        || candidate.logical_slides.len() != base.logical_slides.len() + 1
    {
        return false;
    }
    (0..candidate.logical_slides.len()).any(|added_index| {
        base.logical_slides
            .iter()
            .enumerate()
            .all(|(base_index, _)| {
                let candidate_index = if base_index < added_index {
                    base_index
                } else {
                    base_index + 1
                };
                logical_slides_are_equivalent(base, base_index, candidate, candidate_index)
            })
    })
}

fn logical_slides_are_equivalent(
    left: &SlideDeckInspection,
    left_index: usize,
    right: &SlideDeckInspection,
    right_index: usize,
) -> bool {
    let Some(left_slide) = left.logical_slides.get(left_index) else {
        return false;
    };
    let Some(right_slide) = right.logical_slides.get(right_index) else {
        return false;
    };
    left_slide.outline_kind == right_slide.outline_kind
        && left_slide.title == right_slide.title
        && left_slide.subslide_count == right_slide.subslide_count
        && logical_slide_notes(left, left_index) == logical_slide_notes(right, right_index)
}

fn logical_slide_notes(inspection: &SlideDeckInspection, logical_slide_index: usize) -> Vec<&str> {
    inspection
        .pages
        .iter()
        .filter(|page| page.logical_slide_index == logical_slide_index)
        .filter_map(|page| page.speaker_note.as_deref())
        .collect()
}

pub(super) fn validate_slide_constructor_insertion(
    constructor: &SlideConstructorInsertion,
) -> bool {
    if constructor.label.is_empty()
        || !has_slide_constructor_suffix(&constructor.label)
        || constructor.label.len() > MAX_CONSTRUCTOR_LABEL_BYTES
        || constructor.source.len() > MAX_CONSTRUCTOR_INSERT_TEXT_BYTES
        || constructor.selection_start_offset > constructor.selection_end_offset
        || constructor.selection_end_offset > constructor.source.len()
    {
        return false;
    }
    let selection = constructor.selection_start_offset..constructor.selection_end_offset;
    validated_constructor_call(&constructor.source, &selection)
        .is_some_and(|label| label == constructor.label)
}

fn has_slide_constructor_suffix(label: &str) -> bool {
    label.ends_with("slide")
}

fn normalize_slide_constructor_candidate(
    candidate: &SlideConstructorCandidate,
) -> Vec<SlideConstructorInsertion> {
    if candidate.label.is_empty()
        || candidate.label.len() > MAX_CONSTRUCTOR_LABEL_BYTES
        || candidate.insert_text.is_empty()
        || candidate.insert_text.len() > MAX_CONSTRUCTOR_INSERT_TEXT_BYTES
        || candidate.insert_text_format != SlideConstructorTextFormat::Snippet
    {
        return Vec::new();
    }
    let Some(expanded) = expand_lsp_snippet(&candidate.insert_text, BODY_PLACEHOLDER) else {
        return Vec::new();
    };
    let mut constructors = Vec::new();
    if let Some(constructor) = derive_zero_argument_constructor_probe(&candidate.insert_text) {
        constructors.push(constructor);
    }
    for placeholder in &expanded.placeholders {
        let source = format!("#{}", expanded.text);
        let selection = placeholder.start + 1..placeholder.end + 1;
        let Some(label) = validated_constructor_call(&source, &selection) else {
            continue;
        };
        constructors.push(SlideConstructorInsertion {
            label,
            source,
            selection_start_offset: selection.start,
            selection_end_offset: selection.end,
        });
    }
    if let Some(constructor) = derive_content_constructor_probe(&candidate.insert_text) {
        constructors.push(constructor);
    }
    constructors
}

fn derive_zero_argument_constructor_probe(snippet: &str) -> Option<SlideConstructorInsertion> {
    let expanded = expand_lsp_snippet(snippet, "none")?;
    let completion_source = format!("#{}", expanded.text);
    let parsed = Source::detached(&completion_source);
    let root = LinkedNode::new(parsed.root());
    if contains_syntax_kind(&root, SyntaxKind::Error) {
        return None;
    }
    let call_node = widest_function_call(&root)?;
    let call = call_node.get().cast::<ast::FuncCall>()?;
    let callee_node = call_node.find(call.callee().span())?;
    let label = completion_source.get(callee_node.range())?.to_owned();
    let source = format!("#{label}()");
    if source.len() > MAX_CONSTRUCTOR_INSERT_TEXT_BYTES {
        return None;
    }
    let caret = source.len().checked_sub(1)?;
    (validated_constructor_call(&source, &(caret..caret)).as_deref() == Some(label.as_str()))
        .then_some(SlideConstructorInsertion {
            label,
            source,
            selection_start_offset: caret,
            selection_end_offset: caret,
        })
}

fn derive_content_constructor_probe(snippet: &str) -> Option<SlideConstructorInsertion> {
    let expanded = expand_lsp_snippet(snippet, "none")?;
    let completion_source = format!("#{}", expanded.text);
    let parsed = Source::detached(&completion_source);
    let root = LinkedNode::new(parsed.root());
    if contains_syntax_kind(&root, SyntaxKind::Error) {
        return None;
    }
    let call_node = widest_function_call(&root)?;
    let call = call_node.get().cast::<ast::FuncCall>()?;
    let callee_node = call_node.find(call.callee().span())?;
    let label = completion_source.get(callee_node.range())?.to_owned();
    let source = format!("#{label}[{BODY_PLACEHOLDER}]");
    if source.len() > MAX_CONSTRUCTOR_INSERT_TEXT_BYTES {
        return None;
    }
    let selection_start_offset = source.len() - BODY_PLACEHOLDER.len() - 1;
    let selection_end_offset = selection_start_offset + BODY_PLACEHOLDER.len();
    let selection = selection_start_offset..selection_end_offset;
    (validated_constructor_call(&source, &selection).as_deref() == Some(label.as_str())).then_some(
        SlideConstructorInsertion {
            label,
            source,
            selection_start_offset,
            selection_end_offset,
        },
    )
}

fn widest_function_call<'a>(root: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    let mut calls = Vec::new();
    collect_function_calls(root, &mut calls);
    calls.into_iter().max_by_key(|node| node.range().len())
}

fn collect_function_calls<'a>(node: &LinkedNode<'a>, calls: &mut Vec<LinkedNode<'a>>) {
    if node.get().cast::<ast::FuncCall>().is_some() {
        calls.push(node.clone());
    }
    for child in node.children() {
        collect_function_calls(&child, calls);
    }
}

fn validated_constructor_call(source: &str, selection: &Range<usize>) -> Option<String> {
    if selection.start > selection.end || selection.end > source.len() {
        return None;
    }
    if selection.is_empty() {
        return validated_zero_argument_constructor_call(source, selection.start);
    }
    if source.get(selection.clone()) != Some(BODY_PLACEHOLDER) {
        return None;
    }
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    if contains_syntax_kind(&root, SyntaxKind::Error) {
        return None;
    }
    let mut matches = Vec::new();
    collect_constructor_calls(&root, selection, &mut matches);
    let [call_node] = matches.as_slice() else {
        return None;
    };
    let call = call_node.get().cast::<ast::FuncCall>()?;
    let callee_node = call_node.find(call.callee().span())?;
    source.get(callee_node.range()).map(str::to_owned)
}

fn validated_zero_argument_constructor_call(source: &str, caret: usize) -> Option<String> {
    let parsed = Source::detached(source);
    let root = LinkedNode::new(parsed.root());
    if contains_syntax_kind(&root, SyntaxKind::Error) {
        return None;
    }
    let mut calls = Vec::new();
    collect_function_calls(&root, &mut calls);
    let [call_node] = calls.as_slice() else {
        return None;
    };
    let call = call_node.get().cast::<ast::FuncCall>()?;
    if call.args().items().next().is_some() {
        return None;
    }
    let callee_node = call_node.find(call.callee().span())?;
    let label = source.get(callee_node.range())?.to_owned();
    let expected = format!("#{label}()");
    (source == expected && caret + 1 == source.len()).then_some(label)
}

fn collect_constructor_calls<'a>(
    node: &LinkedNode<'a>,
    selection: &Range<usize>,
    matches: &mut Vec<LinkedNode<'a>>,
) {
    if let Some(call) = node.get().cast::<ast::FuncCall>()
        && call.args().items().any(|argument| {
            let ast::Arg::Pos(ast::Expr::ContentBlock(content)) = argument else {
                return false;
            };
            node.find(content.span())
                .is_some_and(|content_node| contains_range(&content_node.range(), selection))
        })
    {
        matches.push(node.clone());
    }
    for child in node.children() {
        collect_constructor_calls(&child, selection, matches);
    }
}

fn contains_syntax_kind(node: &LinkedNode, kind: SyntaxKind) -> bool {
    node.kind() == kind
        || node
            .children()
            .any(|child| contains_syntax_kind(&child, kind))
}

fn contains_range(container: &Range<usize>, target: &Range<usize>) -> bool {
    container.start <= target.start && target.end <= container.end
}

struct ExpandedSnippet {
    text: String,
    placeholders: Vec<Range<usize>>,
}

fn expand_lsp_snippet(snippet: &str, fallback: &str) -> Option<ExpandedSnippet> {
    let mut text = String::new();
    let mut placeholders = Vec::new();
    let mut characters = snippet.char_indices().peekable();
    while let Some((_, character)) = characters.next() {
        if character == '\\' {
            let (_, escaped) = characters.next()?;
            text.push(escaped);
            continue;
        }
        if character != '$' {
            text.push(character);
            continue;
        }
        let Some(&(_, next)) = characters.peek() else {
            text.push('$');
            continue;
        };
        if next.is_ascii_digit() {
            let mut index = String::new();
            while let Some(&(_, digit)) = characters.peek() {
                if !digit.is_ascii_digit() {
                    break;
                }
                index.push(digit);
                characters.next();
            }
            append_snippet_placeholder(&mut text, &mut placeholders, &index, None, fallback)?;
            continue;
        }
        if next != '{' {
            text.push('$');
            continue;
        }
        characters.next();
        let mut token = String::new();
        let mut closed = false;
        for (_, token_character) in characters.by_ref() {
            if token_character == '}' {
                closed = true;
                break;
            }
            token.push(token_character);
        }
        if !closed {
            return None;
        }
        let (index, default) = split_snippet_token(&token)?;
        append_snippet_placeholder(&mut text, &mut placeholders, index, default, fallback)?;
    }
    Some(ExpandedSnippet { text, placeholders })
}

fn split_snippet_token(token: &str) -> Option<(&str, Option<&str>)> {
    if token.is_empty() {
        return Some(("1", None));
    }
    let digit_count = token
        .chars()
        .take_while(|character| character.is_ascii_digit())
        .count();
    let index = token.get(..digit_count)?;
    if index.is_empty() {
        return None;
    }
    let suffix = token.get(digit_count..)?;
    if suffix.is_empty() {
        return Some((index, None));
    }
    suffix
        .strip_prefix(':')
        .map(|default| (index, Some(default)))
}

fn append_snippet_placeholder(
    text: &mut String,
    placeholders: &mut Vec<Range<usize>>,
    index: &str,
    default: Option<&str>,
    fallback: &str,
) -> Option<()> {
    let index = index.parse::<usize>().ok()?;
    if index == 0 {
        return Some(());
    }
    let replacement = default
        .filter(|value| !value.is_empty())
        .unwrap_or(fallback);
    let start = text.len();
    text.push_str(replacement);
    placeholders.push(start..text.len());
    Some(())
}
