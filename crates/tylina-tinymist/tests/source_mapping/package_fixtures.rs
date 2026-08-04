use super::*;

#[test]
fn maps_a_touying_reference_source_range_to_its_rendered_label() {
    let source = "#import \"@preview/touying:0.7.4\": *\n#import themes.simple: *\n#import \"@preview/theorion:0.6.0\": *\n#show: show-theorion\n#show: simple-theme\n#set heading(numbering: \"1.1\")\n= Section\n== First\n@cor_largest_prime shows the result.\n#corollary[There is no largest prime.] <cor_largest_prime>\n";
    let start = source
        .find("@cor_largest_prime")
        .expect("fixture has reference");
    let end = start + "@cor_largest_prime".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot =
        TinymistSourceMapper::compile(workspace).expect("Touying reference fixture should compile");

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, start, end)
        .expect("Touying reference mapping should run");

    assert!(
        boxes
            .iter()
            .any(|box_| box_.width > 0.0 && box_.height > 0.0),
        "Touying reference source range should produce visible boxes: {boxes:?}",
    );
}

#[test]
fn maps_the_touying_complex_reference_source_range_to_rendered_output() {
    let source =
        include_str!("../../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    let start = source
        .find("@cor_largest_prime")
        .expect("fixture has reference");
    let end = start + "@cor_largest_prime".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot =
        TinymistSourceMapper::compile(workspace).expect("complex Touying fixture should compile");

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, start, end)
        .expect("complex Touying reference mapping should run");

    assert!(
        boxes
            .iter()
            .any(|box_| box_.width > 0.0 && box_.height > 0.0),
        "complex Touying reference should produce visible boxes: {boxes:?}",
    );
}

#[test]
fn keeps_touying_animation_controls_presentable_during_document_navigation() {
    let source =
        include_str!("../../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    let math_start = source
        .find("$\n  f(x) &= pause")
        .expect("fixture has animated math");
    let math_end = source[math_start..]
        .find("\n$\n")
        .map(|offset| math_start + offset + "\n$".len())
        .expect("fixture has animated math end");
    let control_start = source
        .find("#meanwhile\n\nHere")
        .expect("fixture has animation control");
    let control_end = control_start + "#meanwhile".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot =
        TinymistSourceMapper::compile(workspace).expect("complex Touying fixture should compile");

    let mut resolved_control = false;
    for candidate_offset in math_end..=control_start {
        let Some(target) = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                candidate_offset,
                Some(DocumentTargetContext {
                    selected_start_offset: math_start,
                    selected_end_offset: math_end,
                    origin_start_offset: Some(math_end),
                    origin_end_offset: Some(math_end),
                    direction: DocumentTargetDirection::Down,
                    intent: None,
                }),
            )
            .expect("navigation target query should run")
        else {
            continue;
        };
        resolved_control |=
            target.range.start.offset == control_start && target.range.end.offset == control_end;
        if target.range.start.offset == control_start && target.range.end.offset == control_end {
            assert_eq!(target.kind, DocumentTargetKind::InvisibleSource);
        }
        let boxes = snapshot
            .rendered_selection_boxes_for_source_range(
                MAIN_FILE,
                target.range.start.offset,
                target.range.end.offset,
            )
            .expect("animation control selection mapping should run");
        assert!(
            target.kind != DocumentTargetKind::VisibleStructure || !boxes.is_empty(),
            "a visible structure target must have presentable geometry: candidate={candidate_offset}, target={target:?}, boxes={boxes:?}",
        );
    }
    assert!(
        resolved_control,
        "navigation should resolve the animation control"
    );
}

