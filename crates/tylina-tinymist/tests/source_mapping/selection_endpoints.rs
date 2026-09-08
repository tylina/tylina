use super::*;

#[test]
fn preserves_exact_heading_text_endpoint_during_reverse_selection() {
    let source = "== Heading text\n\n#quote[Quote text]\n";
    let endpoint = source.find("Heading text").unwrap();
    let anchor = source.find("Quote text").unwrap() + "Quote".len();
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .unwrap();
    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            endpoint,
            Some(DocumentTargetContext {
                selected_start_offset: anchor,
                selected_end_offset: anchor,
                origin_start_offset: Some(anchor),
                origin_end_offset: Some(anchor),
                direction: DocumentTargetDirection::Left,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .unwrap()
        .unwrap();
    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, endpoint);
    assert_eq!(target.range.end.offset, endpoint);
}

#[test]
fn preserves_exact_heading_text_endpoint_during_forward_selection() {
    let source = "Before\n\n== Heading text\n";
    let endpoint = source.find("Heading text").unwrap() + "Heading text".len();
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .unwrap();
    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            endpoint,
            Some(DocumentTargetContext {
                selected_start_offset: 2,
                selected_end_offset: 2,
                origin_start_offset: Some(2),
                origin_end_offset: Some(2),
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .unwrap()
        .unwrap();
    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, endpoint);
    assert_eq!(target.range.end.offset, endpoint);
}
