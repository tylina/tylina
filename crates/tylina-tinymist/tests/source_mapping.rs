use std::{
    fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

use tylina_tinymist::{
    DocumentTargetContext, DocumentTargetDirection, DocumentTargetIntent, MemoryWorkspace, PageHit,
    PagePoint, RenderedPositionKind, TinymistSourceMapper, TinymistSourceSession,
};

const MAIN_FILE: &str = "/workspace/main.typ";
const GREEN_SVG: &[u8] = br##"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#00ff00"/></svg>"##;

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
    assert_eq!(positions[0].kind, RenderedPositionKind::Text);

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: positions[0].page_index,
            x: positions[0].x,
            y: caret_hit_y(&positions[0]),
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
fn maps_caret_offsets_to_text_glyph_edges() {
    let source = "#set page(margin: 20pt)\n#set text(size: 16pt)\nAlpha.\n";
    let alpha_start = source.find("Alpha").expect("fixture has text");
    let alpha_end = alpha_start + "Alpha".len();
    let first_character_end = alpha_start + "A".len();

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let first_character_box = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, alpha_start, first_character_end)
        .expect("first character source range should map to a rendered selection box")
        .into_iter()
        .next()
        .expect("first character should produce a rendered selection box");
    let alpha_box = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, alpha_start, alpha_end)
        .expect("word source range should map to a rendered selection box")
        .into_iter()
        .next()
        .expect("word should produce a rendered selection box");
    let before_first = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, alpha_start)
        .expect("word start source offset should map to rendered positions");
    let after_word = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, alpha_end)
        .expect("word end source offset should map to rendered positions");

    assert!(
        (before_first[0].x - first_character_box.x).abs() < 0.5,
        "caret before first glyph should sit on the glyph left edge, not inside it: position={:?}, box={:?}",
        before_first[0],
        first_character_box,
    );
    assert!(
        (after_word[0].x - (alpha_box.x + alpha_box.width)).abs() < 0.5,
        "caret after the word should sit on the word right edge, not inside the last glyph: position={:?}, box={:?}",
        after_word[0],
        alpha_box,
    );
}

#[test]
fn maps_text_selection_boxes_to_the_same_vertical_metrics_as_caret() {
    let source = "#set page(width: 360pt, height: 220pt, margin: 20pt)\n#set text(size: 24pt)\n中文 English.\n";
    let chinese_start = source.find("中文").expect("fixture has Chinese text");
    let first_chinese_end = chinese_start + "中".len();

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let caret_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, chinese_start)
        .expect("Chinese caret source offset should map to rendered positions");
    let selection_box = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, chinese_start, first_chinese_end)
        .expect("Chinese source range should map to a rendered selection box")
        .into_iter()
        .next()
        .expect("Chinese source range should produce a selection box");

    assert!(
        !caret_positions.is_empty(),
        "Chinese caret should map to a rendered position",
    );
    assert!(
        (selection_box.height - caret_positions[0].height).abs() < 0.5,
        "selection box height should match caret text height: position={:?}, box={:?}",
        caret_positions[0],
        selection_box,
    );
    assert!(
        (selection_box.y - caret_positions[0].y).abs() < 0.5,
        "selection box bottom should match caret bottom so highlight covers the full text height: position={:?}, box={:?}",
        caret_positions[0],
        selection_box,
    );
}

#[test]
fn maps_entered_line_start_to_a_visible_caret() {
    let source = "#set page(margin: 20pt)\nAlpha\nBeta\n";
    let beta_start = source.find("Beta").expect("fixture has second line");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let beta_box = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, beta_start, beta_start + "B".len())
        .expect("second line first glyph should map to a rendered selection box")
        .into_iter()
        .next()
        .expect("second line first glyph should produce a selection box");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, beta_start)
        .expect("second line start source offset should map to rendered positions");

    assert!(
        !positions.is_empty(),
        "Enter-created line start should keep a visible caret",
    );
    assert!(
        (positions[0].x - beta_box.x).abs() < 0.5,
        "caret at an Enter-created line start should sit on the next line left edge: position={:?}, box={:?}",
        positions[0],
        beta_box,
    );
}

#[test]
fn does_not_guess_a_visible_caret_for_an_empty_entered_line() {
    let source = "#set page(margin: 20pt)\nAlpha\n\nBeta\n";
    let empty_line_offset = source.find("\n\n").expect("fixture has an empty line") + 1;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, empty_line_offset)
        .expect("empty Enter-created line source offset mapping should run");

    assert!(
        positions.is_empty(),
        "empty lines have no rendered text span; Document mode must use a compile-only placeholder anchor instead of a guessed caret: {positions:?}",
    );
}

#[test]
fn maps_invisible_spacing_anchor_to_a_text_caret() {
    let source = "#set page(margin: 20pt)\n- \u{00A0}\n";
    let anchor_offset = source
        .find('\u{00A0}')
        .expect("fixture has an invisible non-breaking-space anchor");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, anchor_offset)
        .expect("invisible spacing source offset mapping should run");

    assert!(
        positions
            .iter()
            .any(|position| position.kind == RenderedPositionKind::Text && position.height > 0.0),
        "invisible spacing anchor should provide a usable text caret anchor: {positions:?}",
    );
}

#[test]
fn maps_placeholder_anchor_before_code_expression_to_a_text_caret() {
    let source = "#set page(margin: 20pt)\n== 结构对象\n\n\u{00A0}#rect(fill: blue)[test]\n";
    let anchor_offset = source
        .find('\u{00A0}')
        .expect("fixture has a placeholder non-breaking-space anchor");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, anchor_offset)
        .expect("placeholder source offset mapping should run");

    assert!(
        positions
            .iter()
            .any(|position| position.kind == RenderedPositionKind::Text && position.height > 0.0),
        "placeholder anchor before a code expression should provide a usable text caret anchor: {positions:?}",
    );
}

#[test]
fn maps_imported_file_source_offset_back_to_the_imported_file() {
    let main_source = "#import \"dep.typ\": dep_text\n#dep_text\n";
    let dep_file = "/workspace/dep.typ";
    let dep_source = "#let dep_text = [Imported 中文 English]\n";
    let imported_offset = dep_source
        .find("English")
        .expect("fixture has English text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE)
        .with_file(MAIN_FILE, main_source)
        .with_file(dep_file, dep_source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(dep_file, imported_offset)
        .expect("imported source offset should map to rendered positions");

    assert!(
        !positions.is_empty(),
        "imported file text should map to rendered caret positions",
    );

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: positions[0].page_index,
            x: positions[0].x,
            y: caret_hit_y(&positions[0]),
        })
        .expect("reverse mapping should run")
        .expect("imported rendered point should resolve to source");

    assert_eq!(resolved.file_path, dep_file);
    assert_eq!(resolved.start.path, dep_file);
    assert_eq!(resolved.end.path, dep_file);
    assert!(
        resolved.start.offset <= imported_offset && imported_offset <= resolved.end.offset,
        "resolved imported range should include the imported English text: {resolved:?}",
    );
}

#[test]
fn maps_included_file_source_offset_back_to_the_included_file() {
    let main_source = "#include \"chapter.typ\"\n";
    let chapter_file = "/workspace/chapter.typ";
    let chapter_source = "#set text(size: 14pt)\nIncluded 中文 English from include.\n";
    let included_offset = chapter_source
        .find("English")
        .expect("fixture has English text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE)
        .with_file(MAIN_FILE, main_source)
        .with_file(chapter_file, chapter_source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(chapter_file, included_offset)
        .expect("included source offset should map to rendered positions");

    assert!(
        !positions.is_empty(),
        "included file text should map to rendered caret positions",
    );

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: positions[0].page_index,
            x: positions[0].x,
            y: caret_hit_y(&positions[0]),
        })
        .expect("reverse mapping should run")
        .expect("included rendered point should resolve to source");

    assert_eq!(resolved.file_path, chapter_file);
    assert_eq!(resolved.start.path, chapter_file);
    assert_eq!(resolved.end.path, chapter_file);
    assert!(
        resolved.start.offset <= included_offset && included_offset <= resolved.end.offset,
        "resolved included range should include the included English text: {resolved:?}",
    );
}

#[test]
fn maps_svg_resource_image_source_range_in_mixed_chinese_english_document() {
    let asset_file = "/workspace/asset.svg";
    let source = "#set page(width: 180pt, height: 140pt, margin: 10pt)\n#set text(size: 12pt)\n中文说明 English before.\n#image(\"asset.svg\", width: 20pt)\n后续中文 English after.\n";
    let image_start = source.find("image").expect("fixture has image call");
    let image_end = source
        .find("\n后续中文")
        .expect("fixture has trailing Chinese text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE)
        .with_file(MAIN_FILE, source)
        .with_resource_bytes(asset_file, GREEN_SVG.to_vec());
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, image_start, image_end)
        .expect("image source range should map to rendered selection boxes");

    assert_eq!(
        boxes.len(),
        1,
        "image source range should produce one visible image box: {boxes:?}",
    );
    assert!(
        boxes[0].width >= 19.0 && boxes[0].height >= 19.0,
        "image box should cover the rendered 20pt SVG resource: {boxes:?}",
    );

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: boxes[0].page_index,
            x: boxes[0].x + boxes[0].width / 2.0,
            y: boxes[0].y - boxes[0].height / 2.0,
        })
        .expect("image hit mapping should run")
        .expect("image hit should map back to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        resolved.start.offset <= image_start && image_end <= resolved.end.offset,
        "resolved image range should include the full image call after Chinese and English text: {resolved:?}",
    );
    assert_eq!(
        source[resolved.start.offset..resolved.end.offset].trim(),
        "#image(\"asset.svg\", width: 20pt)",
    );
}