#[test]
fn keeps_non_rendered_touying_content_invisible_during_document_navigation() {
    let source =
        include_str!("../../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    let speaker_start = source
        .find("#speaker-note[")
        .expect("fixture has a speaker note");
    let speaker_end = source
        .find("\n\n\n== Complex Animation")
        .expect("fixture has content after the speaker note");
    let selected_offset = speaker_start + 17;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot =
        TinymistSourceMapper::compile(workspace).expect("complex Touying fixture should compile");
    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            speaker_start + 2,
            Some(DocumentTargetContext {
                selected_start_offset: selected_offset,
                selected_end_offset: selected_offset,
                origin_start_offset: Some(selected_offset),
                origin_end_offset: Some(selected_offset),
                direction: DocumentTargetDirection::Up,
                intent: None,
            }),
        )
        .expect("speaker-note navigation target query should run")
        .expect("speaker-note navigation should resolve a target");
    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(
            MAIN_FILE,
            target.range.start.offset,
            target.range.end.offset,
        )
        .expect("speaker-note selection mapping should run");

    assert_eq!(target.range.start.offset, speaker_start);
    assert_eq!(target.range.end.offset, speaker_end);
    assert_eq!(target.kind, DocumentTargetKind::InvisibleSource);
    assert!(
        boxes.is_empty(),
        "speaker notes should not own rendered output: {boxes:?}"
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
fn maps_cached_fletcher_graphical_surface_to_the_complete_diagram_call() {
    let source = "#import \"@preview/fletcher:0.5.8\" as fletcher: diagram, node, edge\n#set page(width: 260pt, height: 160pt, margin: 16pt)\n#diagram(\n  node-stroke: 1pt,\n  spacing: (2cm, 1.2cm),\n  node((0, 0), [Start], shape: rect, fill: rgb(\"#E3F2FD\")),\n  node((1, 0), [Target], shape: rect, fill: rgb(\"#C8E6C9\")),\n  edge((0, 0), (1, 0), \"->\", label: [flow]),\n)\n";
    let call_start = source.find("#diagram").expect("fixture has diagram call");
    let call_end = source.trim_end().len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached Fletcher graphical fixture should compile");
    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, call_start, call_end)
        .expect("complete Fletcher diagram should have selection geometry");
    let diagram_box = boxes
        .iter()
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("Fletcher diagram should have rendered geometry");
    let resolved = snapshot
        .resolve_source_range_at_point_in_files(
            PageHit {
                page_index: diagram_box.page_index,
                x: diagram_box.x + diagram_box.width * 0.35,
                y: diagram_box.y - diagram_box.height * 0.5,
            },
            Some(&[MAIN_FILE.to_string()]),
        )
        .expect("Fletcher graphical hit should run")
        .expect("Fletcher graphical surface should map to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, call_start);
    assert_eq!(resolved.end.offset, call_end);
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
    let theorem_boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, theorem_start - 1, theorem_end)
        .expect("complete Theorion call should map to its generated frame");
    let theorem_box = theorem_boxes
        .iter()
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("complete Theorion call should have generated selection geometry");
    let widest_body = boxes.iter().map(|box_| box_.width).fold(0.0, f64::max);
    assert!(
        theorem_box.width > widest_body && theorem_box.height > boxes[0].height,
        "whole-call selection should cover the theorem frame, not only body glyphs: {theorem_boxes:?} {boxes:?}",
    );
    let frame_hit = snapshot
        .resolve_source_range_at_point_in_files(
            PageHit {
                page_index: theorem_box.page_index,
                x: theorem_box.x + 2.0,
                y: theorem_box.y - theorem_box.height / 2.0,
            },
            Some(&[MAIN_FILE.to_string()]),
        )
        .expect("Theorion frame hit mapping should run")
        .expect("Theorion frame should map to its source call");
    assert_eq!(frame_hit.file_path, MAIN_FILE);
    assert_eq!(frame_hit.start.offset, theorem_start - 1);
    assert_eq!(frame_hit.end.offset, theorem_end);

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
fn maps_each_page_of_a_breakable_generated_block_to_the_complete_call() {
    let source = "#import \"@preview/theorion:0.4.0\": *\n#show: show-theorion\n#set page(width: 220pt, height: 110pt, margin: 12pt)\n#theorem(title: \"Long generated theorem\")[\n  First generated paragraph fills the theorem surface.\n\n  Second generated paragraph continues the same theorem.\n\n  Third generated paragraph continues the same theorem.\n\n  Fourth generated paragraph continues the same theorem.\n\n  Fifth generated paragraph closes the theorem.\n]\nAfter theorem.\n";
    let call_start = source.find("#theorem").expect("fixture has theorem call");
    let call_end = source
        .find("\nAfter theorem.")
        .expect("fixture has text after theorem");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("breakable generated theorem fixture should compile");

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, call_start, call_end)
        .expect("generated theorem range mapping should run");
    let last_page = boxes
        .iter()
        .map(|box_| box_.page_index)
        .max()
        .expect("generated theorem should have selection geometry");
    assert!(
        last_page > 0,
        "fixture should span physical pages: {boxes:?}"
    );
    let last_page_box = boxes
        .iter()
        .filter(|box_| box_.page_index == last_page)
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("last theorem page should have selection geometry");

    let resolved = snapshot
        .resolve_source_range_at_point_in_files(
            PageHit {
                page_index: last_page,
                x: last_page_box.x + 2.0,
                y: last_page_box.y - last_page_box.height / 2.0,
            },
            Some(&[MAIN_FILE.to_string()]),
        )
        .expect("last-page generated surface hit should run")
        .expect("last-page generated surface should map to its source call");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, call_start);
    assert_eq!(resolved.end.offset, call_end);

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            call_start + 1,
            Some(DocumentTargetContext {
                selected_start_offset: call_start,
                selected_end_offset: call_end,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Point),
            }),
        )
        .expect("MiTeX call target mapping should run")
        .expect("MiTeX call should be a document target");
    assert_eq!(target.kind, DocumentTargetKind::VisibleStructure);
    assert_eq!(target.range.start.offset, call_start);
    assert_eq!(target.range.end.offset, call_end);
}

