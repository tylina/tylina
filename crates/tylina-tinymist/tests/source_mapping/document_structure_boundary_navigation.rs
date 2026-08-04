use super::*;

#[test]
fn selected_leaf_structure_continues_through_its_directional_boundary() {
    let source = "trend: [#sym.arrow.t 5x YoY]\n";
    let structure_start = source.find("#sym.arrow.t").expect("fixture has symbol");
    let structure_end = structure_start + "#sym.arrow.t".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_start,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_end,
                origin_start_offset: Some(structure_end + 1),
                origin_end_offset: Some(structure_end + 1),
                direction: DocumentTargetDirection::Left,
                intent: None,
            }),
        )
        .expect("selected structure boundary query should run")
        .expect("Left must continue through a selected leaf structure");

    assert_eq!(
        target.kind,
        DocumentTargetKind::VisibleStructure,
        "unexpected target: {target:#?}",
    );
    assert_eq!(target.range.start.offset, structure_start);
    assert_eq!(target.range.end.offset, structure_end);
}

#[test]
fn selected_leaf_structure_continues_through_its_right_boundary() {
    let source = "trend: [#sym.arrow.t 5x YoY]\n";
    let structure_start = source.find("#sym.arrow.t").expect("fixture has symbol");
    let structure_end = structure_start + "#sym.arrow.t".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_end,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_end,
                origin_start_offset: Some(structure_start.saturating_sub(1)),
                origin_end_offset: Some(structure_start.saturating_sub(1)),
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("selected structure boundary query should run")
        .expect("Right must continue through a selected leaf structure");

    assert_eq!(
        target.kind,
        DocumentTargetKind::VisibleStructure,
        "unexpected target: {target:#?}",
    );
    assert_eq!(target.range.start.offset, structure_start);
    assert_eq!(target.range.end.offset, structure_end);
}

#[test]
fn vertical_exit_from_selected_structure_skips_unrendered_spacing() {
    let source = "#box[Previous]\n\n#box[Current]\n";
    let current_start = source.rfind("#box").expect("fixture has current box");
    let current_end = source.len() - 1;
    let current_body = source.find("Current").expect("fixture has current body");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            current_start - 1,
            Some(DocumentTargetContext {
                selected_start_offset: current_start,
                selected_end_offset: current_end,
                origin_start_offset: Some(current_body),
                origin_end_offset: Some(current_body),
                direction: DocumentTargetDirection::Up,
                intent: None,
            }),
        )
        .expect("selected structure exit query should run")
        .expect("Up must resolve the previous semantic target");

    assert!(
        !target.placeholder_anchor,
        "selected structure exit must not stop on spacing that needs a preview anchor: {target:#?}",
    );
    assert!(
        target.range.end.offset <= current_start,
        "selected structure exit must advance beyond the current structure: {target:#?}",
    );
}

#[test]
fn downward_exit_from_selected_structure_skips_unrendered_spacing() {
    let source = "#box[Previous]\n\n#box[Current]\n";
    let previous_end = source.find('\n').expect("fixture has spacing");
    let previous_body = source.find("Previous").expect("fixture has previous body");
    let current_start = source.rfind("#box").expect("fixture has current box");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            previous_end,
            Some(DocumentTargetContext {
                selected_start_offset: 0,
                selected_end_offset: previous_end,
                origin_start_offset: Some(previous_body),
                origin_end_offset: Some(previous_body),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("selected structure exit query should run")
        .expect("Down must resolve the next semantic target");

    assert!(
        !target.placeholder_anchor,
        "selected structure exit must not stop on spacing that needs a preview anchor: {target:#?}",
    );
    assert!(
        current_start <= target.range.start.offset,
        "selected structure exit must advance beyond the current structure: {target:#?}",
    );
}

#[test]
fn vertical_caret_exit_from_structure_skips_its_source_delimiter_line() {
    let source = "#box[Previous]\n#box[Current]\n";
    let previous_end = source.find('\n').expect("fixture has structure boundary");
    let previous_body_end = source.find("Previous").expect("fixture has body") + "Previous".len();
    let current_start = source.rfind("#box").expect("fixture has current box");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            previous_end,
            Some(DocumentTargetContext {
                selected_start_offset: previous_body_end,
                selected_end_offset: previous_body_end,
                origin_start_offset: Some(previous_body_end),
                origin_end_offset: Some(previous_body_end),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("structure caret exit query should run")
        .expect("Down must resolve the next semantic target");

    assert!(
        !target.placeholder_anchor,
        "a structural delimiter line is not an editable blank paragraph: {target:#?}",
    );
    assert!(
        current_start <= target.range.start.offset,
        "Down must advance to the next structure: {target:#?}",
    );
}

#[test]
fn horizontal_caret_exit_from_heading_skips_unrendered_inter_structure_spacing() {
    let source = "== Heading\n\n#box[Current]\n";
    let heading_end = source.find('\n').expect("fixture has heading boundary");
    let blank_line = heading_end + 1;
    let current_start = source.find("#box").expect("fixture has current box");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line,
            Some(DocumentTargetContext {
                selected_start_offset: heading_end,
                selected_end_offset: heading_end,
                origin_start_offset: Some(heading_end),
                origin_end_offset: Some(heading_end),
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("heading exit query should run")
        .expect("Right must resolve the next semantic target");

    assert!(
        !target.placeholder_anchor,
        "inter-structure spacing is not a rendered text row: {target:#?}",
    );
    assert!(
        current_start <= target.range.start.offset,
        "Right must advance to the next structure: {target:#?}",
    );
}
