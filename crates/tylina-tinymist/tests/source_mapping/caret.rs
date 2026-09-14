use super::*;

#[test]
fn markup_escape_caret_advances_past_the_rendered_glyph() {
    for source in [r"\<", r"\`"] {
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("escape should compile");

        let before = snapshot
            .rendered_positions_for_source_offset(MAIN_FILE, 0)
            .expect("escape start mapping should run")
            .into_iter()
            .find(|position| position.kind == RenderedPositionKind::Text)
            .expect("escape start should have text caret geometry");
        let after_visible = snapshot
            .rendered_positions_for_source_offset(MAIN_FILE, 1)
            .expect("escape visible-side mapping should run")
            .into_iter()
            .find(|position| position.kind == RenderedPositionKind::Text)
            .expect("escape visible side should have text caret geometry");
        let after = snapshot
            .rendered_positions_for_source_offset(MAIN_FILE, source.len())
            .expect("escape end mapping should run")
            .into_iter()
            .find(|position| position.kind == RenderedPositionKind::Text)
            .expect("escape end should have text caret geometry");
        assert!(
            after_visible.x > before.x,
            "{source:?} visible-side caret must follow its rendered glyph: before={before:?}, after={after_visible:?}"
        );
        assert!(
            (after.x - after_visible.x).abs() < 0.001,
            "{source:?} source end and visible side must share the rendered glyph end: visible={after_visible:?}, end={after:?}"
        );
    }
}

#[test]
fn source_backed_inline_marker_projection_has_carets_at_marker_boundaries() {
    for (source, offsets) in [
        (r"\**strong*\*", [0, 3, 9, 12]),
        (r"\__emph_\_", [0, 3, 7, 10]),
        (r"\``raw`\`", [0, 3, 6, 9]),
    ] {
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("projection should compile");

        for offset in offsets {
            let positions = snapshot
                .rendered_positions_for_source_offset(MAIN_FILE, offset)
                .expect("projected marker caret mapping should run");
            assert!(
                !positions.is_empty(),
                "{source:?} marker boundary {offset} should have rendered caret geometry"
            );
            assert!(
                positions
                    .iter()
                    .all(|position| position.kind == RenderedPositionKind::Text),
                "{source:?} marker boundary {offset} should be an editable text caret"
            );
        }
    }
}

#[test]
fn projected_inline_marker_caret_keeps_text_geometry_inside_a_content_block() {
    let source = r##"#block(
  width: 100%,
  inset: 12pt,
  radius: 6pt,
  fill: rgb("#f3f4f6"),
)[
  \**关键词：*\* 简洁、清晰、可持续

  每天推进一点点，让零散的想法逐渐变成完整的作品。
]
"##;
    let marker_start = source
        .find(r"\**关键词")
        .expect("fixture has projected strong marker");
    let content_start = source.find("关键词").expect("fixture has strong content");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("projection should compile");

    let marker_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, marker_start)
        .expect("projected marker caret mapping should run");
    let content_positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, content_start)
        .expect("content caret mapping should run");
    let marker = marker_positions
        .first()
        .expect("projected marker should have caret geometry");
    let content = content_positions
        .first()
        .expect("strong content should have caret geometry");

    assert_eq!(marker.kind, RenderedPositionKind::Text);
    assert!(
        (marker.height - content.height).abs() < 0.5,
        "marker caret must use adjacent text metrics: marker={marker:?}, content={content:?}",
    );
    assert!(
        (marker.y - content.y).abs() < content.height / 2.0,
        "marker caret must stay on the adjacent text row: marker={marker:?}, content={content:?}",
    );
}

#[test]
fn nested_source_backed_inline_marker_projection_has_a_caret_after_inner_pair() {
    for source in [
        r"\**strong with \__emphasis target_\_ inside*\*",
        r#"#set page(width: 12cm, height: 8cm, margin: 1cm)

= Inline markup editing

Normal text before *Strong editable target* after.

Nested \**strong with \__emphasis target_\_ inside*\*.

Raw `inline raw target`.
"#,
    ] {
        let inner_pair_end = source
            .find(" inside")
            .expect("fixture should have text after the inner pair");
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("projection should compile");

        let positions = snapshot
            .rendered_positions_for_source_offset(MAIN_FILE, inner_pair_end)
            .expect("nested projected marker caret mapping should run");
        assert!(
            !positions.is_empty(),
            "{source:?} inner marker exit should have rendered caret geometry"
        );
        assert!(
            positions
                .iter()
                .all(|position| position.kind == RenderedPositionKind::Text),
            "{source:?} inner marker exit should be an editable text caret"
        );
    }
}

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
fn maps_source_offset_to_every_rendered_occurrence_on_the_same_page() {
    let source = "#set page(width: 420pt, height: 800pt, margin: 20pt)\n#outline()\n= Tylina\n= Typst preview sample.\n";
    let heading_offset = source
        .find("Typst preview sample.")
        .expect("fixture has a heading")
        + "Typst ".len();

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, heading_offset)
        .expect("source offset mapping should run");

    assert!(
        positions.len() >= 2,
        "the outline entry and body heading should both keep a caret position: {positions:?}",
    );
    assert!(
        positions.iter().all(|position| position.page_index == 0),
        "the regression requires both rendered occurrences on the same page: {positions:?}",
    );
    assert!(
        positions
            .windows(2)
            .any(|pair| (pair[0].y - pair[1].y).abs() > 1.0),
        "the returned positions should identify distinct rendered occurrences: {positions:?}",
    );
    assert!(
        positions
            .windows(2)
            .any(|pair| pair[0].occurrence_id != pair[1].occurrence_id),
        "outline and body positions must not be collapsed as one soft-wrap occurrence: {positions:?}",
    );
}

