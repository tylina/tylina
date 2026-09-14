use super::*;

#[test]
fn exposes_complete_inline_markup_boundaries() {
    let source = "_emph_ *strong* `raw`\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (expression, content, expected_kind) in [
        ("_emph_", "emph", DocumentInlineMarkupKind::Emph),
        ("*strong*", "strong", DocumentInlineMarkupKind::Strong),
        ("`raw`", "raw", DocumentInlineMarkupKind::Raw),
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
        let markup = target
            .inline_markups
            .first()
            .expect("target should expose inline markup metadata");

        assert_eq!(target.range.start.offset, pair_start);
        assert_eq!(target.range.end.offset, pair_end);
        assert_eq!(markup.kind, expected_kind);
        assert_eq!(markup.range.start.offset, pair_start);
        assert_eq!(markup.range.end.offset, pair_end);
        assert_eq!(markup.opening_marker_range.start.offset, pair_start);
        assert_eq!(markup.opening_marker_range.end.offset, content_start);
        assert_eq!(markup.content_range.start.offset, content_start);
        assert_eq!(markup.content_range.end.offset, content_end);
        assert_eq!(markup.closing_marker_range.start.offset, content_end);
        assert_eq!(markup.closing_marker_range.end.offset, pair_end);
        assert_eq!(
            markup.marker_projection,
            Some(DocumentInlineMarkupMarkerProjection::EscapedMarkup)
        );
    }
}

#[test]
fn does_not_offer_markup_marker_projection_for_code_mode_raw() {
    let source = "#let f(value) = value\n#f(`read()`)";
    let content_start = source.find("read()").expect("fixture has raw content");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, content_start + 2)
        .expect("code-mode raw target query should run")
        .expect("code-mode raw content should resolve");
    let markup = target
        .inline_markups
        .first()
        .expect("raw target should retain semantic boundary metadata");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(markup.kind, DocumentInlineMarkupKind::Raw);
    assert_eq!(markup.marker_projection, None);
}

#[test]
fn exposes_nested_inline_markup_from_innermost_to_outermost() {
    let source = "*_both_*";
    let content_start = source.find("both").expect("fixture has nested content");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, content_start + 2)
        .expect("nested inline markup query should run")
        .expect("nested text should resolve");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.inline_markups.len(), 2);
    assert_eq!(
        target.inline_markups[0].kind,
        DocumentInlineMarkupKind::Emph
    );
    assert_eq!(target.inline_markups[0].range.start.offset, 1);
    assert_eq!(target.inline_markups[0].range.end.offset, source.len() - 1);
    assert_eq!(
        target.inline_markups[1].kind,
        DocumentInlineMarkupKind::Strong
    );
    assert_eq!(target.inline_markups[1].range.start.offset, 0);
    assert_eq!(target.inline_markups[1].range.end.offset, source.len());
}

#[test]
fn inspects_a_collapsed_caret_at_an_inline_pair_content_end() {
    for (expression, expected_kind, exit_text_input_planning) in [
        ("_emph_", DocumentInlineMarkupKind::Emph, true),
        ("*strong*", DocumentInlineMarkupKind::Strong, true),
        ("`raw`", DocumentInlineMarkupKind::Raw, false),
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
        let markup = target
            .inline_markups
            .first()
            .expect("target should expose inline markup metadata");

        assert_eq!(target.range.start.offset, 0);
        assert_eq!(target.range.end.offset, expression.len());
        assert_eq!(markup.kind, expected_kind);
        assert_eq!(markup.content_range.end.offset, content_end);
        assert_eq!(markup.exit_text_input_planning, exit_text_input_planning);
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
fn reenters_the_innermost_nested_pair_from_its_outer_closing_boundary() {
    let source = "*strong with _emphasis target_ inside*";
    let pair_end = source
        .find(" inside")
        .expect("fixture should have text after the inner pair");
    let content_end = pair_end - 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, pair_end)
        .expect("nested paired boundary query should run")
        .expect("nested paired boundary should enter text");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, content_end);
    assert_eq!(target.range.end.offset, content_end);
    assert_eq!(target.inline_markups.len(), 2);
    assert_eq!(
        target.inline_markups[0].kind,
        DocumentInlineMarkupKind::Emph
    );
    assert_eq!(
        target.inline_markups[1].kind,
        DocumentInlineMarkupKind::Strong
    );
}