#[test]
fn maps_english_source_offset_to_a_font_sized_caret() {
    let source = "#set page(margin: 20pt)\n#set text(size: 13pt)\nEnglish caret position.\n";
    let english_offset = source.find("caret").expect("fixture has English text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, english_offset)
        .expect("English source offset mapping should run");

    assert!(
        !positions.is_empty(),
        "English text should map to a rendered caret",
    );
    assert_caret_height_close_to(positions[0].height, 13.0);
}

#[test]
fn maps_chinese_source_offset_to_a_font_sized_caret() {
    let source = "#set page(margin: 20pt)\n#set text(size: 15pt)\n中文光标位置测试。\n";
    let chinese_offset = source.find("光标").expect("fixture has Chinese text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, chinese_offset)
        .expect("Chinese source offset mapping should run");

    assert!(
        !positions.is_empty(),
        "Chinese text should map to a rendered caret",
    );
    assert_caret_height_close_to(positions[0].height, 15.0);
}

#[test]
fn renders_chinese_text_with_a_non_embedded_cjk_font() {
    let source = "#set page(margin: 20pt)\n中文光标位置测试。\n";
    let chinese_offset = source.find("光标").expect("fixture has Chinese text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let families = snapshot
        .font_families_for_source_offset(MAIN_FILE, chinese_offset)
        .expect("font family lookup should run");

    assert!(
        !families.is_empty(),
        "Chinese source offset should map to a rendered text font",
    );
    assert!(
        families
            .iter()
            .all(|family| !family.contains("Libertinus") && !family.contains("New Computer Modern")),
        "Chinese glyphs should not render through embedded Latin fonts: {families:?}",
    );
}

#[test]
fn maps_large_text_source_offset_to_a_larger_caret() {
    let source = "#set page(margin: 20pt)\n#set text(size: 28pt)\nLarge caret position.\n";
    let large_offset = source.find("caret").expect("fixture has large text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, large_offset)
        .expect("large source offset mapping should run");

    assert!(
        !positions.is_empty(),
        "large text should map to a rendered caret",
    );
    assert_caret_height_close_to(positions[0].height, 28.0);
}

#[test]
fn maps_later_text_after_text_size_change_to_a_font_sized_caret() {
    let source = "#set page(margin: 20pt)\n#set text(size: 16pt)\nEnglish caret sample.\n中文光标样例。\n\n#set text(size: 30pt)\nLarge caret sample.\n";
    let large_offset = source.rfind("caret").expect("fixture has later large text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, large_offset)
        .expect("later large source offset mapping should run");

    assert!(
        !positions.is_empty(),
        "later text after a text-size change should map to a rendered caret",
    );
    assert_caret_height_close_to(positions[0].height, 30.0);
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
            y: caret_hit_y(&positions[0]),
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
fn maps_heading_marker_offset_to_a_heading_sized_caret() {
    let source = "#set page(margin: 20pt)\n= Tylina\n\nBody text.\n";
    let heading_marker_offset = source.find("= ").expect("fixture has a heading marker") + 1;
    let heading_text_offset = source.find("Tylina").expect("fixture has heading text");
    let body_offset = source.find("Body").expect("fixture has body text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let heading_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, heading_marker_offset)
        .expect("heading marker source offset mapping should run");
    let body_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, body_offset)
        .expect("body source offset mapping should run");
    let heading_text_box = snapshot
        .rendered_selection_boxes_for_source_range(
            MAIN_FILE,
            heading_text_offset,
            heading_text_offset + "T".len(),
        )
        .expect("heading text should map to a rendered selection box")
        .into_iter()
        .next()
        .expect("heading text should produce a selection box");

    assert!(
        !heading_positions.is_empty(),
        "typing a heading marker should keep a visible provider-backed caret",
    );
    assert!(
        !body_positions.is_empty(),
        "body text should map to a rendered caret for size comparison",
    );
    assert!(
        heading_positions[0].height > body_positions[0].height * 1.4,
        "heading marker caret should use the rendered heading size: heading={:?}, body={:?}",
        heading_positions[0],
        body_positions[0],
    );
    assert!(
        (heading_positions[0].x - heading_text_box.x).abs() < 0.5,
        "heading marker caret should sit at the heading text start: position={:?}, box={:?}",
        heading_positions[0],
        heading_text_box,
    );
}

#[test]
fn does_not_guess_a_caret_for_an_empty_heading_marker() {
    let source =
        "#set page(margin: 20pt)\nPrevious paragraph.\n= \n= Reference heading\nBody text.\n";
    let empty_heading_marker_offset = source
        .find("= \n")
        .expect("fixture has an empty heading marker")
        + 1;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let empty_heading_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, empty_heading_marker_offset)
        .expect("empty heading marker source offset mapping should run");

    assert!(
        empty_heading_positions.is_empty(),
        "empty heading markers have no rendered text span; Document mode must use a compile-only placeholder anchor instead of a guessed heading caret: {empty_heading_positions:?}",
    );
}

#[test]
fn does_not_guess_a_caret_for_an_empty_heading_marker_between_visible_lines() {
    let source = "#set page(margin: 20pt)\n= Tylina\n\nEnglish Typst preview sample.\n\n中文预览样例，用来验证中英文混排。\n\n= \n= Reference heading\n";
    let empty_heading_marker_offset = source
        .find("= \n")
        .expect("fixture has an empty heading marker")
        + 1;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let empty_heading_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, empty_heading_marker_offset)
        .expect("empty heading marker source offset mapping should run");

    assert!(
        empty_heading_positions.is_empty(),
        "empty heading markers must not borrow coordinates from surrounding visible lines: {empty_heading_positions:?}",
    );
}

#[test]
fn maps_list_markers_to_visible_item_text_carets() {
    let source = "#set page(margin: 20pt)\n#set text(size: 16pt)\n- 中文 list item\n+ English enum item\nPlain text.\n";
    let list_marker_offset = source.find("- ").expect("fixture has a list marker") + 1;
    let enum_marker_offset = source.find("+ ").expect("fixture has an enum marker") + 1;
    let list_text_offset = source.find("中文").expect("fixture has list item text");
    let enum_text_offset = source.find("English").expect("fixture has enum item text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let list_marker_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, list_marker_offset)
        .expect("list marker source offset mapping should run");
    let enum_marker_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, enum_marker_offset)
        .expect("enum marker source offset mapping should run");
    let list_text_box = snapshot
        .rendered_selection_boxes_for_source_range(
            MAIN_FILE,
            list_text_offset,
            list_text_offset + "中".len(),
        )
        .expect("list item text should map to a rendered selection box")
        .into_iter()
        .next()
        .expect("list item text should produce a selection box");
    let enum_text_box = snapshot
        .rendered_selection_boxes_for_source_range(
            MAIN_FILE,
            enum_text_offset,
            enum_text_offset + "E".len(),
        )
        .expect("enum item text should map to a rendered selection box")
        .into_iter()
        .next()
        .expect("enum item text should produce a selection box");

    assert!(
        !list_marker_positions.is_empty(),
        "typing a list marker should keep a visible provider-backed caret",
    );
    assert!(
        !enum_marker_positions.is_empty(),
        "typing an enum marker should keep a visible provider-backed caret",
    );
    assert!(
        (list_marker_positions[0].x - list_text_box.x).abs() < 0.5,
        "list marker caret should sit at the list item text start: position={:?}, box={:?}",
        list_marker_positions[0],
        list_text_box,
    );
    assert!(
        (enum_marker_positions[0].x - enum_text_box.x).abs() < 0.5,
        "enum marker caret should sit at the enum item text start: position={:?}, box={:?}",
        enum_marker_positions[0],
        enum_text_box,
    );
}

#[test]
fn does_not_guess_carets_for_empty_list_markers() {
    let source = "#set page(margin: 20pt)\n#set text(size: 16pt)\n- \n- Reference list item\n+ \n+ Reference enum item\n";
    let empty_list_marker_offset = source
        .find("- \n")
        .expect("fixture has an empty list marker")
        + 1;
    let empty_enum_marker_offset = source
        .find("+ \n")
        .expect("fixture has an empty enum marker")
        + 1;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let empty_list_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, empty_list_marker_offset)
        .expect("empty list marker source offset mapping should run");
    let empty_enum_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, empty_enum_marker_offset)
        .expect("empty enum marker source offset mapping should run");

    assert!(
        empty_list_positions.is_empty(),
        "empty list markers have no rendered text span; Document mode must use a compile-only placeholder anchor instead of a guessed item caret: {empty_list_positions:?}",
    );
    assert!(
        empty_enum_positions.is_empty(),
        "empty enum markers have no rendered text span; Document mode must use a compile-only placeholder anchor instead of a guessed item caret: {empty_enum_positions:?}",
    );
}

fn assert_caret_height_close_to(actual: f64, expected: f64) {
    assert!(
        (actual - expected).abs() < 0.01,
        "expected caret height {actual}pt to match text size {expected}pt",
    );
}

fn caret_hit_y(position: &PagePoint) -> f64 {
    position.y - position.height / 2.0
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
fn resolves_document_targets_from_typst_semantics_without_frontend_scanning() {
    let source = "Alpha\n#rect(width: 40pt, height: 20pt)\n#pagebreak()\nBeta\n";
    let alpha_offset = source.find("Alpha").expect("fixture has text") + "Al".len();
    let rect_offset = source.find("#rect").expect("fixture has rect");
    let rect_interior_offset = rect_offset + "#".len();
    let pagebreak_offset = source.find("#pagebreak").expect("fixture has pagebreak");
    let pagebreak_interior_offset = pagebreak_offset + "#".len();
    let rect_end = source
        .find("\n#pagebreak")
        .expect("fixture has pagebreak after rect");
    let pagebreak_end = source
        .find("\nBeta")
        .expect("fixture has text after pagebreak");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let text_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, alpha_offset)
        .expect("document target query should run")
        .expect("text target should resolve");
    let rect_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, rect_interior_offset)
        .expect("document target query should run")
        .expect("rect target should resolve");
    let pagebreak_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, pagebreak_interior_offset)
        .expect("document target query should run")
        .expect("pagebreak target should resolve");

    assert_eq!(text_target.kind.as_str(), "text");
    assert_eq!(text_target.range.start.offset, alpha_offset);
    assert_eq!(text_target.range.end.offset, alpha_offset);
    assert_eq!(rect_target.kind.as_str(), "visibleStructure");
    assert_eq!(
        &source[rect_target.range.start.offset..rect_target.range.end.offset],
        &source[rect_offset..rect_end]
    );
    assert_eq!(pagebreak_target.kind.as_str(), "invisibleSource");
    assert_eq!(
        &source[pagebreak_target.range.start.offset..pagebreak_target.range.end.offset],
        &source[pagebreak_offset..pagebreak_end]
    );
}