#[test]
fn maps_cached_mitex_output_to_the_complete_call_geometry_and_source() {
    let source = "#import \"@preview/mitex:0.2.7\": mitex\n#set page(width: 260pt, height: 180pt, margin: 20pt)\n#mitex(`x^2 + y^2`)\nAfter equation.\n";
    let call_start = source.find("#mitex").expect("fixture has MiTeX call");
    let call_end = source
        .find("\nAfter equation.")
        .expect("fixture has text after MiTeX call");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("cached MiTeX preview package fixture should compile");

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, call_start, call_end)
        .expect("MiTeX call selection box mapping should run");
    let box_ = boxes
        .iter()
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("MiTeX call should have rendered selection geometry");
    assert!(box_.width > 0.0 && box_.height > 0.0);
    let after_start = source
        .find("After equation.")
        .expect("fixture has trailing text");
    let after_boxes = snapshot
        .rendered_selection_boxes_for_source_range(
            MAIN_FILE,
            after_start,
            after_start + "After equation.".len(),
        )
        .expect("trailing text selection box mapping should run");
    assert!(
        after_boxes.iter().all(|after| box_.y < after.y),
        "MiTeX call geometry must stay above the following paragraph: {boxes:?} {after_boxes:?}",
    );

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: box_.page_index,
            x: box_.x + box_.width / 2.0,
            y: box_.y - box_.height / 2.0,
        })
        .expect("MiTeX output hit mapping should run")
        .expect("MiTeX output should map to source");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, call_start);
    assert_eq!(resolved.end.offset, call_end);
}

#[test]
fn keeps_nested_generated_selection_geometry_inside_its_source_structure() {
    let source = "#import \"@preview/mitex:0.2.7\": mitex\n#set page(width: 280pt, height: 180pt, margin: 20pt)\n#rect(width: 180pt, height: 64pt, inset: 12pt, stroke: 1pt)[\n  #mitex(`x^2 + y^2`)\n]\nAfter equation.\n";
    let outer_start = source.find("#rect").expect("fixture has outer rect");
    let outer_end = source
        .find("\nAfter equation.")
        .expect("fixture has text after outer rect");
    let inner_start = source
        .find("#mitex")
        .expect("fixture has nested MiTeX call");
    let inner_end = source
        .find("\n]\nAfter equation.")
        .expect("fixture has outer content close");
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .expect("nested MiTeX fixture should compile");

    let outer_boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, outer_start, outer_end)
        .expect("outer rect should have selection geometry");
    let inner_boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, inner_start, inner_end)
        .expect("nested MiTeX call should have selection geometry");
    let outer_width = outer_boxes
        .iter()
        .map(|box_| box_.width)
        .fold(0.0, f64::max);
    let inner_width = inner_boxes
        .iter()
        .map(|box_| box_.width)
        .fold(0.0, f64::max);

    assert!(
        inner_width > 0.0,
        "nested MiTeX selection must remain visible"
    );
    assert!(
        inner_width + 20.0 < outer_width,
        "nested MiTeX selection must not absorb the outer rect: {inner_boxes:?} {outer_boxes:?}",
    );

    let inner_box = inner_boxes
        .iter()
        .max_by(|left, right| (left.width * left.height).total_cmp(&(right.width * right.height)))
        .expect("nested MiTeX call should have rendered selection geometry");
    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: inner_box.page_index,
            x: inner_box.x + inner_box.width / 2.0,
            y: inner_box.y - inner_box.height / 2.0,
        })
        .expect("nested MiTeX output hit mapping should run")
        .expect("nested MiTeX output should map to source");
    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, inner_start);
    assert_eq!(resolved.end.offset, inner_end);
}

#[test]
fn does_not_conflate_repeated_generated_calls_without_unique_semantic_provenance() {
    let source = "#import \"@preview/mitex:0.2.7\": mitex\n#set page(width: 260pt, height: 180pt, margin: 20pt)\n#mitex(`x^2 + y^2`)\n#v(24pt)\n#mitex(`x^2 + y^2`)\nAfter equations.\n";
    let first_start = source.find("#mitex").expect("fixture has first MiTeX call");
    let first_end = source.find("\n#v").expect("fixture has spacer");
    let second_start = source
        .rfind("#mitex")
        .expect("fixture has second MiTeX call");
    let second_end = source
        .find("\nAfter equations.")
        .expect("fixture has trailing text");
    let snapshot = TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .expect("repeated MiTeX fixture should compile");

    for (start, end) in [(first_start, first_end), (second_start, second_end)] {
        let boxes = snapshot
            .rendered_selection_boxes_for_source_range(MAIN_FILE, start, end)
            .expect("ambiguous MiTeX selection mapping should run");
        assert!(
            boxes.is_empty(),
            "identical generated calls must not highlight both visual occurrences: {boxes:?}",
        );
    }
}

#[test]
fn compiles_cached_preview_package_touying_fixture_with_mixed_slide_content() {
    let source = include_str!("../fixtures/touying-skill.typ");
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
        pages.len() >= 3,
        "current Touying Skill fixture should render slides and a reveal"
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
