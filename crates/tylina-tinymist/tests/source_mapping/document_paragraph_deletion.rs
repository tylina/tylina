use super::*;

#[test]
fn resolves_backspace_after_a_paragraph_break_to_the_complete_break() {
    let source = "Alpha.\n\nBeta.\n";
    let caret = source.find("Beta").expect("fixture has second paragraph");
    let candidate = caret - 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            candidate,
            Some(deletion_context(caret)),
        )
        .expect("paragraph-break deletion query should run")
        .expect("paragraph break should resolve atomically");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(
        &source[target.range.start.offset..target.range.end.offset],
        "\n\n"
    );
}

#[test]
fn resolves_an_empty_document_paragraph_break_to_the_complete_break() {
    let source = "\n\n";
    let caret = source.len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            caret - 1,
            Some(deletion_context(caret)),
        )
        .expect("empty paragraph-break deletion query should run")
        .expect("empty document paragraph break should resolve atomically");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, 0);
    assert_eq!(target.range.end.offset, caret);
}

#[test]
fn resolves_backspace_inside_a_trailing_paragraph_break_to_the_caret() {
    let source = "Alpha.\n\n\n";
    let caret = source.len() - 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            caret - 1,
            Some(deletion_context(caret)),
        )
        .expect("trailing paragraph-break deletion query should run")
        .expect("paragraph break before the caret should resolve atomically");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(
        &source[target.range.start.offset..target.range.end.offset],
        "\n\n"
    );
    assert_eq!(target.range.end.offset, caret);
}

#[test]
fn resolves_one_slot_from_consecutive_paragraph_break_input() {
    for source in ["Alpha.\n\n\n\n", "Alpha.\n\n\n\nBeta."] {
        let caret = source.find("Beta").unwrap_or(source.len());
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                caret - 1,
                Some(deletion_context(caret)),
            )
            .expect("consecutive paragraph-break deletion query should run")
            .expect("one trailing paragraph slot should resolve");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(
            &source[target.range.start.offset..target.range.end.offset],
            "\n\n"
        );
        assert_eq!(target.range.end.offset, caret);
    }
}

fn deletion_context(caret: usize) -> DocumentTargetContext {
    DocumentTargetContext {
        selected_start_offset: caret,
        selected_end_offset: caret,
        origin_start_offset: None,
        origin_end_offset: None,
        direction: DocumentTargetDirection::Left,
        intent: Some(DocumentTargetIntent::Delete),
    }
}