#[test]
fn reveals_inline_markup_while_crossing_its_content_edges() {
    for expression in ["_emph_", "*strong*", "`raw`"] {
        let source = format!("{expression}\n");
        let content_start = 1;
        let content_end = expression.len() - 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        for (caret, candidate, direction) in [
            (content_start, 0, DocumentTargetDirection::Left),
            (0, content_start, DocumentTargetDirection::Right),
            (
                content_end,
                expression.len(),
                DocumentTargetDirection::Right,
            ),
            (expression.len(), content_end, DocumentTargetDirection::Left),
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
                .expect("inline markup boundary navigation query should run")
                .expect("inline markup boundary should stay text-editable");

            assert_eq!(target.kind, DocumentTargetKind::Text);
            assert_eq!(target.range.start.offset, candidate);
            assert_eq!(target.range.end.offset, candidate);
            assert_eq!(target.inline_markups.len(), 1);
            assert_eq!(target.inline_markups[0].range.start.offset, 0);
            assert_eq!(target.inline_markups[0].range.end.offset, expression.len());
        }
    }
}

#[test]
fn reveals_inline_markup_at_a_function_content_block_boundary() {
    let source = r##"#block(
  width: 100%,
  inset: 12pt,
  radius: 6pt,
  fill: rgb("#f3f4f6"),
)[
  *关键词：* 简洁、清晰、可持续

  每天推进一点点，让零散的想法逐渐变成完整的作品。
]
"##;
    let pair_start = source.find("*关键词：*").expect("fixture has strong text");
    let content_start = pair_start + 1;
    let pair_end = pair_start + "*关键词：*".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            pair_start,
            Some(DocumentTargetContext {
                selected_start_offset: content_start,
                selected_end_offset: content_start,
                origin_start_offset: Some(content_start),
                origin_end_offset: Some(content_start),
                direction: DocumentTargetDirection::Left,
                intent: None,
            }),
        )
        .expect("nested inline markup boundary query should run")
        .expect("nested inline markup boundary should stay text-editable");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, pair_start);
    assert_eq!(target.range.end.offset, pair_start);
    assert_eq!(target.inline_markups.len(), 1);
    assert_eq!(target.inline_markups[0].range.start.offset, pair_start);
    assert_eq!(target.inline_markups[0].range.end.offset, pair_end);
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
            .expect("selected pair exit query should run")
            .expect("selected pair boundary should remain text-editable");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, expression.len());
        assert_eq!(target.range.end.offset, expression.len());
        assert!(!target.placeholder_anchor);
        assert_eq!(target.inline_markups.len(), 1);
        assert_eq!(target.inline_markups[0].range.start.offset, 0);
        assert_eq!(target.inline_markups[0].range.end.offset, expression.len());
    }
}

#[test]
fn deletes_only_the_explicit_opening_marker_of_an_empty_inline_markup() {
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
            .expect("empty inline markup deletion query should run")
            .expect("opening marker should resolve exactly");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, 0);
        assert_eq!(target.range.end.offset, caret);
        assert_eq!(target.inline_markups.len(), 1);
        assert_eq!(target.inline_markups[0].content_range.start.offset, caret);
        assert_eq!(target.inline_markups[0].content_range.end.offset, caret);
    }
}

#[test]
fn deletes_the_complete_inline_pair_when_its_last_content_character_is_removed() {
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
            .expect("single-content inline markup deletion query should run")
            .expect("the final content character should resolve the complete pair");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, 0);
        assert_eq!(target.range.end.offset, pair_end);
        assert_eq!(target.inline_markups.len(), 1);
        assert_eq!(target.inline_markups[0].range.end.offset, pair_end);
    }
}

#[test]
fn deletes_emptying_nested_inline_wrappers_as_one_pair_chain() {
    let source = "*_中_*\n";
    let content_start = source.find('中').expect("nested content");
    let content_end = content_start + '中'.len_utf8();
    let workspace =
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.to_owned());
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            content_start,
            Some(DocumentTargetContext {
                selected_start_offset: content_end,
                selected_end_offset: content_end,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Left,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("nested deletion query should run")
        .expect("nested pair chain should resolve");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, 0);
    assert_eq!(target.range.end.offset, source.trim_end().len());
    assert_eq!(target.inline_markups.len(), 1);
}

#[test]
fn exposes_adjacent_inline_pair_closing_markers_as_independent_backspace_targets() {
    let source = "*a*_b_`c`\n";
    let workspace =
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.to_owned());
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (start, end, kind) in [
        (0, 3, DocumentInlineMarkupKind::Strong),
        (3, 6, DocumentInlineMarkupKind::Emph),
        (6, 9, DocumentInlineMarkupKind::Raw),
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

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, end - 1);
        assert_eq!(target.range.end.offset, end);
        let markup = target
            .inline_markups
            .first()
            .expect("inline markup metadata");
        assert_eq!(markup.kind, kind);
        assert_eq!(markup.range.start.offset, start);
        assert_eq!(markup.range.end.offset, end);
    }
}

