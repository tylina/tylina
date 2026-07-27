use super::*;

#[test]
fn marks_a_rendered_text_boundary_that_can_be_reparsed_as_code_attachment() {
    let source = "#strong[A].\n";
    let caret = source.find('.').expect("fixture has punctuation") + 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            caret,
            Some(DocumentTargetContext {
                selected_start_offset: caret,
                selected_end_offset: caret,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Point),
            }),
        )
        .expect("point target query should run")
        .expect("rendered punctuation should resolve to a text caret");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, caret);
    assert!(target.text_input_planning);
}

#[test]
fn leaves_ordinary_markup_text_on_the_direct_input_path() {
    let source = "Plain text.\n";
    let caret = source.find('.').expect("fixture has punctuation") + 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            caret,
            Some(DocumentTargetContext {
                selected_start_offset: caret,
                selected_end_offset: caret,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Point),
            }),
        )
        .expect("point target query should run")
        .expect("ordinary markup should resolve to a text caret");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert!(!target.text_input_planning);
}
