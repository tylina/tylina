use super::*;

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

    assert_placeholder_target(target, math_end);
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
    let after_start = source.find("After.").expect("fixture has following text");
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
    for target in [right_after_caption, down_from_caption_start] {
        let target = target.expect("navigation should reach the following rendered text");
        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert!(!target.placeholder_anchor, "unexpected target: {target:#?}");
        assert_eq!(target.range.start.offset, after_start);
        assert_eq!(target.range.end.offset, after_start);
    }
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
    let after_start = source.find("After.").expect("fixture has following text");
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

    let right_after_body =
        right_after_body.expect("Right should reach the following rendered text");
    assert_eq!(right_after_body.kind, DocumentTargetKind::Text);
    assert!(!right_after_body.placeholder_anchor);
    assert_eq!(right_after_body.range.start.offset, after_start);
    assert_eq!(right_after_body.range.end.offset, after_start);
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
fn visible_structure_outer_boundaries_fall_through_to_document_anchors() {
    for expression in ["$x + y$", "#rect(width: 20pt, height: 10pt)"] {
        let source = format!("Before {expression} After\n");
        let structure_start = source.find(expression).expect("fixture has structure");
        let structure_end = structure_start + expression.len();
        let workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.clone());
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let from_right = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                structure_end,
                Some(DocumentTargetContext {
                    selected_start_offset: structure_end + 1,
                    selected_end_offset: structure_end + 1,
                    origin_start_offset: Some(structure_end + 1),
                    origin_end_offset: Some(structure_end + 1),
                    direction: DocumentTargetDirection::Left,
                    intent: None,
                }),
            )
            .expect("left navigation target query should run");
        let from_left = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                structure_start,
                Some(DocumentTargetContext {
                    selected_start_offset: structure_start - 1,
                    selected_end_offset: structure_start - 1,
                    origin_start_offset: Some(structure_start - 1),
                    origin_end_offset: Some(structure_start - 1),
                    direction: DocumentTargetDirection::Right,
                    intent: None,
                }),
            )
            .expect("right navigation target query should run");

        assert_eq!(
            from_right.as_ref().map(|target| target.kind),
            Some(DocumentTargetKind::Text),
            "right boundary target for {expression}: {from_right:?}",
        );
        assert_eq!(
            from_left.as_ref().map(|target| target.kind),
            Some(DocumentTargetKind::Text),
            "left boundary target for {expression}: {from_left:?}",
        );
        assert_placeholder_target(from_right, structure_end);
        assert_placeholder_target(from_left, structure_start);

        let line_source = format!("{expression}\n");
        let line_end = expression.len();
        let line_workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, line_source);
        let line_snapshot =
            TinymistSourceMapper::compile(line_workspace).expect("line fixture should compile");
        let line_end_target = line_snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                line_end,
                Some(DocumentTargetContext {
                    selected_start_offset: line_end + 1,
                    selected_end_offset: line_end + 1,
                    origin_start_offset: Some(line_end + 1),
                    origin_end_offset: Some(line_end + 1),
                    direction: DocumentTargetDirection::Left,
                    intent: None,
                }),
            )
            .expect("line-end navigation target query should run");
        assert_placeholder_target(line_end_target, line_end);
    }
}

#[test]
fn resolves_an_empty_attached_content_block_as_an_editable_structure_slot() {
    let source = "#let lemma(body) = body\n#lemma[]\nAfter.\n";
    let structure_start = source.find("#lemma[]").expect("fixture has lemma call");
    let structure_end = structure_start + "#lemma[]".len();
    let empty_body_offset = structure_end - 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for direction in [
        DocumentTargetDirection::Left,
        DocumentTargetDirection::Right,
        DocumentTargetDirection::Up,
        DocumentTargetDirection::Down,
    ] {
        let candidate_offset = match direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => structure_start,
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => structure_end,
        };
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                candidate_offset,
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
            .expect("empty content should resolve as a text entry");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert!(target.placeholder_anchor);
        assert_eq!(target.range.start.offset, empty_body_offset);
        assert_eq!(target.range.end.offset, empty_body_offset);
    }
}

