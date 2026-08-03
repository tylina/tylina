use super::*;
use tylina_tinymist::DocumentSelectAllScope;

#[test]
fn maps_an_outline_heading_to_its_generated_and_body_pages() {
    let source = "#set page(width: 420pt, height: 300pt, margin: 24pt)\n#outline()\n#pagebreak()\n= First\n#pagebreak()\n= Final\n";
    let heading_start = source.find("Final").expect("fixture has final heading");
    let heading_end = heading_start + "Final".len();

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, heading_start, heading_end)
        .expect("heading range mapping should run");
    let mapped_pages = boxes
        .iter()
        .map(|selection_box| selection_box.page_index)
        .collect::<Vec<_>>();

    assert!(
        mapped_pages.contains(&0),
        "outline should render the heading on the generated first page: {mapped_pages:?}",
    );
    assert!(
        mapped_pages.contains(&2),
        "the same heading should map to its authored body page: {mapped_pages:?}",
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
fn selection_ladder_skips_parser_shells_between_content_and_its_call() {
    let source = "Before.\n\n#block(\n  width: 100%,\n  inset: 12pt,\n  radius: 6pt,\n  fill: rgb(\"#f3f4f6\"),\n)[\n  *关键词：* 简洁、清晰、可持续\n\n  每天推进一点点，让零散的想法逐渐变成完整的作品。\n]\n\nAfter.\n";
    let body_start = source.find(")[\n").expect("fixture has block opening") + 2;
    let body_end = source
        .find("\n]\n\nAfter")
        .expect("fixture has block body end")
        + 1;
    let call_start = source.find("#block").expect("fixture has block call");
    let call_end = source.find("\n\nAfter").expect("fixture has call end");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, body_start, body_end)
        .expect("selection ladder request should run");
    let offsets = ranges
        .iter()
        .map(|range| (range.start.offset, range.end.offset))
        .collect::<Vec<_>>();

    assert_eq!(
        offsets,
        vec![(call_start, call_end), (0, source.len())],
        "content should expand to its complete semantic owner and then the file, without delimiter-only ContentBlock or Args shells: {ranges:?}",
    );
}

#[test]
fn selection_ladder_expands_plain_text_through_paragraph_and_content_slot() {
    let source = "Before.\n\n#block(\n  width: 100%,\n  inset: 12pt,\n)[\n  *关键词：* 简洁、清晰、可持续\n\n  每天推进一点点，让零散的想法逐渐变成完整的作品。\n]\n\nAfter.\n";
    let caret = source
        .find("清晰")
        .expect("fixture has first paragraph text");
    let paragraph_start = source.find(")[\n").expect("fixture has content opening") + 2;
    let paragraph_end = source
        .find("\n\n  每天")
        .expect("fixture has paragraph end");
    let content_end = source
        .find("\n]\n\nAfter")
        .expect("fixture has content end")
        + 1;
    let call_start = source.find("#block").expect("fixture has block call");
    let call_end = source.find("\n\nAfter").expect("fixture has call end");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, caret, caret)
        .expect("selection ladder request should run");
    let offsets = ranges
        .iter()
        .map(|range| (range.start.offset, range.end.offset))
        .collect::<Vec<_>>();

    assert_eq!(
        offsets,
        vec![
            (paragraph_start, paragraph_end),
            (paragraph_start, content_end),
            (call_start, call_end),
            (0, source.len()),
        ],
        "plain text should expand through visible semantic scopes, not lexer fragments or delimiter shells: {ranges:?}",
    );
}

#[test]
fn selection_ladder_keeps_inline_markup_delimiters_atomic() {
    let source = "#block[\n  *Keyword:* concise.\n\n  Second paragraph.\n]\n";
    let caret = source.find("Keyword").expect("fixture has strong text") + 2;
    let strong_start = source.find("*Keyword").expect("fixture has strong opening");
    let strong_end = source.find(":*").expect("fixture has strong closing") + 2;
    let paragraph_start = source.find("[\n").expect("fixture has content opening") + 1;
    let paragraph_end = source
        .find("\n\n  Second")
        .expect("fixture has paragraph end");
    let content_end = source.find("\n]\n").expect("fixture has content end") + 1;
    let call_end = source.find("\n]\n").expect("fixture has call end") + 2;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, caret, caret)
        .expect("selection ladder request should run");
    let offsets = ranges
        .iter()
        .map(|range| (range.start.offset, range.end.offset))
        .collect::<Vec<_>>();

    assert_eq!(
        offsets,
        vec![
            (strong_start, strong_end),
            (paragraph_start, paragraph_end),
            (paragraph_start, content_end),
            (0, call_end),
            (0, source.len()),
        ],
        "inline content without its delimiters must not become an independent ladder level: {ranges:?}",
    );
}

