use super::*;

#[test]
fn enters_an_empty_attached_content_block_from_its_right_boundary() {
    let source = "#rect[]\n";
    let structure_end = "#rect[]".len();
    let empty_body_offset = structure_end - 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            empty_body_offset,
            Some(DocumentTargetContext {
                selected_start_offset: structure_end,
                selected_end_offset: structure_end,
                origin_start_offset: Some(structure_end),
                origin_end_offset: Some(structure_end),
                direction: DocumentTargetDirection::Left,
                intent: None,
            }),
        )
        .expect("left navigation target query should run")
        .expect("empty content should resolve as a text entry");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert!(target.placeholder_anchor);
    assert_eq!(target.range.start.offset, empty_body_offset);
    assert_eq!(target.range.end.offset, empty_body_offset);
}

#[test]
fn enters_an_empty_attached_content_block_after_selecting_it_vertically() {
    let source = "\n#rect[]\n";
    let structure_start = source.find("#rect[]").expect("fixture has rect");
    let structure_end = structure_start + "#rect[]".len();
    let empty_body_offset = structure_end - 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let selected = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_start,
            Some(DocumentTargetContext {
                selected_start_offset: 0,
                selected_end_offset: 0,
                origin_start_offset: Some(0),
                origin_end_offset: Some(0),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("down navigation target query should run")
        .expect("the structure should be selected first");

    assert_eq!(selected.kind, DocumentTargetKind::VisibleStructure);
    assert_eq!(selected.range.start.offset, structure_start);
    assert_eq!(selected.range.end.offset, structure_end);

    for direction in [
        DocumentTargetDirection::Right,
        DocumentTargetDirection::Down,
    ] {
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                structure_end,
                Some(DocumentTargetContext {
                    selected_start_offset: selected.range.start.offset,
                    selected_end_offset: selected.range.end.offset,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction,
                    intent: None,
                }),
            )
            .expect("structure entry target query should run")
            .expect("empty content should resolve as a text entry");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert!(target.placeholder_anchor);
        assert_eq!(target.range.start.offset, empty_body_offset);
        assert_eq!(target.range.end.offset, empty_body_offset);
    }
}