#[test]
fn groups_adjacent_invisible_document_targets_until_a_blank_line() {
    let source = "#set text(red)\n#set heading(numbering: \"1.1\")\nVisible text.\n";
    let first_set_offset = source.find("#set text").expect("fixture has first set");
    let second_set_offset = source.find("#set heading").expect("fixture has second set");
    let invisible_end = source
        .find("\nVisible")
        .expect("fixture has visible text after invisible block");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for offset in [first_set_offset + "#".len(), second_set_offset + "#".len()] {
        let target = snapshot
            .document_target_for_source_offset(MAIN_FILE, offset)
            .expect("document target query should run")
            .expect("invisible block target should resolve");

        assert_eq!(target.kind.as_str(), "invisibleSource");
        assert_eq!(
            &source[target.range.start.offset..target.range.end.offset],
            &source[first_set_offset..invisible_end]
        );
    }
}

#[test]
fn keeps_blank_line_separated_invisible_document_targets_apart() {
    let source = "#set text(red)\n\n#set heading(numbering: \"1.1\")\nVisible text.\n";
    let first_set_offset = source.find("#set text").expect("fixture has first set");
    let second_set_offset = source.find("#set heading").expect("fixture has second set");
    let first_set_end = source
        .find("\n\n#set heading")
        .expect("fixture has blank line between invisible parts");
    let second_set_end = source
        .find("\nVisible")
        .expect("fixture has visible text after second set");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let first_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, first_set_offset + "#".len())
        .expect("document target query should run")
        .expect("first invisible target should resolve");
    let second_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, second_set_offset + "#".len())
        .expect("document target query should run")
        .expect("second invisible target should resolve");

    assert_eq!(first_target.kind.as_str(), "invisibleSource");
    assert_eq!(
        &source[first_target.range.start.offset..first_target.range.end.offset],
        &source[first_set_offset..first_set_end]
    );
    assert_eq!(second_target.kind.as_str(), "invisibleSource");
    assert_eq!(
        &source[second_target.range.start.offset..second_target.range.end.offset],
        &source[second_set_offset..second_set_end]
    );
}

