use tylina_tinymist::{MemoryWorkspace, PageHit, TinymistSourceMapper};

const MAIN_FILE: &str = "/workspace/main.typ";

#[test]
fn maps_page_point_inside_repeated_text_back_to_the_clicked_source_instance() {
    let source = "#set page(margin: 20pt)\nAlpha repeat repeat omega.\n";
    let first_repeat_offset = source.find("repeat").expect("fixture has first repeat");
    let second_repeat_offset = source.rfind("repeat").expect("fixture has second repeat");

    assert_ne!(first_repeat_offset, second_repeat_offset);

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let point = snapshot
        .probe_point_for_source_offset(MAIN_FILE, first_repeat_offset + 2)
        .expect("source offset should have a rendered point");

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: point.page_index,
            x: point.x,
            y: point.y,
        })
        .expect("mapping request should run")
        .expect("rendered text point should map to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.line, 1);
    assert_eq!(resolved.end.line, 1);
    assert!(
        resolved.start.offset >= first_repeat_offset,
        "resolved start should be inside or after the first repeated word: {resolved:?}",
    );
    assert!(
        resolved.end.offset < second_repeat_offset,
        "resolved end must not drift to the second repeated word: {resolved:?}",
    );
}

#[test]
fn maps_source_offset_to_rendered_positions_with_tinymist_cursor_mapping() {
    let source = "#set page(margin: 20pt)\nAlpha repeat repeat omega.\n";
    let first_repeat_offset = source.find("repeat").expect("fixture has first repeat");
    let second_repeat_offset = source.rfind("repeat").expect("fixture has second repeat");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, first_repeat_offset + 2)
        .expect("source offset mapping should run");

    assert!(
        !positions.is_empty(),
        "source offset should map to at least one rendered position",
    );

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: positions[0].page_index,
            x: positions[0].x,
            y: positions[0].y,
        })
        .expect("reverse mapping should run")
        .expect("rendered point should resolve back to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        resolved.start.offset >= first_repeat_offset,
        "resolved start should stay on the first repeated word: {resolved:?}",
    );
    assert!(
        resolved.end.offset < second_repeat_offset,
        "resolved end must not drift to the second repeated word: {resolved:?}",
    );
}

#[test]
fn maps_heading_text_start_offset_to_rendered_position() {
    let source = "#set page(margin: 20pt)\n= Tylina\n\nBody text.\n";
    let heading_offset = source.find("Tylina").expect("fixture has heading text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, heading_offset)
        .expect("heading source offset mapping should run");

    assert!(
        !positions.is_empty(),
        "heading text start offset should map to a rendered caret position",
    );

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: positions[0].page_index,
            x: positions[0].x,
            y: positions[0].y,
        })
        .expect("reverse mapping should run")
        .expect("heading rendered point should resolve back to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        resolved.start.offset <= heading_offset && heading_offset <= resolved.end.offset,
        "resolved heading range should include the heading text start: {resolved:?}",
    );
}

#[test]
fn maps_inline_math_text_start_offset_to_rendered_position() {
    let source = "#set page(margin: 20pt)\nInline math $x + y$ continues.\n";
    let math_offset = source.find("x + y").expect("fixture has inline math text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, math_offset)
        .expect("inline math source offset mapping should run");

    assert!(
        !positions.is_empty(),
        "inline math text start offset should map to a rendered caret position",
    );

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: positions[0].page_index,
            x: positions[0].x,
            y: positions[0].y,
        })
        .expect("reverse mapping should run")
        .expect("inline math rendered point should resolve back to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        resolved.start.offset <= math_offset && math_offset <= resolved.end.offset,
        "resolved inline math range should include the math text start: {resolved:?}",
    );
}