#[test]
fn line_start_visual_structure_boundaries_select_the_complete_structure() {
    for expression in ["== Title", "#rect(width: 20pt, height: 10pt)"] {
        let source = format!("Before\n\n{expression}\nAfter\n");
        let structure_start = source.find(expression).expect("fixture has structure");
        let workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.clone());
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                structure_start,
                Some(DocumentTargetContext {
                    selected_start_offset: structure_start - 1,
                    selected_end_offset: structure_start - 1,
                    origin_start_offset: Some(structure_start - 1),
                    origin_end_offset: Some(structure_start - 1),
                    direction: DocumentTargetDirection::Down,
                    intent: None,
                }),
            )
            .expect("line-start navigation target query should run")
            .expect("line-start visual structure should resolve");

        assert_eq!(
            target.kind.as_str(),
            "visibleStructure",
            "line-start target for {expression}: {target:?}",
        );
        assert_eq!(target.range.start.offset, structure_start);
        assert!(target.range.end.offset >= structure_start + expression.len());
    }
}

#[test]
fn invisible_source_boundaries_resolve_semantically_from_both_sides() {
    let source = "Alpha\n#set text(red)\nBeta\n";
    let target_start = source.find("#set").expect("fixture has set rule");
    let target_end = source.find("\nBeta").expect("fixture has following text");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (candidate_offset, selected_offset, direction) in [
        (
            target_start,
            target_start - 1,
            DocumentTargetDirection::Right,
        ),
        (target_end, target_end + 1, DocumentTargetDirection::Left),
    ] {
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                candidate_offset,
                Some(DocumentTargetContext {
                    selected_start_offset: selected_offset,
                    selected_end_offset: selected_offset,
                    origin_start_offset: Some(selected_offset),
                    origin_end_offset: Some(selected_offset),
                    direction,
                    intent: None,
                }),
            )
            .expect("invisible boundary target query should run")
            .expect("invisible boundary should resolve");

        assert_eq!(target.kind.as_str(), "invisibleSource");
        assert_eq!(target.range.start.offset, target_start);
        assert_eq!(target.range.end.offset, target_end);
    }
}

