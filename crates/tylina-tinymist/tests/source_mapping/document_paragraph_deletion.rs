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
fn resolves_delete_before_a_paragraph_break_to_the_complete_break() {
    let source = "Alpha.\n\nBeta.\n";
    let caret = source.find('\n').expect("fixture has a paragraph break");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            caret + 1,
            Some(deletion_context_for_direction(
                caret,
                DocumentTargetDirection::Right,
            )),
        )
        .expect("paragraph-break forward deletion query should run")
        .expect("paragraph break should resolve atomically from its leading boundary");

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

#[test]
fn resolves_one_forward_slot_from_consecutive_paragraph_break_input() {
    for source in ["Alpha.\n\n\n\n", "Alpha.\n\n\n\nBeta."] {
        let caret = source.find('\n').expect("fixture has paragraph slots");
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                caret + 1,
                Some(deletion_context_for_direction(
                    caret,
                    DocumentTargetDirection::Right,
                )),
            )
            .expect("consecutive forward deletion query should run")
            .expect("one leading paragraph slot should resolve");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, caret);
        assert_eq!(
            &source[target.range.start.offset..target.range.end.offset],
            "\n\n"
        );
    }
}

#[test]
fn resolves_crlf_paragraph_breaks_atomically_from_both_directions() {
    let source = "Alpha.\r\n\r\nBeta.\r\n";
    let break_start = source.find("\r\n").expect("fixture has a paragraph break");
    let break_end = source.find("Beta").expect("fixture has a second paragraph");
    let workspace =
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.to_owned());
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (caret, candidate, direction) in [
        (break_end, break_end - 1, DocumentTargetDirection::Left),
        (break_start, break_start + 1, DocumentTargetDirection::Right),
    ] {
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                candidate,
                Some(deletion_context_for_direction(caret, direction)),
            )
            .expect("CRLF paragraph-break deletion query should run")
            .expect("CRLF paragraph break should resolve atomically");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, break_start);
        assert_eq!(target.range.end.offset, break_end);
    }
}

fn deletion_context(caret: usize) -> DocumentTargetContext {
    deletion_context_for_direction(caret, DocumentTargetDirection::Left)
}

fn deletion_context_for_direction(
    caret: usize,
    direction: DocumentTargetDirection,
) -> DocumentTargetContext {
    DocumentTargetContext {
        selected_start_offset: caret,
        selected_end_offset: caret,
        origin_start_offset: None,
        origin_end_offset: None,
        direction,
        intent: Some(DocumentTargetIntent::Delete),
    }
}
