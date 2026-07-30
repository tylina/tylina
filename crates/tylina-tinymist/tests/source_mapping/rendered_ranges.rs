use super::*;
use tylina_tinymist::DocumentSelectAllScope;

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
            y: caret_hit_y(&positions[0]),
        })
        .expect("reverse mapping should run")
        .expect("inline math rendered point should resolve back to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        resolved.start.offset <= math_offset && math_offset <= resolved.end.offset,
        "resolved inline math range should include the math text start: {resolved:?}",
    );
}

#[test]
fn maps_click_inside_block_math_to_the_complete_equation_source_range() {
    let source = "#set page(margin: 20pt)\nBefore math.\n$ x^2 + y^2 = z^2 $\nAfter math.\n";
    let equation_start = source.find("$ x^2").expect("fixture has equation");
    let equation_end = source
        .find("\nAfter")
        .expect("fixture has closing equation");
    let click_offset = source.find("y^2").expect("fixture has clickable math text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let point = snapshot
        .probe_point_for_source_offset(MAIN_FILE, click_offset)
        .expect("block math source offset should have a rendered point");

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: point.page_index,
            x: point.x,
            y: point.y,
        })
        .expect("block math mapping request should run")
        .expect("rendered block math point should map to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        resolved.start.offset <= equation_start,
        "block math range should start at or before the equation body: {resolved:?}",
    );
    assert!(
        resolved.end.offset >= equation_end,
        "block math range should include the equation body end: {resolved:?}",
    );
    assert_eq!(
        &source[resolved.start.offset..resolved.end.offset],
        &source[equation_start..equation_end]
    );
}

#[test]
fn maps_block_math_source_range_endpoints_to_rendered_equation_edges() {
    let source = "#set page(margin: 20pt)\nBefore math.\n$ x^2 + y^2 = z^2 $\nAfter math.\n";
    let equation_start = source.find("x^2").expect("fixture has equation body");
    let equation_end = source
        .find(" $\nAfter")
        .expect("fixture has closing equation");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let start_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, equation_start)
        .expect("block math start source offset mapping should run");
    let end_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, equation_end)
        .expect("block math end source offset mapping should run");

    assert!(
        !start_positions.is_empty(),
        "block math range start should map to a rendered equation edge",
    );
    assert!(
        !end_positions.is_empty(),
        "block math range end should map to a rendered equation edge",
    );
    assert_eq!(start_positions[0].page_index, end_positions[0].page_index);
    assert!(
        start_positions[0].x < end_positions[0].x,
        "block math start/end should map to distinct horizontal equation edges: start={:?}, end={:?}",
        start_positions[0],
        end_positions[0],
    );
    assert!(start_positions[0].height > 0.0);
    assert!(end_positions[0].height > 0.0);
}

#[test]
fn maps_click_inside_shape_to_a_non_collapsed_source_range() {
    let source = "#set page(width: 200pt, height: 120pt, margin: 20pt)\n#rect(width: 40pt, height: 20pt)\nAfter.\n";
    let rect_offset = source.find("#rect").expect("fixture has rect call");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: 0,
            x: 40.0,
            y: 30.0,
        })
        .expect("shape mapping request should run")
        .expect("click inside rendered rect should map to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, rect_offset);
    assert_eq!(resolved.end.offset, source.find("\nAfter.").unwrap());
    assert_eq!(
        &source[resolved.start.offset..resolved.end.offset],
        "#rect(width: 40pt, height: 20pt)"
    );
}