#[test]
fn show_transformed_raw_boundaries_resolve_as_visible_structure_from_both_sides() {
    let source = "#show raw.where(block: true): it => rect(width: 100pt, height: 20pt, fill: rgb(\"#ddeeff\"))\n```mermaid\ngraph TD\nA-->B\n```\nAfter.\n";
    let target_start = source.find("```mermaid").expect("fixture has raw block");
    let target_end = source.find("\nAfter.").expect("fixture has following text");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (candidate_offset, selected_offset, direction) in [
        (
            target_start,
            target_start - 1,
            DocumentTargetDirection::Right,
        ),
        (target_end, target_end + 1, DocumentTargetDirection::Left),
    ] {
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                candidate_offset,
                Some(DocumentTargetContext {
                    selected_start_offset: selected_offset,
                    selected_end_offset: selected_offset,
                    origin_start_offset: Some(selected_offset),
                    origin_end_offset: Some(selected_offset),
                    direction,
                    intent: None,
                }),
            )
            .expect("show-transformed boundary target query should run")
            .expect("show-transformed boundary should resolve");

        assert_eq!(target.kind.as_str(), "visibleStructure");
        assert_eq!(target.range.start.offset, target_start);
        assert_eq!(target.range.end.offset, target_end);
    }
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
fn does_not_upgrade_a_content_block_blank_line_to_outer_structure_selection() {
    let source = "#rect[test\n\ntest]\nAfter.\n";
    let blank_line_offset = source.find("\n\n").expect("fixture has body blank line") + 1;
    let first_text_end = source.find("\n\n").expect("fixture has first body line");
    let second_text_end = source.find("test]").expect("fixture has second body line") + 4;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let direct_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, blank_line_offset)
        .expect("blank line target query should run");
    let navigation_target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line_offset,
            Some(DocumentTargetContext {
                selected_start_offset: first_text_end,
                selected_end_offset: first_text_end,
                origin_start_offset: Some(first_text_end),
                origin_end_offset: Some(first_text_end),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("blank line navigation target query should run");
    let selection_target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line_offset,
            Some(DocumentTargetContext {
                selected_start_offset: first_text_end,
                selected_end_offset: first_text_end,
                origin_start_offset: Some(first_text_end),
                origin_end_offset: Some(first_text_end),
                direction: DocumentTargetDirection::Down,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .expect("blank line selection target query should run")
        .expect("blank line selection should remain in the text range");

    assert!(
        direct_target.is_none(),
        "a content-mode blank line should fall through to an anchor: {direct_target:?}"
    );
    let navigation_target =
        navigation_target.expect("navigation should resolve to the next rendered text line");
    assert_eq!(navigation_target.kind, DocumentTargetKind::Text);
    assert!(!navigation_target.placeholder_anchor);
    assert_eq!(navigation_target.range.start.offset, second_text_end);
    assert_eq!(navigation_target.range.end.offset, second_text_end);
    assert_eq!(selection_target.kind.as_str(), "text");
    assert_eq!(selection_target.range.start.offset, blank_line_offset);
    assert_eq!(selection_target.range.end.offset, blank_line_offset);
}

#[test]
fn does_not_upgrade_a_nested_content_block_blank_line_to_structure_selection() {
    let source = "#rect[outer #box[inner\n\ntext] tail]\nAfter.\n";
    let blank_line_offset = source.find("\n\n").expect("fixture has nested blank line") + 1;
    let inner_text_end = source.find("\n\n").expect("fixture has inner text");
    let inner_structure_end = source
        .find("] tail")
        .expect("fixture has nested structure boundary")
        + 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let direct_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, blank_line_offset)
        .expect("nested blank line target query should run");
    let navigation_target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line_offset,
            Some(DocumentTargetContext {
                selected_start_offset: inner_text_end,
                selected_end_offset: inner_text_end,
                origin_start_offset: Some(inner_text_end),
                origin_end_offset: Some(inner_text_end),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("nested blank line navigation target query should run");

    assert!(
        direct_target.is_none(),
        "a nested content blank line should fall through to an anchor: {direct_target:?}"
    );
    let navigation_target =
        navigation_target.expect("navigation should resolve inside the nested content block");
    assert_eq!(navigation_target.kind, DocumentTargetKind::Text);
    assert!(navigation_target.placeholder_anchor);
    assert_eq!(navigation_target.range.start.offset, inner_structure_end);
    assert_eq!(navigation_target.range.end.offset, inner_structure_end);
}

#[test]
fn keeps_a_raw_block_blank_line_as_a_local_text_caret() {
    let source = "```py\n\ndef hello():\n  print('hello world')\n```\nAfter.\n";
    let blank_line_offset = source.find("\n\n").expect("fixture has raw blank line") + 1;
    let raw_text_start = source.find("def hello").expect("fixture has raw text");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let direct_target = snapshot
        .document_target_for_source_offset(MAIN_FILE, blank_line_offset)
        .expect("raw blank line target query should run");
    let navigation_target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line_offset,
            Some(DocumentTargetContext {
                selected_start_offset: raw_text_start,
                selected_end_offset: raw_text_start,
                origin_start_offset: Some(raw_text_start),
                origin_end_offset: Some(raw_text_start),
                direction: DocumentTargetDirection::Up,
                intent: None,
            }),
        )
        .expect("raw blank line navigation target query should run");

    let direct_target = direct_target.expect("a rendered raw blank line should own a text caret");
    assert_eq!(direct_target.kind, DocumentTargetKind::Text);
    assert_eq!(direct_target.range.start.offset, blank_line_offset);
    assert_eq!(direct_target.range.end.offset, blank_line_offset);

    let navigation_target =
        navigation_target.expect("navigation should remain inside the raw text surface");
    assert_eq!(navigation_target.kind, DocumentTargetKind::Text);
    assert_eq!(navigation_target.range.start.offset, blank_line_offset);
    assert_eq!(navigation_target.range.end.offset, blank_line_offset);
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
