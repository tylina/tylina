use super::*;

#[test]
fn exposes_inline_pairs_as_provider_confirmed_targets() {
    let source = "_emph_ *strong* `raw`\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (expression, content, expected_kind) in [
        ("_emph_", "emph", DocumentPairedTargetKind::Emph),
        ("*strong*", "strong", DocumentPairedTargetKind::Strong),
        ("`raw`", "raw", DocumentPairedTargetKind::Raw),
    ] {
        let pair_start = source.find(expression).expect("fixture has paired target");
        let pair_end = pair_start + expression.len();
        let content_start = source[pair_start..pair_end]
            .find(content)
            .map(|offset| pair_start + offset)
            .expect("paired target has content");
        let content_end = content_start + content.len();
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                content_start,
                Some(DocumentTargetContext {
                    selected_start_offset: content_start,
                    selected_end_offset: content_end,
                    origin_start_offset: Some(content_start),
                    origin_end_offset: Some(content_end),
                    direction: DocumentTargetDirection::Right,
                    intent: Some(DocumentTargetIntent::InspectPair),
                }),
            )
            .expect("paired target inspection should run")
            .expect("paired target should resolve");
        let paired = target.paired.expect("target should expose paired metadata");

        assert_eq!(target.range.start.offset, pair_start);
        assert_eq!(target.range.end.offset, pair_end);
        assert_eq!(paired.kind, expected_kind);
        assert_eq!(paired.content_range.start.offset, content_start);
        assert_eq!(paired.content_range.end.offset, content_end);
    }
}

#[test]
fn inspects_a_collapsed_caret_at_an_inline_pair_content_end() {
    for (expression, expected_kind, exit_text_input_planning) in [
        ("_emph_", DocumentPairedTargetKind::Emph, true),
        ("*strong*", DocumentPairedTargetKind::Strong, true),
        ("`raw`", DocumentPairedTargetKind::Raw, false),
    ] {
        let source = format!("{expression}\n");
        let content_end = expression.len() - 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                content_end,
                Some(DocumentTargetContext {
                    selected_start_offset: content_end,
                    selected_end_offset: content_end,
                    origin_start_offset: Some(content_end),
                    origin_end_offset: Some(content_end),
                    direction: DocumentTargetDirection::Right,
                    intent: Some(DocumentTargetIntent::InspectPair),
                }),
            )
            .expect("paired target inspection should run")
            .expect("content-end caret should resolve its enclosing pair");
        let paired = target.paired.expect("target should expose paired metadata");

        assert_eq!(target.range.start.offset, 0);
        assert_eq!(target.range.end.offset, expression.len());
        assert_eq!(paired.kind, expected_kind);
        assert_eq!(paired.content_range.end.offset, content_end);
        assert_eq!(paired.exit_text_input_planning, exit_text_input_planning);
    }
}

#[test]
fn moves_a_caret_after_an_inline_pair_back_inside_the_closing_marker() {
    for expression in ["_emph_", "*strong*", "`raw`"] {
        let source = format!("{expression}\n");
        let content_end = expression.len() - 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset(MAIN_FILE, expression.len())
            .expect("paired boundary query should run")
            .expect("paired boundary should enter text");

        assert_eq!(target.kind.as_str(), "text");
        assert_eq!(target.range.start.offset, content_end);
        assert_eq!(target.range.end.offset, content_end);
    }
}

#[test]
fn resolves_inline_style_content_edges_as_complete_navigation_targets() {
    for expression in ["_emph_", "*strong*", "`raw`"] {
        let source = format!("{expression}\n");
        let content_start = 1;
        let content_end = expression.len() - 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        for (caret, candidate, direction) in [
            (content_start, 0, DocumentTargetDirection::Left),
            (
                content_end,
                expression.len(),
                DocumentTargetDirection::Right,
            ),
        ] {
            let target = snapshot
                .document_target_for_source_offset_with_context(
                    MAIN_FILE,
                    candidate,
                    Some(DocumentTargetContext {
                        selected_start_offset: caret,
                        selected_end_offset: caret,
                        origin_start_offset: Some(caret),
                        origin_end_offset: Some(caret),
                        direction,
                        intent: None,
                    }),
                )
                .expect("paired boundary navigation query should run")
                .expect("paired boundary should select the complete pair");

            assert_eq!(target.range.start.offset, 0);
            assert_eq!(target.range.end.offset, expression.len());
            assert!(target.paired.is_some());
        }
    }
}

#[test]
fn leaves_a_selected_inline_style_pair_instead_of_reentering_its_text_end() {
    for expression in ["_emph_", "*strong*", "`raw`"] {
        let source = format!("{expression}\n");
        let content_end = expression.len() - 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                expression.len(),
                Some(DocumentTargetContext {
                    selected_start_offset: 0,
                    selected_end_offset: expression.len(),
                    origin_start_offset: Some(content_end),
                    origin_end_offset: Some(content_end),
                    direction: DocumentTargetDirection::Right,
                    intent: None,
                }),
            )
            .expect("selected pair exit query should run");

        assert!(target.is_none());
    }
}