#[test]
fn resolves_document_deletion_probe_offsets_to_semantic_targets() {
    let source = "Alpha #rect()[Box]Beta\n#set text(red)\nGamma\n";
    let rect_start = source.find("#rect").expect("fixture has rect");
    let rect_end = source.find("Beta").expect("fixture has text after rect");
    let backspace_caret_offset = rect_end;
    let set_start = source.find("#set").expect("fixture has set rule");
    let set_end = source.find("\nGamma").expect("fixture has text after set");
    let delete_caret_offset = set_start;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let backspace_target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            backspace_caret_offset,
            Some(DocumentTargetContext {
                selected_start_offset: backspace_caret_offset,
                selected_end_offset: backspace_caret_offset,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Left,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("document target query should run")
        .expect("backspace structure probe should resolve");
    let delete_target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            delete_caret_offset,
            Some(DocumentTargetContext {
                selected_start_offset: delete_caret_offset,
                selected_end_offset: delete_caret_offset,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("document target query should run")
        .expect("delete invisible probe should resolve");

    assert_eq!(backspace_target.kind.as_str(), "visibleStructure");
    assert_eq!(
        &source[backspace_target.range.start.offset..backspace_target.range.end.offset],
        &source[rect_start..rect_end]
    );
    assert_eq!(delete_target.kind.as_str(), "invisibleSource");
    assert_eq!(
        &source[delete_target.range.start.offset..delete_target.range.end.offset],
        &source[set_start..set_end]
    );
}

#[test]
fn resolves_document_deletion_at_content_block_structure_boundary() {
    let source = r##"= Tylina

English Typst preview sample.

中文预览样例，用来验证中英文混排。

== 列表

- 无序列表项
- Nested marker target
  - 子列表项

+ 有序列表项
+ Numbered target

== 结构对象

#rect(fill: blue)[test]

== 数学

Inline math $x + y$ continues with 中文 text.

$ x^2 + y^2 = z^2 $

== Figure and table

#figure(
  rect(width: 80pt, height: 28pt, fill: rgb("#dbeafe"))[Figure text],
  caption: [中英文 figure caption],
) <fig:rect>
"##;
    let rect_start = source.find("#rect").expect("fixture has rect expression");
    let rect_end = source
        .find("\n\n== 数学")
        .expect("fixture has heading after rect");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            rect_end,
            Some(DocumentTargetContext {
                selected_start_offset: rect_end,
                selected_end_offset: rect_end,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Left,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("document target query should run")
        .expect("backspace at a code expression content-block boundary should select it first");

    assert_eq!(target.kind.as_str(), "visibleStructure");
    assert_eq!(
        &source[target.range.start.offset..target.range.end.offset],
        &source[rect_start..rect_end]
    );
}

#[test]
fn resolves_backspace_at_attached_content_text_start_to_outer_structure() {
    let source = "#box[Text]\nAfter.\n";
    let structure_start = source.find("#box").expect("fixture has box call");
    let structure_end = source.find("\nAfter.").expect("fixture has text after box");
    let text_start = source.find("Text").expect("fixture has box text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            text_start,
            Some(DocumentTargetContext {
                selected_start_offset: text_start,
                selected_end_offset: text_start,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Left,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("document target query should run")
        .expect("backspace at attached content text start should select the outer structure");

    assert_eq!(target.kind.as_str(), "visibleStructure");
    assert_eq!(target.range.start.offset, structure_start);
    assert_eq!(target.range.end.offset, structure_end);
}

#[test]
fn resolves_labeled_visible_structures_as_one_document_target() {
    let source = "#set page(width: 260pt, height: 180pt, margin: 20pt)\n#figure(\n  rect(width: 80pt, height: 28pt)[Figure text],\n  caption: [中英文 figure caption],\n) <fig:rect>\n\n$ x + y $ <math>\nAfter structures.\n";
    let figure_start = source.find("#figure(").expect("fixture has figure call");
    let figure_end = source
        .find("\n\n$ x + y $")
        .expect("fixture has math after figure");
    let figure_body_offset = source.find("rect(width").expect("fixture has figure body");
    let figure_label_offset = source.find("<fig:rect>").expect("fixture has figure label");
    let math_start = source.find("$ x + y $").expect("fixture has block math");
    let math_end = source
        .find("\nAfter structures")
        .expect("fixture has text after math");
    let math_label_offset = source.find("<math>").expect("fixture has math label");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let figure_body_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, figure_body_offset)
        .expect("document target query should run")
        .expect("figure body target should resolve");
    let figure_label_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, figure_label_offset)
        .expect("document target query should run")
        .expect("figure label target should resolve");
    let math_label_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, math_label_offset)
        .expect("document target query should run")
        .expect("math label target should resolve");

    assert_eq!(figure_body_target.kind.as_str(), "visibleStructure");
    assert_eq!(figure_label_target.kind.as_str(), "visibleStructure");
    assert_eq!(
        &source[figure_body_target.range.start.offset..figure_body_target.range.end.offset],
        &source[figure_start..figure_end]
    );
    assert_eq!(
        &source[figure_label_target.range.start.offset..figure_label_target.range.end.offset],
        &source[figure_start..figure_end]
    );
    assert_eq!(math_label_target.kind.as_str(), "visibleStructure");
    assert_eq!(
        &source[math_label_target.range.start.offset..math_label_target.range.end.offset],
        &source[math_start..math_end]
    );
}

#[test]
fn resolves_heading_label_as_one_visible_structure_target() {
    let source = "= Heading label target <sec:intro>\nAfter.\n";
    let heading_start = source.find("= Heading").expect("fixture has heading");
    let heading_end = source
        .find("\nAfter.")
        .expect("fixture has text after heading");
    let label_offset = source.find("sec:intro").expect("fixture has heading label");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, label_offset)
        .expect("document target query should run")
        .expect("heading label should resolve to its attached heading");

    assert_eq!(target.kind.as_str(), "visibleStructure");
    assert_eq!(target.range.start.offset, heading_start);
    assert_eq!(target.range.end.offset, heading_end);
}

#[test]
fn resolves_heading_tail_as_label_attach_target() {
    let source = "= Heading label target\nAfter.\n";
    let heading_start = source.find("= Heading").expect("fixture has heading");
    let heading_end = source
        .find("\nAfter.")
        .expect("fixture has text after heading");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .label_attach_target_for_source_offset(MAIN_FILE, heading_end)
        .expect("label attach target query should run")
        .expect("heading tail should accept an attached label");

    assert_eq!(target.kind.as_str(), "visibleStructure");
    assert_eq!(target.range.start.offset, heading_start);
    assert_eq!(target.range.end.offset, heading_end);
}

#[test]
fn resolves_visible_structure_tails_as_label_attach_targets() {
    let source = "#set page(width: 260pt, height: 180pt, margin: 20pt)\n#figure(\n  rect(width: 80pt, height: 28pt)[Figure text],\n  caption: [中英文 figure caption],\n)\n\n$ x + y $\nAfter structures.\n";
    let figure_start = source.find("#figure(").expect("fixture has figure call");
    let figure_end = source
        .find("\n\n$ x + y $")
        .expect("fixture has math after figure");
    let math_start = source.find("$ x + y $").expect("fixture has block math");
    let math_end = source
        .find("\nAfter structures")
        .expect("fixture has text after math");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let figure_target = snapshot
        .label_attach_target_for_source_offset(MAIN_FILE, figure_end)
        .expect("label attach target query should run")
        .expect("figure tail should accept an attached label");
    let math_target = snapshot
        .label_attach_target_for_source_offset(MAIN_FILE, math_end)
        .expect("label attach target query should run")
        .expect("display math tail should accept an attached label");

    assert_eq!(figure_target.kind.as_str(), "visibleStructure");
    assert_eq!(
        &source[figure_target.range.start.offset..figure_target.range.end.offset],
        &source[figure_start..figure_end]
    );
    assert_eq!(math_target.kind.as_str(), "visibleStructure");
    assert_eq!(
        &source[math_target.range.start.offset..math_target.range.end.offset],
        &source[math_start..math_end]
    );
}

#[test]
fn does_not_resolve_plain_paragraph_tail_as_label_attach_target() {
    let source = "Plain paragraph text\nAfter.\n";
    let paragraph_end = source
        .find("\nAfter.")
        .expect("fixture has text after paragraph");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .label_attach_target_for_source_offset(MAIN_FILE, paragraph_end)
        .expect("label attach target query should run");

    assert!(
        target.is_none(),
        "plain paragraph text should not trigger the attached label lens"
    );
}

#[test]
fn resolves_math_offsets_as_structure_targets_not_text_carets() {
    let source = "$ x + y $\nAfter.\n";
    let math_start = source.find("$ x + y $").expect("fixture has math");
    let math_end = source
        .find("\nAfter.")
        .expect("fixture has text after math");
    let offsets = [
        math_start + "$".len(),
        source.find("x").expect("fixture has math text"),
        source.find("y").expect("fixture has math text"),
    ];

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for offset in offsets {
        let target = snapshot
            .document_target_for_source_offset(MAIN_FILE, offset)
            .expect("document target query should run")
            .expect("math target should resolve");

        assert_eq!(target.kind.as_str(), "visibleStructure");
        assert_eq!(target.range.start.offset, math_start);
        assert_eq!(target.range.end.offset, math_end);
    }
}

#[test]
fn resolves_text_leaf_without_exact_rendered_caret_as_provider_coarse_target() {
    let source = "#show raw.where(block: true): it => rect(width: 100pt, height: 20pt, fill: rgb(\"#ddeeff\"))\n```mermaid\ngraph TD\nA-->B\n```\nAfter.\n";
    let raw_start = source.find("```mermaid").expect("fixture has raw block");
    let raw_end = source
        .find("\nAfter.")
        .expect("fixture has text after raw block");
    let raw_text_offset = source.find("graph TD").expect("fixture has raw text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, raw_text_offset)
        .expect("document target query should run")
        .expect("raw block target should resolve");

    assert_eq!(target.kind.as_str(), "providerCoarse");
    assert_eq!(target.range.start.offset, raw_start);
    assert_eq!(target.range.end.offset, raw_end);
}

#[test]
fn does_not_enter_math_text_from_selected_structure_context() {
    let source = "$ x + y $\nAfter.\n";
    let math_start = source.find("$ x + y $").expect("fixture has math");
    let math_end = source
        .find("\nAfter.")
        .expect("fixture has text after math");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            math_end,
            Some(DocumentTargetContext {
                selected_start_offset: math_start,
                selected_end_offset: math_end,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("document target query should run");

    assert!(
        target.is_none(),
        "math selection should leave to its boundary instead of entering MathText: {target:?}"
    );
}

#[test]
fn resolves_attached_content_blocks_as_part_of_the_outer_structure_target() {
    let cases = [
        ("#box[Text]\nAfter.\n", "#box", "#box[Text]", "Text"),
        (
            "#import \"@preview/theorion:0.6.0\": *\n#import cosmos.fancy: *\n#show: show-theorion\n#theorem[Euclid's Theorem][\n  There are infinitely many prime numbers.\n] <thm:euclid>\nAfter.\n",
            "#theorem",
            "#theorem[Euclid's Theorem][\n  There are infinitely many prime numbers.\n] <thm:euclid>",
            "There are infinitely many prime numbers.",
        ),
    ];

    for (source, structure_probe, expected_structure, editable_text) in cases {
        let structure_probe_offset = source
            .find(structure_probe)
            .map(|offset| offset + "#".len())
            .expect("fixture has structure probe");
        let expected_start = source
            .find(expected_structure)
            .expect("fixture has expected structure");
        let expected_end = expected_start + expected_structure.len();
        let text_offset = source
            .find(editable_text)
            .expect("fixture has editable text");

        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let structure_target = snapshot
            .document_target_for_source_offset(MAIN_FILE, structure_probe_offset)
            .expect("document target query should run")
            .expect("structure target should resolve");
        let text_target = snapshot
            .document_target_for_source_offset(MAIN_FILE, text_offset)
            .expect("document target query should run")
            .expect("text target should resolve");

        assert_eq!(structure_target.kind.as_str(), "visibleStructure");
        assert_eq!(structure_target.range.start.offset, expected_start);
        assert_eq!(structure_target.range.end.offset, expected_end);
        assert_eq!(text_target.kind.as_str(), "text");
        assert_eq!(text_target.range.start.offset, text_offset);
        assert_eq!(text_target.range.end.offset, text_offset);
    }
}

#[test]
fn resolves_nested_attached_content_to_the_inner_structure_target() {
    let source = "#rect(width: 140pt, height: auto, fill: rgb(\"#eeeeee\"))[Text with #rect(width: 50pt, height: auto, fill: rgb(\"#dddddd\"))[rect text] function]\nAfter.\n";
    let outer_start = source
        .find("#rect(width: 140pt")
        .expect("fixture has outer rect");
    let outer_end = source
        .find("\nAfter.")
        .expect("fixture has text after outer rect");
    let inner_start = source
        .find("#rect(width: 50pt")
        .expect("fixture has inner rect");
    let inner_end = source
        .find("] function")
        .map(|offset| offset + "]".len())
        .expect("fixture has text after inner rect");
    let outer_text_start = source.find("Text with").expect("fixture has outer text");
    let inner_text_start = source.find("rect text").expect("fixture has inner text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let outer_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, outer_start + "#".len())
        .expect("document target query should run")
        .expect("outer structure target should resolve");
    let inner_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, inner_start + "#".len())
        .expect("document target query should run")
        .expect("inner structure target should resolve");
    let outer_text_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, outer_text_start)
        .expect("document target query should run")
        .expect("outer text target should resolve");
    let inner_text_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, inner_text_start)
        .expect("document target query should run")
        .expect("inner text target should resolve");

    assert_eq!(outer_target.kind.as_str(), "visibleStructure");
    assert_eq!(outer_target.range.start.offset, outer_start);
    assert_eq!(outer_target.range.end.offset, outer_end);
    assert_eq!(inner_target.kind.as_str(), "visibleStructure");
    assert_eq!(inner_target.range.start.offset, inner_start);
    assert_eq!(inner_target.range.end.offset, inner_end);
    assert_eq!(outer_text_target.kind.as_str(), "text");
    assert_eq!(outer_text_target.range.start.offset, outer_text_start);
    assert_eq!(inner_text_target.kind.as_str(), "text");
    assert_eq!(inner_text_target.range.start.offset, inner_text_start);
}

#[test]
fn resolves_selected_structure_text_entry_from_typst_semantics() {
    let cases = [
        (
            "#figure(rect(), caption: [Caption]) <label>\nAfter.\n",
            "#figure(",
            "\nAfter.",
            "Caption",
            "Caption",
        ),
        ("#box[Text]\nAfter.\n", "#box", "\nAfter.", "Text", "Text"),
        (
            "#import \"@preview/theorion:0.6.0\": *\n#import cosmos.fancy: *\n#show: show-theorion\n#theorem[Euclid's Theorem][\n  There are infinitely many prime numbers.\n] <thm:euclid>\nAfter.\n",
            "#theorem",
            "\nAfter.",
            "Euclid's Theorem",
            "There are infinitely many prime numbers.",
        ),
    ];

    for (
        source,
        structure_start_pattern,
        structure_end_pattern,
        first_text_pattern,
        last_text_pattern,
    ) in cases
    {
        let structure_start = source
            .find(structure_start_pattern)
            .expect("fixture has structure call");
        let structure_end = source
            .find(structure_end_pattern)
            .expect("fixture has text after structure");
        let first_text_start = source
            .find(first_text_pattern)
            .expect("fixture has first editable text");
        let last_text_end = source
            .find(last_text_pattern)
            .map(|offset| offset + last_text_pattern.len())
            .expect("fixture has last editable text");

        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        for direction in [
            DocumentTargetDirection::Right,
            DocumentTargetDirection::Down,
        ] {
            let forward_entry = snapshot
                .document_target_for_source_offset_with_context(
                    MAIN_FILE,
                    structure_end,
                    Some(DocumentTargetContext {
                        selected_start_offset: structure_start,
                        selected_end_offset: structure_end,
                        origin_start_offset: None,
                        origin_end_offset: None,
                        direction,
                        intent: None,
                    }),
                )
                .expect("document target query should run")
                .expect("structure forward text entry should resolve");

            assert_eq!(forward_entry.kind.as_str(), "text");
            assert_eq!(forward_entry.range.start.offset, first_text_start);
            assert_eq!(forward_entry.range.end.offset, first_text_start);
        }

        for direction in [DocumentTargetDirection::Left, DocumentTargetDirection::Up] {
            let backward_entry = snapshot
                .document_target_for_source_offset_with_context(
                    MAIN_FILE,
                    structure_start,
                    Some(DocumentTargetContext {
                        selected_start_offset: structure_start,
                        selected_end_offset: structure_end,
                        origin_start_offset: None,
                        origin_end_offset: None,
                        direction,
                        intent: None,
                    }),
                )
                .expect("document target query should run")
                .expect("structure reverse text entry should resolve");

            assert_eq!(backward_entry.kind.as_str(), "text");
            assert_eq!(backward_entry.range.start.offset, last_text_end);
            assert_eq!(backward_entry.range.end.offset, last_text_end);
        }
    }
}

#[test]
fn resolves_selected_structure_next_text_entry_from_origin() {
    let source = "#figure(
  table(
    columns: 3,
    [项目], [English], [数值],
    [A], [sample], [1],
    [B], [中文], [2],
  ),
  caption: [中英文 table caption],
) <tbl:demo>
After.
";
    let structure_start = source.find("#figure(").expect("fixture has figure call");
    let structure_end = source
        .find("\nAfter.")
        .expect("fixture has text after structure");
    let first_text_start = source.find("项目").expect("fixture has first table cell");
    let first_text_end = first_text_start + "项目".len();
    let second_text_start = source
        .find("English")
        .expect("fixture has second table cell");
    let caption_start = source
        .find("中英文 table caption")
        .expect("fixture has caption");
    let caption_end = caption_start + "中英文 table caption".len();
    let final_cell_end = source.find("[2]").expect("fixture has final table cell") + "[2".len();

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let right_entry = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_end,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_end,
                origin_start_offset: Some(first_text_end),
                origin_end_offset: Some(first_text_end),
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("document target query should run")
        .expect("next text entry should resolve");
    let down_entry = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_end,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_end,
                origin_start_offset: Some(first_text_end),
                origin_end_offset: Some(first_text_end),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("document target query should run")
        .expect("next downward text entry should resolve");
    let left_entry = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_start,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_end,
                origin_start_offset: Some(second_text_start),
                origin_end_offset: Some(second_text_start),
                direction: DocumentTargetDirection::Left,
                intent: None,
            }),
        )
        .expect("document target query should run")
        .expect("previous text entry should resolve");
    let right_after_caption = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_end,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_end,
                origin_start_offset: Some(caption_end),
                origin_end_offset: Some(caption_end),
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("document target query should run");
    let down_from_caption_start = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_end,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_end,
                origin_start_offset: Some(caption_start),
                origin_end_offset: Some(caption_start),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("document target query should run");
    let left_from_caption_end = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_start,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_end,
                origin_start_offset: Some(caption_end),
                origin_end_offset: Some(caption_end),
                direction: DocumentTargetDirection::Left,
                intent: None,
            }),
        )
        .expect("document target query should run")
        .expect("previous text entry should resolve");

    assert_eq!(right_entry.kind.as_str(), "text");
    assert_eq!(right_entry.range.start.offset, second_text_start);
    assert_eq!(right_entry.range.end.offset, second_text_start);
    assert_eq!(down_entry.range.start.offset, second_text_start);
    assert_eq!(left_entry.kind.as_str(), "text");
    assert_eq!(left_entry.range.start.offset, first_text_end);
    assert_eq!(left_entry.range.end.offset, first_text_end);
    assert!(
        right_after_caption.is_none(),
        "moving right from the final editable leaf should leave the structure"
    );
    assert!(
        down_from_caption_start.is_none(),
        "moving down from the final editable leaf start should leave the structure"
    );
    assert_eq!(left_from_caption_end.kind.as_str(), "text");
    assert_eq!(left_from_caption_end.range.start.offset, final_cell_end);
    assert_eq!(left_from_caption_end.range.end.offset, final_cell_end);
}