#[test]
fn keeps_backspace_after_inline_markup_trailing_space_on_the_text_path() {
    for expression in ["_emphasis_ ", "*strong* ", "`raw` "] {
        let caret = expression.len();
        let space_start = caret - 1;
        let workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, expression);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                space_start,
                Some(DocumentTargetContext {
                    selected_start_offset: caret,
                    selected_end_offset: caret,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Left,
                    intent: Some(DocumentTargetIntent::Delete),
                }),
            )
            .expect("trailing-space deletion query should run")
            .expect("the trailing space should resolve as ordinary text");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, space_start);
        assert_eq!(target.range.end.offset, space_start);
    }
}

#[test]
fn keeps_backspace_after_inline_markup_before_following_text_on_the_text_path() {
    for expression in ["_emphasis_ of text", "*strong* of text", "`raw` of text"] {
        let caret = expression.find("of text").expect("following text");
        let space_start = caret - 1;
        let workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, expression);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                space_start,
                Some(DocumentTargetContext {
                    selected_start_offset: caret,
                    selected_end_offset: caret,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Left,
                    intent: Some(DocumentTargetIntent::Delete),
                }),
            )
            .expect("interstitial-space deletion query should run")
            .expect("the space before following text should resolve as ordinary text");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, space_start);
        assert_eq!(target.range.end.offset, space_start);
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
fn exposes_nonempty_inline_style_markers_as_exact_deletion_targets() {
    for expression in ["_emph_", "*strong*", "`raw`"] {
        let source = format!("{expression}\n");
        let content_start = 1;
        let content_end = expression.len() - 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        for (caret, probe, direction, marker_start, marker_end) in [
            (
                content_start,
                0,
                DocumentTargetDirection::Left,
                0,
                content_start,
            ),
            (
                0,
                content_start,
                DocumentTargetDirection::Right,
                0,
                content_start,
            ),
            (
                content_end,
                expression.len(),
                DocumentTargetDirection::Right,
                content_end,
                expression.len(),
            ),
            (
                expression.len(),
                content_end,
                DocumentTargetDirection::Left,
                content_end,
                expression.len(),
            ),
        ] {
            let target = snapshot
                .document_target_for_source_offset_with_context(
                    MAIN_FILE,
                    probe,
                    Some(DocumentTargetContext {
                        selected_start_offset: caret,
                        selected_end_offset: caret,
                        origin_start_offset: None,
                        origin_end_offset: None,
                        direction,
                        intent: Some(DocumentTargetIntent::Delete),
                    }),
                )
                .expect("inline marker deletion boundary query should run")
                .expect("inline marker deletion boundary should resolve exactly");

            assert_eq!(target.kind, DocumentTargetKind::Text);
            assert_eq!(target.range.start.offset, marker_start);
            assert_eq!(target.range.end.offset, marker_end);
            assert_eq!(target.inline_markups.len(), 1);
        }
    }
}

#[test]
fn selects_through_inline_markup_markers_as_continuous_source_text() {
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
                .expect("inline markup selection query should run")
                .expect("crossing a marker should remain a text target");

            assert_eq!(target.kind, DocumentTargetKind::Text);
            assert_eq!(target.range.start.offset, candidate_offset);
            assert_eq!(target.range.end.offset, candidate_offset);
            if matches!(
                direction,
                DocumentTargetDirection::Left | DocumentTargetDirection::Right
            ) {
                assert_eq!(target.inline_markups.len(), 1);
                assert_eq!(target.inline_markups[0].range.start.offset, pair_start);
                assert_eq!(target.inline_markups[0].range.end.offset, pair_end);
            }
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
fn shrinks_selection_through_inline_markers_one_source_position_at_a_time() {
    for expression in ["*strong*", "_emph_", "`raw`"] {
        let source = format!("Before {expression} After\n");
        let pair_start = source.find(expression).expect("fixture has paired target");
        let pair_end = pair_start + expression.len();
        let line_end = source.find('\n').expect("fixture has line end");
        let workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.clone());
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        for (direction, selected_start, selected_end, focus_offset, candidate_offset) in [
            (
                DocumentTargetDirection::Left,
                0,
                pair_end,
                pair_end,
                pair_end - 1,
            ),
            (
                DocumentTargetDirection::Right,
                pair_start,
                line_end,
                pair_start,
                pair_start + 1,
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
                .expect("selection should shrink through the inline marker");

            assert_eq!(
                target.kind,
                DocumentTargetKind::Text,
                "{expression} {direction:?}"
            );
            assert_eq!(target.range.start.offset, candidate_offset);
            assert_eq!(target.range.end.offset, candidate_offset);
            assert_eq!(target.inline_markups.len(), 1);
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
