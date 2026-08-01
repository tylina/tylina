use super::*;
use tylina_tinymist::DocumentNodeKind;

#[test]
fn compiled_nodes_keep_labels_on_semantic_figures_and_tables() {
    let source = "#figure(rect(width: 20pt, height: 10pt), caption: [Caption]) <fig:demo>\n\n#table(columns: 1, [Cell]) <table:demo>\n\nAfter\n";
    let figure_end = source.find("\n\n#table").expect("fixture has a figure");
    let table_start = source.find("#table").expect("fixture has a table");
    let table_end = source
        .find("\n\nAfter")
        .expect("fixture has text after the table");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let nodes = snapshot
        .document_nodes_for_file(MAIN_FILE, 4)
        .expect("compiled Document Nodes should resolve");
    let figure = nodes
        .iter()
        .find(|node| node.kind == DocumentNodeKind::Figure)
        .expect("figure should remain a root semantic node");
    let table = nodes
        .iter()
        .find(|node| node.kind == DocumentNodeKind::Table)
        .expect("table should remain a root semantic node");

    assert_eq!(figure.range.start.offset, 0);
    assert_eq!(figure.range.end.offset, figure_end);
    assert_eq!(table.range.start.offset, table_start);
    assert_eq!(table.range.end.offset, table_end);
    assert!(figure.movable && figure.duplicable);
    assert!(table.movable && table.duplicable);
}

#[test]
fn consecutive_labels_share_the_same_structural_owner() {
    let source = "= Heading <first> <second>\nAfter\n";
    let heading_end = source.find('\n').expect("fixture has a heading");
    let second_label = source.find("second").expect("fixture has a second label");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, second_label)
        .expect("label target query should run")
        .expect("second label should retain the heading owner");

    assert_eq!(target.range.start.offset, 0);
    assert_eq!(target.range.end.offset, heading_end);
}

#[test]
fn a_new_label_after_an_existing_label_attaches_to_the_same_owner() {
    let source = "=== Topics <first>\nAfter\n";
    let heading_end = source.find('\n').expect("fixture has a heading");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .label_attach_target_for_source_offset(MAIN_FILE, heading_end)
        .expect("label attach target query should run")
        .expect("an existing label should not detach the heading tail");

    assert_eq!(target.range.start.offset, 0);
    assert_eq!(target.range.end.offset, heading_end);
}