#[test]
fn resolves_theorion_attached_title_body_entry_from_origin() {
    let source = "#import \"@preview/theorion:0.6.0\": *\n#import cosmos.fancy: *\n#show: show-theorion\n#theorem[Euclid's Theorem][\n  There are infinitely many prime numbers.\n] <thm:euclid>\nAfter.\n";
    let structure_start = source.find("#theorem").expect("fixture has theorem call");
    let structure_end = source
        .find("\nAfter.")
        .expect("fixture has text after theorem");
    let title_start = source
        .find("Euclid's Theorem")
        .expect("fixture has theorem title");
    let title_end = title_start + "Euclid's Theorem".len();
    let body_start = source
        .find("There are infinitely many prime numbers.")
        .expect("fixture has theorem body");
    let body_end = body_start + "There are infinitely many prime numbers.".len();

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for direction in [
        DocumentTargetDirection::Right,
        DocumentTargetDirection::Down,
    ] {
        let entry = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                structure_end,
                Some(DocumentTargetContext {
                    selected_start_offset: structure_start,
                    selected_end_offset: structure_end,
                    origin_start_offset: Some(title_end),
                    origin_end_offset: Some(title_end),
                    direction,
                    intent: None,
                }),
            )
            .expect("document target query should run")
            .expect("theorem body entry should resolve from title origin");

        assert_eq!(entry.kind.as_str(), "text");
        assert_eq!(entry.range.start.offset, body_start);
        assert_eq!(entry.range.end.offset, body_start);
    }

    for direction in [DocumentTargetDirection::Left, DocumentTargetDirection::Up] {
        let entry = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                structure_start,
                Some(DocumentTargetContext {
                    selected_start_offset: structure_start,
                    selected_end_offset: structure_end,
                    origin_start_offset: Some(body_start),
                    origin_end_offset: Some(body_start),
                    direction,
                    intent: None,
                }),
            )
            .expect("document target query should run")
            .expect("theorem title entry should resolve from body origin");

        assert_eq!(entry.kind.as_str(), "text");
        assert_eq!(entry.range.start.offset, title_end);
        assert_eq!(entry.range.end.offset, title_end);
    }

    let right_after_body = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_end,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_end,
                origin_start_offset: Some(body_end),
                origin_end_offset: Some(body_end),
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("document target query should run");

    assert!(
        right_after_body.is_none(),
        "moving right from the final theorem body leaf should leave the structure"
    );
}

#[test]
fn resolves_line_start_document_structure_boundary_and_interior_as_structure() {
    let source = "Alpha\n#rect(width: 40pt, height: 20pt)\nBeta\n";
    let rect_start = source.find("#rect").expect("fixture has rect");
    let rect_interior = rect_start + "#".len();
    let rect_end = source.find("\nBeta").expect("fixture has text after rect");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let start_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, rect_start)
        .expect("document target query should run")
        .expect("rect line-start boundary target should resolve");
    let interior_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, rect_interior)
        .expect("document target query should run")
        .expect("rect interior target should resolve");
    let end_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, rect_end)
        .expect("document target query should run");

    assert!(end_target.is_none());
    assert_eq!(start_target.kind.as_str(), "visibleStructure");
    assert_eq!(
        &source[start_target.range.start.offset..start_target.range.end.offset],
        &source[rect_start..rect_end]
    );
    assert_eq!(interior_target.kind.as_str(), "visibleStructure");
    assert_eq!(
        &source[interior_target.range.start.offset..interior_target.range.end.offset],
        &source[rect_start..rect_end]
    );
}

#[test]
fn resolves_line_start_spacing_call_boundary_as_document_target() {
    let source = "Alpha\n#v(.6em)\nBeta\n";
    let spacing_start = source.find("#v").expect("fixture has spacing call");
    let spacing_end = source
        .find("\nBeta")
        .expect("fixture has text after spacing");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, spacing_start)
        .expect("document target query should run")
        .expect("line-start spacing call should resolve as a document target");

    assert_ne!(target.kind.as_str(), "text");
    assert_eq!(target.range.start.offset, spacing_start);
    assert_eq!(target.range.end.offset, spacing_end);
}

#[test]
fn resolves_text_adjacent_structure_boundary_as_text_caret() {
    let source = "ABC#rect(width: 40pt, height: 20pt)\n";
    let text_boundary = source.find("#rect").expect("fixture has rect");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, text_boundary)
        .expect("document target query should run")
        .expect("text-adjacent boundary should resolve as text");

    assert_eq!(target.kind.as_str(), "text");
    assert_eq!(target.range.start.offset, text_boundary);
    assert_eq!(target.range.end.offset, text_boundary);
}

#[test]
fn does_not_upgrade_visible_text_slot_trailing_space_to_structure_selection() {
    let source = "#rect(fill: blue)[test ]\nAfter.\n";
    let text_slot_boundary = source.find("]\nAfter.").expect("fixture has rect body end");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, text_slot_boundary)
        .expect("document target query should run");

    assert!(
        target.is_none(),
        "trailing whitespace in a visible text slot should fall through to placeholder anchor, not structure selection: {target:?}"
    );
}

#[test]
fn does_not_upgrade_visible_text_slot_inner_space_to_structure_selection() {
    let source = "#rect[test  test]\nAfter.\n";
    let text_slot_space = source.find("  test").expect("fixture has inner text-space") + 1;

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, text_slot_space)
        .expect("document target query should run");

    assert!(
        target.is_none(),
        "inner whitespace in a visible text slot should fall through to placeholder anchor, not structure selection: {target:?}"
    );
}

#[test]
fn does_not_upgrade_figure_caption_trailing_space_to_structure_selection() {
    let source = "#figure(\n  rect(width: 80pt, height: 28pt)[Figure text],\n  caption: [中英文 figure caption ],\n) <fig:rect>\nAfter.\n";
    let caption_boundary = source
        .find("],\n) <fig:rect>")
        .expect("fixture has caption body end");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, caption_boundary)
        .expect("document target query should run");

    assert!(
        target.is_none(),
        "caption trailing whitespace should stay a text-slot placeholder anchor, not select the whole figure: {target:?}"
    );
}

#[test]
fn resolves_invisible_source_boundaries_as_invisible_targets() {
    let source = "#set text(red)\nAlpha\n";
    let set_start = source.find("#set").expect("fixture has set rule");
    let set_end = source.find("\nAlpha").expect("fixture has text after set");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let start_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, set_start)
        .expect("document target query should run")
        .expect("set start target should resolve");
    let end_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, set_end)
        .expect("document target query should run")
        .expect("set end target should resolve");

    assert_eq!(start_target.kind.as_str(), "invisibleSource");
    assert_eq!(end_target.kind.as_str(), "invisibleSource");
    assert_eq!(
        &source[start_target.range.start.offset..start_target.range.end.offset],
        &source[set_start..set_end]
    );
    assert_eq!(
        &source[end_target.range.start.offset..end_target.range.end.offset],
        &source[set_start..set_end]
    );
}

#[test]
fn returns_no_document_target_for_empty_line_gap() {
    let source = "Alpha\n\nBeta\n";
    let empty_line_offset = source.find("\n\n").expect("fixture has empty line") + 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, empty_line_offset)
        .expect("document target query should run");

    assert!(
        target.is_none(),
        "empty line gaps should not be misclassified as text or structure targets: {target:?}"
    );
}

