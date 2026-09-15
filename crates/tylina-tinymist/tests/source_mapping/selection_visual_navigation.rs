use super::*;

#[test]
fn first_line_formula_boundary_resolves_the_atomic_math_selection_target() {
    let source = "$x$";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let selected = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            0,
            Some(DocumentTargetContext {
                selected_start_offset: source.len(),
                selected_end_offset: source.len(),
                origin_start_offset: Some(source.len()),
                origin_end_offset: Some(source.len()),
                direction: DocumentTargetDirection::Up,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .expect("document target query should run")
        .expect("Shift+Up should resolve the formula on the first visual line");

    assert_eq!(selected.kind, DocumentTargetKind::VisibleStructure);
    assert_eq!(selected.range.start.offset, 0);
    assert_eq!(selected.range.end.offset, source.len());
}
