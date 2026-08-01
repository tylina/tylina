use super::*;
use crate::{DocumentNodeMovePosition, SourceCommandPlan};

const FILE_PATH: &str = "/workspace/main.typ";
const SOURCE_REVISION: usize = 7;

#[test]
fn keeps_an_attached_label_owned_by_its_heading_node() {
    let source = "=== Topics <topics>\n\nBody";
    let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();

    assert_eq!(
        nodes.iter().map(|node| node.kind).collect::<Vec<_>>(),
        vec![DocumentNodeKind::Heading, DocumentNodeKind::Paragraph]
    );
    assert_eq!(
        &source[nodes[0].range.start.offset..nodes[0].range.end.offset],
        "=== Topics <topics>"
    );
}

#[test]
fn duplicates_a_labeled_heading_without_cloning_the_label_definition() {
    let source = "=== Topics <topics>\n\nBody";
    let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
    let plan = prepare_document_node_duplicate(source, FILE_PATH, SOURCE_REVISION, &nodes[0].id)
        .unwrap()
        .unwrap();
    let duplicated = apply_plan(source, &plan);

    assert_eq!(duplicated, "=== Topics <topics>\n\n=== Topics\n\nBody");
    assert_eq!(
        &duplicated[plan.selection_start_offset..plan.selection_end_offset],
        "=== Topics"
    );
}

#[test]
fn duplicate_keeps_label_values_and_references_but_omits_attached_definitions() {
    let source = "#link(<destination>)[See @destination] <link-object>\n\nBody";
    let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
    let plan = prepare_document_node_duplicate(source, FILE_PATH, SOURCE_REVISION, &nodes[0].id)
        .unwrap()
        .unwrap();

    assert_eq!(
        apply_plan(source, &plan),
        "#link(<destination>)[See @destination] <link-object>\n\n#link(<destination>)[See @destination]\n\nBody"
    );
}

#[test]
fn duplicate_omits_a_label_attached_to_plain_text() {
    let source = "Paragraph <paragraph>\n\nBody";
    let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
    let plan = prepare_document_node_duplicate(source, FILE_PATH, SOURCE_REVISION, &nodes[0].id)
        .unwrap()
        .unwrap();

    assert_eq!(
        apply_plan(source, &plan),
        "Paragraph <paragraph>\n\nParagraph\n\nBody"
    );
}

#[test]
fn moving_a_labeled_node_keeps_its_label_attached() {
    let source = "=== Topics <topics>\n\nBody";
    let nodes = document_nodes(source, FILE_PATH, SOURCE_REVISION).unwrap();
    let plan = prepare_document_node_move(
        source,
        FILE_PATH,
        SOURCE_REVISION,
        &nodes[0].id,
        &nodes[1].id,
        DocumentNodeMovePosition::After,
    )
    .unwrap()
    .unwrap();
    let moved = apply_plan(source, &plan);

    assert_eq!(moved, "Body\n\n=== Topics <topics>");
    assert_eq!(
        &moved[plan.selection_start_offset..plan.selection_end_offset],
        "=== Topics <topics>"
    );
}

fn apply_plan(source: &str, plan: &SourceCommandPlan) -> String {
    let mut output = source.to_owned();
    let mut edits = plan.edits.clone();
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.start_offset));
    for edit in edits {
        output.replace_range(edit.start_offset..edit.end_offset, &edit.replacement);
    }
    output
}