#[test]
fn maps_click_inside_figure_body_to_a_non_collapsed_figure_source_range_with_mixed_text() {
    let source = "#set page(width: 260pt, height: 180pt, margin: 20pt)\n#set text(size: 14pt)\n#figure(\n  rect(width: 60pt, height: 24pt),\n  caption: [Figure caption 图注 mixed 中文 English],\n)\nAfter figure 后续 English.\n";
    let figure_start = source.find("#figure(").expect("fixture has figure call");
    let figure_end = source
        .find("\nAfter figure")
        .expect("fixture has text after figure");
    let rect_start = source.find("rect").expect("fixture has figure body");
    let rect_end = source
        .find(",\n  caption")
        .expect("fixture has caption after figure body");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let rect_start_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, rect_start)
        .expect("figure body start source offset mapping should run");
    let rect_end_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, rect_end)
        .expect("figure body end source offset mapping should run");
    assert_eq!(rect_start_positions.len(), 1);
    assert_eq!(rect_end_positions.len(), 1);

    let hit_x = (rect_start_positions[0].x + rect_end_positions[0].x) / 2.0;
    let hit_y = rect_start_positions[0].y - rect_start_positions[0].height / 2.0;
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: rect_start_positions[0].page_index,
            x: hit_x,
            y: hit_y,
        })
        .expect("figure body mapping request should run")
        .expect("rendered figure body point should map to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, figure_start);
    assert_eq!(resolved.end.offset, figure_end);
    assert_eq!(
        &source[resolved.start.offset..resolved.end.offset],
        "#figure(\n  rect(width: 60pt, height: 24pt),\n  caption: [Figure caption 图注 mixed 中文 English],\n)"
    );
}

#[test]
fn maps_figure_source_range_endpoints_to_rendered_edges_with_mixed_text() {
    let source = "#set page(width: 260pt, height: 180pt, margin: 20pt)\n#set text(size: 14pt)\n#figure(\n  rect(width: 60pt, height: 24pt),\n  caption: [Figure caption 图注 mixed 中文 English],\n)\nAfter figure 后续 English.\n";
    let figure_start = source.find("#figure(").expect("fixture has figure call");
    let figure_end = source
        .find("\nAfter figure")
        .expect("fixture has text after figure");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let start_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, figure_start)
        .expect("figure start source offset mapping should run");
    let end_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, figure_end)
        .expect("figure end source offset mapping should run");

    assert_eq!(start_positions.len(), 1);
    assert_eq!(end_positions.len(), 1);
    assert_eq!(start_positions[0].page_index, end_positions[0].page_index);
    assert!(
        start_positions[0].x < end_positions[0].x,
        "figure start/end should map to distinct horizontal rendered edges: start={:?}, end={:?}",
        start_positions[0],
        end_positions[0],
    );
    assert!(
        start_positions[0].height >= 24.0,
        "figure edge should cover at least the body height: {:?}",
        start_positions[0],
    );
    assert!(
        end_positions[0].height >= 24.0,
        "figure edge should cover at least the body height: {:?}",
        end_positions[0],
    );
}

#[test]
fn maps_cross_line_source_range_to_multiple_rendered_selection_boxes_with_mixed_text() {
    let source = "#set page(width: 260pt, height: 180pt, margin: 20pt)\n#set text(size: 14pt)\nFirst English line.\n第二行中文 mixed English.\n";
    let selection_start = source.find("English").expect("fixture has English text");
    let selection_end = source
        .find(" English.")
        .expect("fixture has second-line English")
        + " English".len();

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, selection_start, selection_end)
        .expect("cross-line source range selection box mapping should run");

    assert!(
        boxes.len() >= 2,
        "cross-line source range should produce at least one rendered box per visual line: {boxes:?}",
    );
    assert!(
        boxes.iter().all(|box_| box_.page_index == 0),
        "fixture should stay on the first page: {boxes:?}",
    );
    assert!(
        boxes
            .iter()
            .all(|box_| box_.width > 0.0 && box_.height > 0.0),
        "selection boxes should have visible bounds: {boxes:?}",
    );
    assert!(
        boxes
            .windows(2)
            .any(|pair| (pair[0].y - pair[1].y).abs() > 1.0),
        "cross-line selection boxes should not collapse into one line: {boxes:?}",
    );
}

#[test]
fn suggests_selection_ladder_ranges_from_word_to_mixed_text_source_scope() {
    let source = "#set page(width: 260pt, height: 180pt, margin: 20pt)\n#set text(size: 14pt)\n中文段落 English mixed words.\n";
    let selection_start = source.find("English").expect("fixture has English text");
    let selection_end = selection_start + "English".len();
    let paragraph_start = source.find("中文段落").expect("fixture has Chinese text");
    let paragraph_end = source
        .find(" words.")
        .expect("fixture has trailing English text")
        + " words.".len();

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, selection_start, selection_end)
        .expect("selection ladder request should run");

    assert!(
        ranges.iter().any(|range| {
            range.file_path == MAIN_FILE
                && range.start.offset <= paragraph_start
                && paragraph_end <= range.end.offset
        }),
        "selection ladder should include an enclosing source range for the mixed Chinese/English paragraph: {ranges:?}",
    );
    assert!(
        ranges.iter().all(|range| {
            range.file_path == MAIN_FILE
                && (range.start.offset < selection_start || selection_end < range.end.offset)
        }),
        "selection ladder candidates should be larger than the current word selection: {ranges:?}",
    );
}

#[test]
fn suggests_selection_ladder_from_figure_caption_text_to_figure_call() {
    let source = "#set page(width: 260pt, height: 180pt, margin: 20pt)\n#figure(\n  rect(width: 40pt, height: 20pt),\n  caption: [图注 English mixed],\n)\nAfter figure.\n";
    let selection_start = source.find("English").expect("fixture has English text");
    let selection_end = selection_start + "English".len();
    let figure_start = source.find("#figure(").expect("fixture has figure call");
    let figure_end = source
        .find("\nAfter figure.")
        .expect("fixture has text after figure");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, selection_start, selection_end)
        .expect("selection ladder request should run");

    assert!(
        ranges.iter().any(|range| {
            if range.file_path != MAIN_FILE {
                return false;
            }
            let candidate = &source[range.start.offset..range.end.offset];
            range.start.offset == figure_start
                && figure_end <= range.end.offset
                && candidate.contains("rect(width: 40pt, height: 20pt)")
                && candidate.contains("caption: [图注 English mixed]")
                && !candidate.contains("After figure")
        }),
        "selection ladder should include a bounded figure call candidate from mixed caption text: {ranges:?}",
    );
}

#[test]
fn compiles_cached_preview_package_showybox_fixture() {
    let source = "#import \"@preview/showybox:2.0.4\": showybox\n#set page(width: 260pt, height: 160pt, margin: 16pt)\n#showybox(title: [INFO])[\n  中文 package body with English text.\n]\n";
    let body_start = source.find("中文").expect("fixture has Chinese body text");
    let body_offset = source.find("English").expect("fixture has English text");
    let body_end = source
        .find("\n]\n")
        .expect("fixture has package body closing bracket");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached @preview package fixture should compile");
    let pages = snapshot
        .render_svg_pages()
        .expect("compiled package fixture should render SVG pages");

    assert_eq!(pages.len(), 1);

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, body_start, body_end)
        .expect("package body source range should map to rendered selection boxes");
    assert!(
        boxes
            .iter()
            .any(|box_| box_.width > 0.0 && box_.height > 0.0),
        "package body range should produce visible selection boxes: {boxes:?}",
    );

    let probe = snapshot
        .probe_point_for_source_offset(MAIN_FILE, body_offset)
        .expect("package body source offset should map to a rendered point");
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: probe.page_index,
            x: probe.x,
            y: probe.y,
        })
        .expect("package output hit should resolve to a source range")
        .expect("package output hit should resolve to a non-empty source range");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        body_start <= resolved.start.offset
            && resolved.start.offset <= body_end
            && body_start <= resolved.end.offset
            && resolved.end.offset <= body_end,
        "package output source range should stay inside the package body text: {resolved:?}",
    );
}

#[test]
fn compiles_cached_preview_package_cetz_fixture_with_mixed_text() {
    let source = "#import \"@preview/cetz:0.4.2\": canvas, draw\n#set page(width: 260pt, height: 160pt, margin: 16pt)\n#canvas(length: 1cm, {\n  import draw: *\n  rect((-1, -0.6), (5, 0.9), stroke: blue + 1pt)\n  content((0, 0), [中文 CeTZ English label])\n})\n";
    let label_start = source.find("中文").expect("fixture has Chinese label text");
    let label_offset = source.find("English").expect("fixture has English text");
    let label_end = label_start + "中文 CeTZ English label".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached CeTZ preview package fixture should compile");
    let pages = snapshot
        .render_svg_pages()
        .expect("compiled CeTZ package fixture should render SVG pages");

    assert_eq!(pages.len(), 1);

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, label_start, label_end)
        .expect("CeTZ label source range should map to rendered selection boxes");
    assert!(
        boxes
            .iter()
            .any(|box_| box_.width > 0.0 && box_.height > 0.0),
        "CeTZ label range should produce visible selection boxes: {boxes:?}",
    );

    let probe = snapshot
        .probe_point_for_source_offset(MAIN_FILE, label_offset)
        .expect("CeTZ label source offset should map to a rendered point");
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: probe.page_index,
            x: probe.x,
            y: probe.y,
        })
        .expect("CeTZ output hit should resolve to a source range")
        .expect("CeTZ output hit should resolve to a non-empty source range");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        label_start <= resolved.start.offset
            && resolved.start.offset <= label_end
            && label_start <= resolved.end.offset
            && resolved.end.offset <= label_end,
        "CeTZ output source range should stay inside the mixed label text: {resolved:?}",
    );
}