#[test]
fn selection_ladder_keeps_emphasis_delimiters_atomic() {
    let source = "Before _emphasis_ after.\n";
    let caret = source.find("emphasis").expect("fixture has emphasis text") + 2;
    let emphasis_start = source
        .find("_emphasis")
        .expect("fixture has emphasis opening");
    let emphasis_end = emphasis_start + "_emphasis_".len();

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, caret, caret)
        .expect("selection ladder request should run");
    let offsets = ranges
        .iter()
        .map(|range| (range.start.offset, range.end.offset))
        .collect::<Vec<_>>();

    assert_eq!(
        offsets,
        vec![(emphasis_start, emphasis_end), (0, source.len()),],
        "emphasis content without its underscores must not become an independent ladder level: {ranges:?}",
    );
}

#[test]
fn heading_selection_ladder_keeps_the_attached_label_with_its_owner() {
    let source = "=== Topics <topics>\nBody\n";
    let caret = source.find("Topics").unwrap() + 2;
    let heading_end = source.find('\n').unwrap();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, caret, caret)
        .expect("selection ladder request should run");

    assert!(
        ranges
            .iter()
            .any(|range| { range.start.offset == 0 && range.end.offset == heading_end }),
        "selection ladder should include the complete labeled heading: {ranges:?}"
    );
    assert!(
        !ranges
            .iter()
            .any(|range| { range.start.offset == 0 && range.end.offset < heading_end }),
        "selection ladder must not expose an unlabeled partial heading: {ranges:?}"
    );
}

#[test]
fn heading_selection_ladder_does_not_expose_its_label_as_a_detached_step() {
    let source = "=== Topics <topics>\nBody\n";
    let label_start = source.find("<topics>").expect("fixture has a label");
    let label_end = label_start + "<topics>".len();
    let heading_end = source.find('\n').expect("fixture has a heading");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, label_start + 2, label_start + 2)
        .expect("selection ladder request should run");

    assert!(
        ranges
            .iter()
            .any(|range| { range.start.offset == 0 && range.end.offset == heading_end })
    );
    assert!(
        !ranges
            .iter()
            .any(|range| { range.start.offset == label_start && range.end.offset == label_end })
    );
    assert_eq!(
        ranges
            .iter()
            .map(|range| (range.start.offset, range.end.offset))
            .collect::<Vec<_>>(),
        vec![(0, heading_end), (0, source.len())],
        "a heading label should expand through its attached heading and file only: {ranges:?}",
    );
}

#[test]
fn paragraph_selection_ladder_keeps_its_label_with_the_text_owner() {
    let source = "Paragraph <paragraph>\nNext\n";
    let label_start = source.find("<paragraph>").expect("fixture has a label");
    let label_end = label_start + "<paragraph>".len();
    let paragraph_end = source.find('\n').expect("fixture has a paragraph");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, label_start + 2, label_start + 2)
        .expect("selection ladder request should run");

    assert!(
        ranges
            .iter()
            .any(|range| { range.start.offset == 0 && range.end.offset == paragraph_end })
    );
    assert!(
        !ranges
            .iter()
            .any(|range| { range.start.offset == label_start && range.end.offset == label_end })
    );
}

#[test]
fn selection_ladder_keeps_a_code_label_value_as_an_independent_expression() {
    let source = "= Destination <destination>\n\n#link(<destination>)[Text]\n";
    let label_start = source
        .rfind("<destination>")
        .expect("fixture has a label value");
    let label_end = label_start + "<destination>".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, label_start + 2, label_start + 2)
        .expect("selection ladder request should run");

    assert!(
        ranges
            .iter()
            .any(|range| { range.start.offset == label_start && range.end.offset == label_end })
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

#[test]
fn maps_table_cell_text_point_to_cell_text_instead_of_the_complete_table() {
    let source = "#set page(width: 260pt, height: 160pt, margin: 16pt)\n#table(columns: 2, [copy-test], [copy-text])\n";
    let cell_start = source.find("copy-test").expect("fixture has first cell");
    let cell_end = cell_start + "copy-test".len();
    let table_start = source.find("#table").expect("fixture has table");
    let table_end = source.trim_end().len();
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .expect("table fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, cell_start + 1)
        .expect("table cell source offset should map to rendered text");
    let position = positions
        .iter()
        .find(|position| position.kind == RenderedPositionKind::Text)
        .expect("table cell should expose a text caret position");
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: position.page_index,
            x: position.x,
            y: caret_hit_y(position),
        })
        .expect("table cell reverse mapping should run")
        .expect("table cell rendered text should resolve to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        cell_start <= resolved.start.offset && resolved.end.offset <= cell_end,
        "table cell text must win over the enclosing table target: {resolved:?}",
    );
    assert_ne!(
        (resolved.start.offset, resolved.end.offset),
        (table_start, table_end),
    );
}

#[test]
fn copy_offers_the_complete_table_for_a_cross_cell_source_fragment() {
    let source = "Before\n\n#table(columns: 2, [test], [text])\n\nAfter\n";
    let selection_start = source.find("test").expect("fixture has first cell text");
    let selection_end = source.rfind("text").expect("fixture has second cell text") + 4;
    let table_start = source.find("#table").expect("fixture has table call");
    let table_end = source.find("\n\nAfter").expect("fixture has table end");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let candidate = snapshot
        .standalone_copy_candidate_for_source_range(MAIN_FILE, selection_start, selection_end)
        .expect("copy candidate request should run")
        .expect("cross-cell fragment should have a complete structural candidate");

    assert_eq!(candidate.file_path, MAIN_FILE);
    assert_eq!(candidate.start.offset, table_start);
    assert_eq!(candidate.end.offset, table_end);
    assert_eq!(
        &source[candidate.start.offset..candidate.end.offset],
        "#table(columns: 2, [test], [text])",
    );
}