#[test]
fn maps_a_soft_wrapped_source_slot_to_one_caret_per_rendered_occurrence() {
    let source = "#set page(width: 360pt, height: 560pt, margin: 22pt)\n\
#set text(size: 10pt)\n\
#block(width: 80pt)[\n\
  #set text(size: 20pt)\n\
  Alpha beta\n\
]\n";
    let beta_start = source.find("beta").expect("fixture has wrapped text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let alpha_box = snapshot
        .rendered_selection_boxes_for_source_range(
            MAIN_FILE,
            source.find("Alpha").expect("fixture has first word"),
            source.find("Alpha").expect("fixture has first word") + "Alpha".len(),
        )
        .expect("first word should map")
        .into_iter()
        .next()
        .expect("first word should render");
    let beta_box = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, beta_start, beta_start + "beta".len())
        .expect("second word should map")
        .into_iter()
        .next()
        .expect("second word should render");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, beta_start)
        .expect("soft-wrap caret mapping should run");

    assert!(
        (alpha_box.y - beta_box.y).abs() > 1.0,
        "the fixture must wrap beta onto another visual row: alpha={alpha_box:?}, beta={beta_box:?}",
    );
    assert_eq!(
        positions.len(),
        2,
        "the provider should retain both true wrap edges"
    );
    assert_eq!(
        positions[0].occurrence_id, positions[1].occurrence_id,
        "both wrap edges must identify the same compiled occurrence: {positions:?}",
    );
    assert_eq!(
        positions
            .iter()
            .map(|position| position.caret_affinity)
            .collect::<Vec<_>>(),
        vec![
            Some(RenderedCaretAffinity::Upstream),
            Some(RenderedCaretAffinity::Downstream),
        ],
        "the two edges must expose their logical caret affinity: {positions:?}",
    );
    assert!(
        (positions[1].x - beta_box.x).abs() < 0.5 && (positions[1].y - beta_box.y).abs() < 0.5,
        "the downstream caret should stay at the wrapped row start: position={:?}, box={beta_box:?}",
        positions[1],
    );
}

#[test]
fn maps_a_syntax_highlighted_raw_caret_once_per_visual_location() {
    let source = "#set page(width: 420pt, height: 320pt, margin: 20pt)\n```typ\n= Foundations\n\n== Why source-first?\n\nThe slide body is ordinary Typst.\n```\n";
    let line_start = source
        .find("= Foundations")
        .expect("fixture has highlighted raw text");

    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let mut carets = Vec::new();
    for caret_offset in line_start..=line_start + "= Foundations".len() {
        let positions = snapshot
            .rendered_positions_for_source_offset(MAIN_FILE, caret_offset)
            .expect("raw caret mapping should run");

        assert_eq!(
            positions.len(),
            1,
            "raw source slot {caret_offset} must not paint duplicate carets at adjacent token frames: {positions:?}",
        );
        assert_eq!(positions[0].kind, RenderedPositionKind::Text);
        carets.push(positions[0]);
    }

    assert!(
        carets.windows(2).all(|pair| pair[0].x < pair[1].x),
        "each successive ASCII source slot should advance through the highlighted raw line: {carets:?}",
    );

    let line_end = line_start + "= Foundations".len();
    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, line_end)
        .expect("raw line-end target mapping should run")
        .expect("the rendered raw line end should remain directly editable");
    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, line_end);
    assert_eq!(target.range.end.offset, line_end);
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
fn maps_empty_document_placeholder_anchor_to_a_text_caret() {
    let source = "\u{00A0}";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, 0)
        .expect("empty document placeholder mapping should run");

    assert!(
        positions
            .iter()
            .any(|position| position.kind == RenderedPositionKind::Text && position.height > 0.0),
        "empty document placeholder should provide a usable text caret: {positions:?}",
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
