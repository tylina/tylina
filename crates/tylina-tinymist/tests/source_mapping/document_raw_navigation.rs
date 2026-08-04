use super::*;

#[test]
fn horizontal_navigation_crosses_indented_block_raw_lines() {
    let source =
        "#block[\n  ```http\n  POST /v1/messages\n  {\n    \"model\": \"claude\"\n  }\n  ```\n]\n";
    let first_line_end = source
        .find("POST /v1/messages")
        .map(|offset| offset + "POST /v1/messages".len())
        .expect("fixture has first raw line");
    let second_line_start = source.find('{').expect("fixture has second raw line");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let right = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            first_line_end + 1,
            Some(DocumentTargetContext {
                selected_start_offset: first_line_end,
                selected_end_offset: first_line_end,
                origin_start_offset: Some(first_line_end),
                origin_end_offset: Some(first_line_end),
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("Right raw line crossing query should run")
        .expect("Right must reach the next raw line");
    assert_eq!(right.kind, DocumentTargetKind::Text);
    assert_eq!(right.range.start.offset, second_line_start);

    let left = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            second_line_start - 1,
            Some(DocumentTargetContext {
                selected_start_offset: second_line_start,
                selected_end_offset: second_line_start,
                origin_start_offset: Some(second_line_start),
                origin_end_offset: Some(second_line_start),
                direction: DocumentTargetDirection::Left,
                intent: None,
            }),
        )
        .expect("Left raw line crossing query should run")
        .expect("Left must return to the previous raw line");
    assert_eq!(left.kind, DocumentTargetKind::Text);
    assert_eq!(left.range.start.offset, first_line_end);
}

#[test]
fn horizontal_navigation_exits_the_final_block_raw_line_after_the_fence() {
    let source =
        "#block[\n  ```http\n  POST /v1/messages\n  {\n    \"model\": \"claude\"\n  }\n  ```\n]\n";
    let final_line_end = source.rfind('}').expect("fixture has final raw line") + 1;
    let closing_delimiter_end = source.rfind("```").expect("fixture has closing fence") + 3;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            final_line_end + 1,
            Some(DocumentTargetContext {
                selected_start_offset: final_line_end,
                selected_end_offset: final_line_end,
                origin_start_offset: Some(final_line_end),
                origin_end_offset: Some(final_line_end),
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("final raw line exit query should run")
        .expect("Right must cross the closing raw fence");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert!(target.placeholder_anchor);
    assert_eq!(target.range.start.offset, closing_delimiter_end);
}