#[test]
fn copy_keeps_complete_siblings_while_closing_a_partially_selected_quote() {
    let source = "== 随手记\n\n#quote(block: true)[\n  好的内容\n]\n\nAfter\n";
    let selection_start = source.find("== 随手记").expect("fixture has heading");
    let selection_end = source.find("好的内").expect("fixture has quote text") + "好的内".len();
    let quote_end = source.find("\n]\n\nAfter").expect("fixture has quote end") + 2;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let candidate = snapshot
        .standalone_copy_candidate_for_source_range(MAIN_FILE, selection_start, selection_end)
        .expect("copy candidate request should run")
        .expect("partial quote should have a complete structural candidate");

    assert_eq!(candidate.start.offset, selection_start);
    assert_eq!(candidate.end.offset, quote_end);
    assert_eq!(
        &source[candidate.start.offset..candidate.end.offset],
        "== 随手记\n\n#quote(block: true)[\n  好的内容\n]",
    );
}

#[test]
fn copy_closes_both_boundary_structures_across_heading_and_quote() {
    let source = "== 随手记\n\n#quote(block: true)[\n  好的内容\n]\n\nAfter\n";
    let selection_start = source.find("随手记").expect("fixture has heading text");
    let selection_end = source.find("好的内").expect("fixture has quote text") + "好的内".len();
    let heading_start = source.find("== 随手记").expect("fixture has heading");
    let quote_end = source.find("\n]\n\nAfter").expect("fixture has quote end") + 2;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let candidate = snapshot
        .standalone_copy_candidate_for_source_range(MAIN_FILE, selection_start, selection_end)
        .expect("copy candidate request should run")
        .expect("both partial boundaries should have a complete candidate");

    assert_eq!(candidate.start.offset, heading_start);
    assert_eq!(candidate.end.offset, quote_end);
}

#[test]
fn copy_keeps_the_label_on_a_completed_boundary_structure() {
    let source = "#quote[Quoted content]\n\n=== Topics <topics>\n\nAfter\n";
    let selection_start = source.find("Quoted").expect("fixture has quote text");
    let selection_end = source.find("Topics").expect("fixture has heading text") + 3;
    let label_end = source
        .find("\n\nAfter")
        .expect("fixture has text after heading");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let candidate = snapshot
        .standalone_copy_candidate_for_source_range(MAIN_FILE, selection_start, selection_end)
        .expect("copy candidate request should run")
        .expect("partial boundary structures should have a complete candidate");

    assert_eq!(candidate.start.offset, 0);
    assert_eq!(candidate.end.offset, label_end);
    assert!(
        source[candidate.start.offset..candidate.end.offset].ends_with("<topics>"),
        "complete copy candidate must retain the heading label"
    );
}

#[test]
fn copy_does_not_offer_a_structure_when_the_exact_fragment_is_standalone() {
    let source = "Before\n\n#table(columns: 2, [test], [text])\n\nAfter\n";
    let selection_start = source.find("test").expect("fixture has cell text");
    let selection_end = selection_start + 4;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let candidate = snapshot
        .standalone_copy_candidate_for_source_range(MAIN_FILE, selection_start, selection_end)
        .expect("copy candidate request should run");

    assert_eq!(candidate, None);
}

#[test]
fn copy_offers_the_outer_markup_call_for_a_nested_code_expression() {
    let source = "Before\n\n#rect(fill: rgb(\"#ff0000\"), width: 20pt, height: 10pt)\n\nAfter\n";
    let selection_start = source.find("rgb(").expect("fixture has nested RGB call");
    let selection_end = source.find("), width").expect("fixture has RGB call end") + 1;
    let rect_start = source.find("#rect").expect("fixture has rect call");
    let rect_end = source.find("\n\nAfter").expect("fixture has rect end");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let candidate = snapshot
        .standalone_copy_candidate_for_source_range(MAIN_FILE, selection_start, selection_end)
        .expect("copy candidate request should run")
        .expect("nested code should have a standalone outer markup call");

    assert_eq!(candidate.start.offset, rect_start);
    assert_eq!(candidate.end.offset, rect_end);
}

#[test]
fn copy_offers_the_complete_equation_for_an_inner_math_fragment() {
    let source = "Before $x + y$ after.\n";
    let selection_start = source.find("x + y").expect("fixture has math body");
    let selection_end = selection_start + "x + y".len();
    let equation_start = source.find('$').expect("fixture has equation start");
    let equation_end = source.rfind('$').expect("fixture has equation end") + 1;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let candidate = snapshot
        .standalone_copy_candidate_for_source_range(MAIN_FILE, selection_start, selection_end)
        .expect("copy candidate request should run")
        .expect("inner math should have a standalone complete equation");

    assert_eq!(candidate.start.offset, equation_start);
    assert_eq!(candidate.end.offset, equation_end);
}