#[test]
fn maps_non_text_source_range_endpoints_to_rendered_shape_edges() {
    let source = "#set page(width: 200pt, height: 120pt, margin: 20pt)\n#rect(width: 40pt, height: 20pt)\nAfter.\n";
    let rect_offset = source.find("#rect").expect("fixture has rect call");
    let rect_end_offset = source
        .find("\nAfter.")
        .expect("fixture has text after rect");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let start_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, rect_offset)
        .expect("shape start source offset mapping should run");
    let end_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, rect_end_offset)
        .expect("shape end source offset mapping should run");

    assert_eq!(start_positions.len(), 1);
    assert_eq!(end_positions.len(), 1);
    assert_eq!(start_positions[0].page_index, 0);
    assert_eq!(end_positions[0].page_index, 0);
    assert_eq!(start_positions[0].kind, RenderedPositionKind::Element);
    assert_eq!(end_positions[0].kind, RenderedPositionKind::Element);
    assert!(
        start_positions[0].x < end_positions[0].x,
        "shape start/end offsets should map to distinct horizontal edges: start={:?}, end={:?}",
        start_positions[0],
        end_positions[0],
    );
    assert_caret_height_close_to(start_positions[0].height, 20.0);
    assert_caret_height_close_to(end_positions[0].height, 20.0);
}

#[test]
fn suggests_selection_ladder_from_code_expression_caret_to_call_range() {
    let source = "A\n#rect(width: 40pt, height: 20pt)\nB\n";
    let rect_start = source.find("rect").expect("fixture has rect call");
    let expression_start = source.find("#rect").expect("fixture has rect expression");
    let rect_end = source.find("\nB").expect("fixture has text after rect");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, rect_start, rect_start)
        .expect("selection ladder request should run");

    assert!(
        ranges.iter().any(|range| {
            range.file_path == MAIN_FILE
                && range.start.offset == expression_start
                && rect_end <= range.end.offset
                && &source[range.start.offset..range.end.offset]
                    == "#rect(width: 40pt, height: 20pt)"
        }),
        "selection ladder should include the complete code expression range with #, not only the function call body or whole document: {ranges:?}",
    );
}

#[test]
fn raw_block_selection_starts_with_dedented_content_without_fences() {
    let source = "#box[\n  ```typ\n  let value = 1\n    value + 1\n  ```\n]\n";
    let caret = source.find("value = 1").expect("fixture has raw content");
    let content_start = source.find("let value").unwrap();
    let content_end = source.find("value + 1").unwrap() + "value + 1".len();
    let raw_start = source.find("```typ").unwrap();
    let raw_end = source.rfind("```").unwrap() + "```".len();

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, caret, caret)
        .expect("selection ladder request should run");
    let first = ranges
        .first()
        .expect("raw content should have a selection range");

    assert_eq!(first.start.offset, content_start);
    assert_eq!(first.end.offset, content_end);
    assert_eq!(
        &source[first.start.offset..first.end.offset],
        "let value = 1\n    value + 1",
    );
    assert_eq!(
        first.clipboard_text.as_deref(),
        Some("let value = 1\n  value + 1"),
    );
    assert_eq!(
        first.select_all_scope,
        Some(DocumentSelectAllScope::Content),
    );
    assert!(
        ranges.iter().any(|range| {
            range.start.offset == raw_start
                && range.end.offset == raw_end
                && range.clipboard_text.is_none()
                && range.select_all_scope == Some(DocumentSelectAllScope::Structure)
        }),
        "the structural ladder should still include the complete Raw node: {ranges:?}",
    );
}

#[test]
fn table_selection_ladder_exposes_an_explicit_structural_copy_scope() {
    let source = "Before\n\n#table(columns: 2, [项目], [状态], [Alpha], [Ready])\n\nAfter\n";
    let caret = source.find("Alpha").expect("fixture has table cell text");
    let table_start = source.find("#table").expect("fixture has table");
    let table_end = source.find("\n\nAfter").expect("fixture has table end");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, caret, caret)
        .expect("selection ladder request should run");
    let table = ranges
        .iter()
        .find(|range| {
            range.start.offset == table_start
                && range.end.offset == table_end
                && range.select_all_scope == Some(DocumentSelectAllScope::Structure)
        })
        .expect("selection ladder should include the provider-confirmed table");

    assert_eq!(
        table.clipboard_text.as_deref(),
        Some("项目\t状态\nAlpha\tReady"),
    );
    assert!(
        ranges
            .iter()
            .any(|range| range.end.offset - range.start.offset < table_end - table_start),
        "table selection should retain a smaller cell/content scope before the table: {ranges:?}",
    );
}