#[test]
fn suggests_selection_ladder_from_cetz_label_to_bounded_canvas_call() {
    let source = "#import \"@preview/cetz:0.4.2\": canvas, draw\n#set page(width: 260pt, height: 180pt, margin: 16pt)\n#canvas(length: 1cm, {\n  import draw: *\n  rect((-1, -0.6), (5, 0.9), stroke: blue + 1pt)\n  content((0, 0), [中文 CeTZ English label])\n})\nAfter canvas.\n";
    let label_offset = source.find("English").expect("fixture has English text");
    let canvas_start = source
        .find("canvas(length")
        .expect("fixture has canvas call");
    let canvas_end = source
        .find("\nAfter canvas.")
        .expect("fixture has text after canvas");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached CeTZ preview package fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, label_offset, label_offset + "English".len())
        .expect("CeTZ selection ladder request should run");

    assert!(
        ranges.iter().any(|range| {
            if range.file_path != MAIN_FILE
                || canvas_start < range.start.offset
                || range.end.offset < canvas_end
            {
                return false;
            }
            let candidate = &source[range.start.offset..range.end.offset];
            candidate.contains("rect((-1, -0.6), (5, 0.9)")
                && candidate.contains("content((0, 0), [中文 CeTZ English label])")
                && !candidate.contains("After canvas")
        }),
        "CeTZ selection ladder should include the bounded canvas call without swallowing following text: {ranges:?}",
    );
}

#[test]
fn compiles_cached_preview_package_fletcher_fixture_with_mixed_text() {
    let source = "#import \"@preview/fletcher:0.5.8\" as fletcher: diagram, node, edge\n#set page(width: 260pt, height: 160pt, margin: 16pt)\n#diagram(\n  node-stroke: 1pt,\n  spacing: (2cm, 1.2cm),\n  node((0, 0), [中文 Fletcher English node], shape: rect, fill: rgb(\"#E3F2FD\")),\n  node((1, 0), [Target], shape: rect, fill: rgb(\"#C8E6C9\")),\n  edge((0, 0), (1, 0), \"->\", label: [flow]),\n)\n";
    let label_start = source
        .find("中文")
        .expect("fixture has Chinese Fletcher node text");
    let label_offset = source.find("English").expect("fixture has English text");
    let label_end = label_start + "中文 Fletcher English node".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached Fletcher preview package fixture should compile");
    let pages = snapshot
        .render_svg_pages()
        .expect("compiled Fletcher package fixture should render SVG pages");

    assert_eq!(pages.len(), 1);

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, label_start, label_end)
        .expect("Fletcher node source range should map to rendered selection boxes");
    assert!(
        boxes
            .iter()
            .any(|box_| box_.width > 0.0 && box_.height > 0.0),
        "Fletcher node range should produce visible selection boxes: {boxes:?}",
    );

    let probe = snapshot
        .probe_point_for_source_offset(MAIN_FILE, label_offset)
        .expect("Fletcher node source offset should map to a rendered point");
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: probe.page_index,
            x: probe.x,
            y: probe.y,
        })
        .expect("Fletcher output hit should resolve to a source range")
        .expect("Fletcher output hit should resolve to a non-empty source range");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        label_start <= resolved.start.offset
            && resolved.start.offset <= label_end
            && label_start <= resolved.end.offset
            && resolved.end.offset <= label_end,
        "Fletcher output source range should stay inside the mixed node text: {resolved:?}",
    );
}

#[test]
fn suggests_selection_ladder_from_fletcher_label_to_bounded_diagram_call() {
    let source = "#import \"@preview/fletcher:0.5.8\" as fletcher: diagram, node, edge\n#set page(width: 260pt, height: 180pt, margin: 16pt)\n#diagram(\n  node-stroke: 1pt,\n  spacing: (2cm, 1.2cm),\n  node((0, 0), [中文 Fletcher English node], shape: rect, fill: rgb(\"#E3F2FD\")),\n  node((1, 0), [Target], shape: rect, fill: rgb(\"#C8E6C9\")),\n  edge((0, 0), (1, 0), \"->\", label: [flow]),\n)\nAfter diagram.\n";
    let label_offset = source.find("English").expect("fixture has English text");
    let diagram_start = source.find("diagram(").expect("fixture has diagram call");
    let diagram_end = source
        .find("\nAfter diagram.")
        .expect("fixture has text after diagram");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached Fletcher preview package fixture should compile");
    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, label_offset, label_offset + "English".len())
        .expect("Fletcher selection ladder request should run");

    assert!(
        ranges.iter().any(|range| {
            if range.file_path != MAIN_FILE
                || diagram_start < range.start.offset
                || range.end.offset < diagram_end
            {
                return false;
            }
            let candidate = &source[range.start.offset..range.end.offset];
            candidate.contains("node((0, 0), [中文 Fletcher English node]")
                && candidate.contains("edge((0, 0), (1, 0)")
                && !candidate.contains("After diagram")
        }),
        "Fletcher selection ladder should include the bounded diagram call without swallowing following text: {ranges:?}",
    );
}

#[test]
fn compiles_cached_preview_package_theorion_fixture_with_mixed_body() {
    let source = "#import \"@preview/theorion:0.4.0\": *\n#show: show-theorion\n#set page(width: 280pt, height: 180pt, margin: 16pt)\n#theorem(title: \"中文 English theorem title\")[\n  中文 theorem body with English text.\n]\nAfter theorem.\n";
    let body_start = source
        .find("中文 theorem body")
        .expect("fixture has Chinese theorem body text");
    let body_offset = source
        .find("English text")
        .expect("fixture has English body text");
    let body_end = body_start + "中文 theorem body with English text.".len();
    let theorem_start = source.find("theorem(").expect("fixture has theorem call");
    let theorem_end = source
        .find("\nAfter theorem.")
        .expect("fixture has text after theorem");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached Theorion preview package fixture should compile");
    let pages = snapshot
        .render_svg_pages()
        .expect("compiled Theorion package fixture should render SVG pages");

    assert_eq!(pages.len(), 1);

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, body_start, body_end)
        .expect("Theorion body source range should map to rendered selection boxes");
    assert!(
        boxes
            .iter()
            .any(|box_| box_.width > 0.0 && box_.height > 0.0),
        "Theorion body range should produce visible selection boxes: {boxes:?}",
    );

    let probe = snapshot
        .probe_point_for_source_offset(MAIN_FILE, body_offset)
        .expect("Theorion body source offset should map to a rendered point");
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: probe.page_index,
            x: probe.x,
            y: probe.y,
        })
        .expect("Theorion output hit should resolve to a source range")
        .expect("Theorion output hit should resolve to a non-empty source range");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        body_start <= resolved.start.offset
            && resolved.start.offset <= body_end
            && body_start <= resolved.end.offset
            && resolved.end.offset <= body_end,
        "Theorion output source range should stay inside the mixed theorem body: {resolved:?}",
    );

    let ranges = snapshot
        .selection_ladder_for_source_range(MAIN_FILE, body_offset, body_offset + "English".len())
        .expect("Theorion selection ladder request should run");
    assert!(
        ranges.iter().any(|range| {
            range.file_path == MAIN_FILE
                && range.start.offset <= theorem_start
                && theorem_end <= range.end.offset
                && source[range.start.offset..range.end.offset]
                    .contains("中文 English theorem title")
                && source[range.start.offset..range.end.offset]
                    .contains("中文 theorem body with English text.")
                && !source[range.start.offset..range.end.offset].contains("After theorem")
        }),
        "Theorion selection ladder should include the bounded theorem call: {ranges:?}",
    );
}

#[test]
fn compiles_cached_preview_package_touying_fixture_with_mixed_slide_content() {
    let source = "#import \"@preview/touying:0.7.3\": *\n#import themes.simple: *\n#show: simple-theme.with(\n  aspect-ratio: \"16-9\",\n  config-page(width: 320pt, height: 180pt),\n)\n#set text(size: 12pt)\n= 中文 Touying English Deck\n== 中文 First English Slide\n中文 Touying English first slide body.\n== Second Slide\nSecond Touying English slide body.\n";
    let first_body_start = source
        .find("中文 Touying English first")
        .expect("fixture has first slide body");
    let first_body_offset = source
        .find("English first")
        .expect("fixture has first slide English text");
    let first_body_end = first_body_start + "中文 Touying English first slide body.".len();
    let second_body_offset = source
        .find("English slide body")
        .expect("fixture has second slide English text");
    let second_body_start = source
        .find("Second Touying English slide body.")
        .expect("fixture has second slide body");
    let second_body_end = second_body_start + "Second Touying English slide body.".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached Touying preview package fixture should compile");
    let pages = snapshot
        .render_svg_pages()
        .expect("compiled Touying package fixture should render SVG pages");

    assert!(
        pages.len() >= 2,
        "Touying heading-based fixture should render multiple slide pages"
    );

    let first_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, first_body_offset)
        .expect("Touying first slide source offset should map to rendered positions");
    let second_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, second_body_offset)
        .expect("Touying second slide source offset should map to rendered positions");

    assert!(
        !first_positions.is_empty() && !second_positions.is_empty(),
        "Touying slide body offsets should map to rendered positions"
    );
    assert!(
        first_positions[0].page_index < second_positions[0].page_index,
        "different Touying slide bodies should map to increasing page indexes: first={first_positions:?}, second={second_positions:?}",
    );

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, first_body_start, first_body_end)
        .expect("Touying first slide source range should map to rendered selection boxes");
    assert!(
        boxes
            .iter()
            .any(|box_| box_.page_index == first_positions[0].page_index
                && box_.width > 0.0
                && box_.height > 0.0),
        "Touying first slide range should produce visible selection boxes on its slide page: {boxes:?}",
    );
    assert!(
        boxes
            .iter()
            .all(|box_| box_.page_index == first_positions[0].page_index),
        "Touying first slide body range should not include unrelated boxes from title or other slide pages: {boxes:?}",
    );

    let second_boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, second_body_start, second_body_end)
        .expect("Touying second slide source range should map to rendered selection boxes");
    assert!(
        second_boxes
            .iter()
            .any(|box_| box_.page_index == second_positions[0].page_index
                && box_.width > 0.0
                && box_.height > 0.0),
        "Touying second slide range should produce visible selection boxes on its slide page: {second_boxes:?}",
    );
    assert!(
        second_boxes
            .iter()
            .all(|box_| box_.page_index == second_positions[0].page_index),
        "Touying second slide body range should not include unrelated boxes from other slide pages: {second_boxes:?}",
    );

    let probe = snapshot
        .probe_point_for_source_offset(MAIN_FILE, first_body_offset)
        .expect("Touying first slide source offset should map to a rendered point");
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: probe.page_index,
            x: probe.x,
            y: probe.y,
        })
        .expect("Touying output hit should resolve to a source range")
        .expect("Touying output hit should resolve to a non-empty source range");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        first_body_start <= resolved.start.offset
            && resolved.start.offset <= first_body_end
            && first_body_start <= resolved.end.offset
            && resolved.end.offset <= first_body_end,
        "Touying output source range should stay inside the mixed first slide body: {resolved:?}",
    );

    let second_probe = snapshot
        .probe_point_for_source_offset(MAIN_FILE, second_body_offset)
        .expect("Touying second slide source offset should map to a rendered point");
    let second_resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: second_probe.page_index,
            x: second_probe.x,
            y: second_probe.y,
        })
        .expect("Touying second slide output hit should resolve to a source range")
        .expect("Touying second slide output hit should resolve to a non-empty source range");

    assert_eq!(second_resolved.file_path, MAIN_FILE);
    assert!(
        second_body_start <= second_resolved.start.offset
            && second_resolved.start.offset <= second_body_end
            && second_body_start <= second_resolved.end.offset
            && second_resolved.end.offset <= second_body_end,
        "Touying output source range should stay inside the second slide body: {second_resolved:?}",
    );
}