#[test]
fn resolves_empty_inline_pairs_as_atomic_deletion_targets() {
    for expression in ["**", "__", "``"] {
        let source = format!("{expression}\n");
        let caret = 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                caret,
                Some(DocumentTargetContext {
                    selected_start_offset: caret,
                    selected_end_offset: caret,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Left,
                    intent: Some(DocumentTargetIntent::Delete),
                }),
            )
            .expect("empty pair deletion query should run")
            .expect("empty pair should resolve atomically");
        let paired = target
            .paired
            .expect("empty pair should expose paired metadata");

        assert_eq!(target.range.start.offset, 0);
        assert_eq!(target.range.end.offset, expression.len());
        assert_eq!(paired.content_range.start.offset, caret);
        assert_eq!(paired.content_range.end.offset, caret);
    }
}

#[test]
fn resolves_backspace_that_would_empty_an_inline_pair_as_an_atomic_target() {
    for expression in ["*t*", "_t_", "`t`", "*中*", "_中_", "`中`"] {
        let source = format!("{expression}\n");
        let pair_end = expression.len();
        let content_end = pair_end - 1;
        let candidate = source[..content_end]
            .char_indices()
            .last()
            .map(|(offset, _)| offset)
            .expect("fixture has one content character");
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                candidate,
                Some(DocumentTargetContext {
                    selected_start_offset: content_end,
                    selected_end_offset: content_end,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Left,
                    intent: Some(DocumentTargetIntent::Delete),
                }),
            )
            .expect("single-content pair deletion query should run")
            .expect("deleting the final content character should resolve the complete pair");

        assert_eq!(target.range.start.offset, 0);
        assert_eq!(target.range.end.offset, pair_end);
        assert!(target.paired.is_some());
    }
}

#[test]
fn resolves_adjacent_inline_pairs_as_independent_backspace_targets() {
    let source = "*a*_b_`c`\n";
    let workspace =
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.to_owned());
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (start, end, kind) in [
        (0, 3, DocumentPairedTargetKind::Strong),
        (3, 6, DocumentPairedTargetKind::Emph),
        (6, 9, DocumentPairedTargetKind::Raw),
    ] {
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                end - 1,
                Some(DocumentTargetContext {
                    selected_start_offset: end,
                    selected_end_offset: end,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Left,
                    intent: Some(DocumentTargetIntent::Delete),
                }),
            )
            .expect("adjacent pair deletion query should run")
            .expect("the pair immediately before the caret should resolve");

        assert_eq!(target.range.start.offset, start);
        assert_eq!(target.range.end.offset, end);
        assert_eq!(target.paired.expect("inline pair metadata").kind, kind);
    }
}

#[test]
fn keeps_backspace_inside_a_multi_character_inline_pair_as_text_deletion() {
    for expression in ["*text*", "_text_", "`text`"] {
        let source = format!("{expression}\n");
        let content_end = expression.len() - 1;
        let candidate = content_end - 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                candidate,
                Some(DocumentTargetContext {
                    selected_start_offset: content_end,
                    selected_end_offset: content_end,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Left,
                    intent: Some(DocumentTargetIntent::Delete),
                }),
            )
            .expect("multi-content pair deletion query should run")
            .expect("ordinary content deletion should resolve as text");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, candidate);
        assert_eq!(target.range.end.offset, candidate);
    }
}

#[test]
fn protects_nonempty_inline_style_delimiters_at_content_edges() {
    for expression in ["_emph_", "*strong*", "`raw`"] {
        let source = format!("{expression}\n");
        let content_start = 1;
        let content_end = expression.len() - 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        for (caret, direction) in [
            (content_start, DocumentTargetDirection::Left),
            (content_end, DocumentTargetDirection::Right),
        ] {
            let target = snapshot
                .document_target_for_source_offset_with_context(
                    MAIN_FILE,
                    caret,
                    Some(DocumentTargetContext {
                        selected_start_offset: caret,
                        selected_end_offset: caret,
                        origin_start_offset: None,
                        origin_end_offset: None,
                        direction,
                        intent: Some(DocumentTargetIntent::Delete),
                    }),
                )
                .expect("paired deletion boundary query should run")
                .expect("paired deletion boundary should resolve the complete pair");

            assert_eq!(target.range.start.offset, 0);
            assert_eq!(target.range.end.offset, expression.len());
            assert!(target.paired.is_some());
        }
    }
}

#[test]
fn expands_selection_across_inline_style_markers_to_the_complete_pair() {
    for expression in ["_emph_", "*strong*", "`raw`"] {
        let source = format!("Before\n{expression}\nAfter\n");
        let pair_start = source.find(expression).expect("fixture has paired target");
        let pair_end = pair_start + expression.len();
        let content_start = pair_start + 1;
        let content_end = pair_end - 1;
        let workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.clone());
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        for (direction, candidate_offset, focus_offset) in [
            (DocumentTargetDirection::Left, pair_start, content_start),
            (DocumentTargetDirection::Right, pair_end, content_end),
            (
                DocumentTargetDirection::Up,
                source.find("Before").expect("fixture has previous line") + 3,
                content_start,
            ),
            (
                DocumentTargetDirection::Down,
                source.find("After").expect("fixture has next line") + 3,
                content_end,
            ),
        ] {
            let target = snapshot
                .document_target_for_source_offset_with_context(
                    MAIN_FILE,
                    candidate_offset,
                    Some(DocumentTargetContext {
                        selected_start_offset: content_start,
                        selected_end_offset: content_end,
                        origin_start_offset: Some(focus_offset),
                        origin_end_offset: Some(focus_offset),
                        direction,
                        intent: Some(DocumentTargetIntent::Select),
                    }),
                )
                .expect("paired selection query should run")
                .expect("crossing a marker should resolve the pair");

            assert_eq!(target.range.start.offset, pair_start);
            assert_eq!(target.range.end.offset, pair_end);
            assert!(target.paired.is_some());
        }
    }
}

#[test]
fn continues_selection_past_an_already_selected_inline_pair_in_all_directions() {
    for expression in ["*strong*", "_emph_", "`raw`"] {
        let source = format!("First line\nsupports {expression} here\nThird line\n");
        let selected_start = source.find("supports").expect("fixture has selected line");
        let selected_end = source
            .find("\nThird")
            .expect("fixture has selected line end");
        let first_line_probe = source.find("First").expect("fixture has first line") + 3;
        let third_line_probe = source.find("Third").expect("fixture has third line") + 3;
        let workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.clone());
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        for (direction, candidate_offset, focus_offset) in [
            (
                DocumentTargetDirection::Left,
                selected_start - 1,
                selected_start,
            ),
            (
                DocumentTargetDirection::Right,
                selected_end + 1,
                selected_end,
            ),
            (
                DocumentTargetDirection::Up,
                first_line_probe,
                selected_start,
            ),
            (
                DocumentTargetDirection::Down,
                third_line_probe,
                selected_end,
            ),
        ] {
            let target = snapshot
                .document_target_for_source_offset_with_context(
                    MAIN_FILE,
                    candidate_offset,
                    Some(DocumentTargetContext {
                        selected_start_offset: selected_start,
                        selected_end_offset: selected_end,
                        origin_start_offset: Some(focus_offset),
                        origin_end_offset: Some(focus_offset),
                        direction,
                        intent: Some(DocumentTargetIntent::Select),
                    }),
                )
                .expect("selection continuation query should run")
                .expect("selection should continue to an outside text target");

            assert_eq!(
                target.kind,
                DocumentTargetKind::Text,
                "{expression} {direction:?}"
            );
            assert_eq!(target.range.start.offset, candidate_offset);
            assert_eq!(target.range.end.offset, candidate_offset);
        }
    }
}

#[test]
fn shrinks_selection_across_inline_pairs_as_atomic_ranges() {
    for expression in ["*strong*", "_emph_", "`raw`"] {
        let source = format!("Before {expression} After\n");
        let pair_start = source.find(expression).expect("fixture has paired target");
        let pair_end = pair_start + expression.len();
        let line_end = source.find('\n').expect("fixture has line end");
        let workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.clone());
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        for (
            direction,
            selected_start,
            selected_end,
            focus_offset,
            candidate_offset,
            expected_boundary,
        ) in [
            (
                DocumentTargetDirection::Left,
                0,
                pair_end,
                pair_end,
                pair_end - 1,
                pair_start,
            ),
            (
                DocumentTargetDirection::Right,
                pair_start,
                line_end,
                pair_start,
                pair_start + 1,
                pair_end,
            ),
        ] {
            let target = snapshot
                .document_target_for_source_offset_with_context(
                    MAIN_FILE,
                    candidate_offset,
                    Some(DocumentTargetContext {
                        selected_start_offset: selected_start,
                        selected_end_offset: selected_end,
                        origin_start_offset: Some(focus_offset),
                        origin_end_offset: Some(focus_offset),
                        direction,
                        intent: Some(DocumentTargetIntent::Select),
                    }),
                )
                .expect("selection shrink query should run")
                .expect("selection should shrink across the complete pair");

            assert_eq!(
                target.kind,
                DocumentTargetKind::Text,
                "{expression} {direction:?}"
            );
            assert_eq!(target.range.start.offset, expected_boundary);
            assert_eq!(target.range.end.offset, expected_boundary);
        }
    }
}

#[test]
fn expands_from_an_already_selected_inner_pair_to_a_new_outer_structure() {
    let source = "#box[*strong* tail]\n";
    let pair_start = source.find("*strong*").expect("fixture has inner pair");
    let pair_end = pair_start + "*strong*".len();
    let structure_end = source.find('\n').expect("fixture has structure end");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_end,
            Some(DocumentTargetContext {
                selected_start_offset: pair_start,
                selected_end_offset: pair_end,
                origin_start_offset: Some(pair_end),
                origin_end_offset: Some(pair_end),
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .expect("outer structure selection query should run")
        .expect("selection should expand to the outer structure");

    assert_eq!(target.kind, DocumentTargetKind::VisibleStructure);
    assert_eq!(target.range.start.offset, 0);
    assert_eq!(target.range.end.offset, structure_end);
}