#[test]
fn compiles_cached_preview_package_cetz_plot_fixture_with_mixed_labels() {
    let source = "#import \"@preview/cetz:0.4.2\": canvas\n#import \"@preview/cetz-plot:0.1.3\": plot\n#set page(width: 280pt, height: 200pt, margin: 14pt)\n#canvas({\n  plot.plot(\n    size: (4.5, 2.6),\n    x-min: 0,\n    x-max: 3,\n    y-min: 0,\n    y-max: 9,\n    x-tick-step: 1,\n    y-tick-step: 3,\n    x-label: [中文 X English axis],\n    y-label: [English Y 中文 axis],\n    legend: \"north-west\",\n    {\n      plot.add(\n        ((0, 0), (1, 1), (2, 4), (3, 9)),\n        style: (stroke: blue + 1pt),\n        mark: \"o\",\n        label: [中文 Plot English curve],\n      )\n    },\n  )\n})\n";
    let label_start = source
        .find("中文 Plot English curve")
        .expect("fixture has mixed cetz-plot legend label");
    let label_offset = source
        .find("English curve")
        .expect("fixture has English text after Chinese in cetz-plot label");
    let label_end = label_start + "中文 Plot English curve".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached cetz-plot preview package fixture should compile");
    let pages = snapshot
        .render_svg_pages()
        .expect("compiled cetz-plot package fixture should render SVG pages");

    assert!(!pages.is_empty(), "cetz-plot fixture should render a page");

    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, label_offset)
        .expect("cetz-plot mixed legend label source offset should map to rendered positions");
    assert!(
        !positions.is_empty(),
        "cetz-plot mixed legend label offset should map to rendered positions",
    );

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, label_start, label_end)
        .expect("cetz-plot mixed legend label source range should map to rendered selection boxes");
    assert!(
        boxes
            .iter()
            .any(|box_| box_.page_index == positions[0].page_index
                && box_.width > 0.0
                && box_.height > 0.0),
        "cetz-plot mixed legend label range should produce visible selection boxes: {boxes:?}",
    );

    let probe = snapshot
        .probe_point_for_source_offset(MAIN_FILE, label_offset)
        .expect("cetz-plot mixed legend label source offset should map to a rendered point");
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: probe.page_index,
            x: probe.x,
            y: probe.y,
        })
        .expect("cetz-plot output hit should resolve to a source range")
        .expect("cetz-plot output hit should resolve to a non-empty source range");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        label_start <= resolved.start.offset
            && resolved.start.offset <= label_end
            && label_start <= resolved.end.offset
            && resolved.end.offset <= label_end,
        "cetz-plot output source range should stay inside the mixed legend label: {resolved:?}",
    );
}

#[test]
fn compiles_cached_preview_package_lilaq_fixture_with_mixed_labels() {
    let source = "#import \"@preview/lilaq:0.6.0\" as lq\n#set page(width: 300pt, height: 220pt, margin: 14pt)\n#lq.diagram(\n  width: 7cm,\n  height: 4.2cm,\n  title: [中文 Lilaq English Chart],\n  xlabel: [English X 中文 axis],\n  ylabel: [中文 Y English axis],\n  legend: (position: top),\n  xlim: (0, 3),\n  ylim: (0, 9),\n  lq.plot(\n    (0, 1, 2, 3),\n    (0, 1, 4, 9),\n    mark: \"o\",\n    color: blue,\n    label: [中文 Lilaq English series],\n  ),\n)\n";
    let label_start = source
        .find("中文 Lilaq English series")
        .expect("fixture has mixed Lilaq legend label");
    let label_offset = source
        .find("English series")
        .expect("fixture has English text after Chinese in Lilaq label");
    let label_end = label_start + "中文 Lilaq English series".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);

    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached Lilaq preview package fixture should compile");
    let pages = snapshot
        .render_svg_pages()
        .expect("compiled Lilaq package fixture should render SVG pages");

    assert!(!pages.is_empty(), "Lilaq fixture should render a page");

    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, label_offset)
        .expect("Lilaq mixed legend label source offset should map to rendered positions");
    assert!(
        !positions.is_empty(),
        "Lilaq mixed legend label offset should map to rendered positions",
    );

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, label_start, label_end)
        .expect("Lilaq mixed legend label source range should map to rendered selection boxes");
    assert!(
        boxes
            .iter()
            .any(|box_| box_.page_index == positions[0].page_index
                && box_.width > 0.0
                && box_.height > 0.0),
        "Lilaq mixed legend label range should produce visible selection boxes: {boxes:?}",
    );

    let probe = snapshot
        .probe_point_for_source_offset(MAIN_FILE, label_offset)
        .expect("Lilaq mixed legend label source offset should map to a rendered point");
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: probe.page_index,
            x: probe.x,
            y: probe.y,
        })
        .expect("Lilaq output hit should resolve to a source range")
        .expect("Lilaq output hit should resolve to a non-empty source range");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(
        label_start <= resolved.start.offset
            && resolved.start.offset <= label_end
            && label_start <= resolved.end.offset
            && resolved.end.offset <= label_end,
        "Lilaq output source range should stay inside the mixed legend label: {resolved:?}",
    );
}

#[test]
fn workspace_root_files_do_not_fall_back_to_disk_when_missing_from_memory_workspace() {
    let temp_dir = TempTestDir::new("tylina-memory-workspace");
    let main_file = temp_dir.path().join("main.typ");
    let disk_dep = temp_dir.path().join("dep.typ");
    fs::write(&disk_dep, "#let value = [disk fallback]\n")
        .expect("disk fixture should be writable");

    let workspace = MemoryWorkspace::new(temp_dir.path(), &main_file)
        .with_file(&main_file, "#import \"dep.typ\": value\n#value\n");
    let err = match TinymistSourceMapper::compile(workspace) {
        Ok(_) => panic!("missing memory file inside workspace root must not fall back to disk"),
        Err(err) => err,
    };

    assert!(
        err.to_string().contains("dep.typ"),
        "error should mention the missing imported file: {err}",
    );
}

#[test]
fn session_reuses_tinymist_universe_across_source_updates() {
    let source = "#set page(margin: 20pt)\nBefore text.\n";
    let updated_source = "#set page(margin: 20pt)\nAfter text.\n";
    let after_offset = updated_source
        .find("After")
        .expect("fixture has updated text");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let mut session = TinymistSourceSession::new(workspace).expect("session should start");

    let first_snapshot = session.compile().expect("initial source should compile");
    assert!(
        !first_snapshot
            .rendered_positions_for_source_offset(MAIN_FILE, source.find("Before").unwrap())
            .expect("initial mapping should run")
            .is_empty()
    );

    session
        .update_file(MAIN_FILE, updated_source)
        .expect("session should accept a memory file update");
    let updated_snapshot = session.compile().expect("updated source should compile");
    let positions = updated_snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, after_offset)
        .expect("updated mapping should run");

    assert!(
        !positions.is_empty(),
        "updated source should map through the same Tinymist session",
    );
}

struct TempTestDir {
    path: PathBuf,
}

impl TempTestDir {
    fn new(prefix: &str) -> Self {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock should be after Unix epoch")
            .as_nanos();
        let path = std::env::temp_dir().join(format!("{prefix}-{}-{unique}", std::process::id()));
        fs::create_dir_all(&path).expect("temporary test directory should be creatable");
        Self { path }
    }

    fn path(&self) -> &std::path::Path {
        &self.path
    }
}

impl Drop for TempTestDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

#[test]
fn session_compile_uses_updated_source_after_memory_file_changes() {
    let source = "#set page(margin: 20pt)\nOne page.\n";
    let updated_source = "#set page(margin: 20pt)\nFirst page.\n#pagebreak()\nSecond page.\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let mut session = TinymistSourceSession::new(workspace).expect("session should start");

    let first_snapshot = session.compile().expect("initial source should compile");
    assert_eq!(
        first_snapshot
            .render_svg_pages()
            .expect("initial render should succeed")
            .len(),
        1
    );

    session
        .update_file(MAIN_FILE, updated_source)
        .expect("session should accept a memory file update");
    let updated_snapshot = session.compile().expect("updated source should compile");

    assert_eq!(
        updated_snapshot
            .render_svg_pages()
            .expect("updated render should succeed")
            .len(),
        2,
        "updated source should be compiled through the same session, not stale artifact reuse",
    );
}
