use tylina_tinymist::{
    DocumentProgressiveInput, DocumentProgressiveInputKind, DocumentProgressiveInputState,
    prepare_document_progressive_input, prepare_source_edit,
};

#[test]
fn empty_heading_marker_gets_an_editable_text_slot() {
    let plan = prepare_source_edit("=\n", 0, 1, "=").expect("source edit plan");

    assert_eq!(plan.replacement, "= ");
    assert_eq!(plan.selection_offset, Some(2));
    assert_eq!(plan.replace_start_offset, Some(0));
    assert_eq!(plan.replace_end_offset, Some(1));
}

#[test]
fn contiguous_heading_markers_are_planned_as_one_heading_level() {
    let plan = prepare_source_edit("==\n", 1, 2, "=").expect("source edit plan");

    assert_eq!(plan.replacement, "== ");
    assert_eq!(plan.selection_offset, Some(3));
    assert_eq!(plan.replace_start_offset, Some(0));
    assert_eq!(plan.replace_end_offset, Some(2));
}

#[test]
fn an_empty_heading_slot_can_be_upgraded_to_the_next_level() {
    let plan = prepare_source_edit("= =\n", 2, 3, "=").expect("source edit plan");

    assert_eq!(plan.replacement, "== ");
    assert_eq!(plan.selection_offset, Some(3));
    assert_eq!(plan.replace_start_offset, Some(0));
    assert_eq!(plan.replace_end_offset, Some(3));

    let third_level = prepare_source_edit("== =\n", 3, 4, "=").expect("source edit plan");
    assert_eq!(third_level.replacement, "=== ");
    assert_eq!(third_level.selection_offset, Some(4));
    assert_eq!(third_level.replace_start_offset, Some(0));
    assert_eq!(third_level.replace_end_offset, Some(4));
}

#[test]
fn equals_inside_ordinary_text_or_heading_content_remains_literal_input() {
    for (source, start) in [("text=", 4), ("= Title=\n", 7)] {
        let plan = prepare_source_edit(source, start, start + 1, "=").expect("source edit plan");
        assert_eq!(plan.replacement, "=", "source: {source:?}");
        assert_eq!(plan.selection_offset, None, "source: {source:?}");
    }
}

#[test]
fn empty_list_markers_get_an_editable_text_slot() {
    for (source, start, marker) in [
        ("-\n", 0, "-"),
        ("+\n", 0, "+"),
        ("  -\n", 2, "-"),
        ("  +\n", 2, "+"),
    ] {
        let plan = prepare_source_edit(source, start, start + 1, marker).expect("source edit plan");

        assert_eq!(plan.replacement, format!("{marker} "));
        assert_eq!(plan.selection_offset, Some(2));
        assert_eq!(plan.replace_start_offset, Some(start));
        assert_eq!(plan.replace_end_offset, Some(start + 1));
    }
}

#[test]
fn list_marker_characters_inside_ordinary_text_remain_literal_input() {
    for marker in ["-", "+"] {
        let source = format!("text{marker}");
        let start = "text".len();
        let plan =
            prepare_source_edit(&source, start, start + 1, marker).expect("source edit plan");

        assert_eq!(plan.replacement, marker, "source: {source:?}");
        assert_eq!(plan.selection_offset, None, "source: {source:?}");
    }
}

#[test]
fn incomplete_term_marker_gets_an_editable_term_slot() {
    let plan = prepare_source_edit("/\n", 0, 1, "/").expect("source edit plan");

    assert_eq!(plan.replacement, "/ :");
    assert_eq!(plan.selection_offset, Some(2));
}

#[test]
fn slash_outside_a_term_marker_remains_literal_input() {
    let plan = prepare_source_edit("text", 4, 4, "/").expect("source edit plan");

    assert_eq!(plan.replacement, "/");
    assert_eq!(plan.selection_offset, None);
}

#[test]
fn open_ended_code_replacement_is_separated_from_adjacent_markup() {
    let source = "A中文";
    let plan = prepare_source_edit(source, 1, 1, "#val").expect("source edit plan");

    assert_eq!(plan.replacement, "#val ");
    assert_eq!(plan.trailing_separator.as_deref(), Some(" "));
}

#[test]
fn open_ended_code_replacement_gets_a_safe_eof_boundary() {
    let plan = prepare_source_edit("A", 1, 1, "#sym.alpha").expect("source edit plan");

    assert_eq!(plan.replacement, "#sym.alpha ");
    assert_eq!(plan.trailing_separator.as_deref(), Some(" "));
}

#[test]
fn existing_typst_boundaries_are_preserved() {
    for source in ["A\n", "A ", "A;", "A,"] {
        let plan = prepare_source_edit(source, 1, 1, "#val").expect("source edit plan");
        assert_eq!(plan.replacement, "#val", "source: {source:?}");
        assert_eq!(plan.trailing_separator, None, "source: {source:?}");
    }
}

#[test]
fn closed_lens_replacements_do_not_gain_visible_whitespace() {
    for replacement in ["#rect[]", "$x + y$", "<fig-main>", "plain text"] {
        let plan = prepare_source_edit("A中文", 1, 1, replacement).expect("source edit plan");
        assert_eq!(plan.replacement, replacement);
        assert_eq!(plan.trailing_separator, None);
    }
}

#[test]
fn open_expression_is_separated_from_an_attached_call_suffix() {
    for source in ["A(args)", "A[body]"] {
        let plan = prepare_source_edit(source, 1, 1, "#val").expect("source edit plan");
        assert_eq!(plan.replacement, "#val ", "source: {source:?}");
    }
}

#[test]
fn plain_text_after_rendered_code_punctuation_gets_a_non_rendering_boundary() {
    for input in ["a", "中"] {
        let source = format!("#strong[A].{input}");
        let start = source.len() - input.len();
        let plan =
            prepare_source_edit(&source, start, source.len(), input).expect("source edit plan");

        assert_eq!(plan.replace_start_offset, Some("#strong[A]".len()));
        assert_eq!(plan.replace_end_offset, Some(source.len()));
        assert_eq!(plan.replacement, format!(";.{input}"));
        assert_eq!(plan.selection_offset, Some(plan.replacement.len()));

        let repaired = format!(
            "{}{}{}",
            &source[..plan.replace_start_offset.unwrap()],
            plan.replacement,
            &source[plan.replace_end_offset.unwrap()..]
        );
        let workspace = tylina_tinymist::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
            .with_file("/workspace/main.typ", &repaired);
        tylina_tinymist::TinymistSourceMapper::compile(workspace)
            .unwrap_or_else(|error| panic!("safe adjacent text should compile: {error}"));
    }
}

#[test]
fn plain_text_after_a_native_markup_pair_gets_an_empty_content_boundary() {
    for (source, expected) in [("*bold*a", "*bold*#[]a"), ("_emph_a", "_emph_#[]a")] {
        let start = source.len() - 1;
        let plan = prepare_source_edit(source, start, source.len(), "a").expect("source edit plan");

        assert_eq!(plan.replace_start_offset, Some(start));
        assert_eq!(plan.replace_end_offset, Some(source.len()));
        assert_eq!(plan.replacement, "#[]a");
        assert_eq!(plan.selection_offset, Some(plan.replacement.len()));

        let repaired = format!(
            "{}{}{}",
            &source[..plan.replace_start_offset.unwrap()],
            plan.replacement,
            &source[plan.replace_end_offset.unwrap()..]
        );
        assert_eq!(repaired, expected);
        let workspace = tylina_tinymist::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
            .with_file("/workspace/main.typ", &repaired);
        tylina_tinymist::TinymistSourceMapper::compile(workspace)
            .unwrap_or_else(|error| panic!("detached pair text should compile: {error}"));
    }
}

#[test]
fn an_open_expression_inside_an_existing_call_keeps_its_delimiter() {
    let source = "#outer(value)";
    let start = source.find("value").expect("value start");
    let end = start + "value".len();
    let plan = prepare_source_edit(source, start, end, "other").expect("source edit plan");

    assert_eq!(plan.replacement, "other");
    assert_eq!(plan.trailing_separator, None);
}

#[test]
fn inline_raw_lens_edits_with_backticks_become_a_safe_raw_call() {
    let source = "Before `a\\b\"c` after";
    let start = source.find('`').expect("raw start");
    let end = source.rfind('`').expect("raw end") + 1;
    let replacement = "`a\\b\"`c\n`";
    let plan =
        prepare_source_edit(source, start, end, replacement).expect("inline raw source edit plan");

    assert_eq!(plan.replacement, "#raw(\"a\\\\b\\\"`c\\n\")");
    assert_eq!(plan.selection_offset, Some(plan.replacement.len()));

    let edited = format!("{}{}{}", &source[..start], plan.replacement, &source[end..]);
    assert_compiles(&edited);
}

#[test]
fn document_delimiters_stay_escaped_until_typst_confirms_a_complete_pair() {
    for (kind, marker) in [
        (DocumentProgressiveInputKind::Strong, "*"),
        (DocumentProgressiveInputKind::Emph, "_"),
        (DocumentProgressiveInputKind::Raw, "`"),
    ] {
        let escaped = format!("\\{marker}");
        let initial = prepare_progressive(&escaped, marker, kind);
        assert_eq!(initial.replacement, escaped);
        assert_eq!(
            initial.document_input_state,
            Some(DocumentProgressiveInputState::Continue)
        );

        let typed = format!("{marker}text{marker}");
        let canonical = format!("\\{marker}text\\{marker}");
        let complete = prepare_progressive(&canonical, &typed, kind);
        assert_eq!(complete.replacement, typed);
        assert_eq!(
            complete.document_input_state,
            Some(DocumentProgressiveInputState::Complete)
        );
    }
}

#[test]
fn typing_a_matching_marker_repairs_an_atomically_broken_inline_pair() {
    for (kind, marker, content) in [
        (DocumentProgressiveInputKind::Strong, "*", "strong"),
        (DocumentProgressiveInputKind::Emph, "_", "emph"),
        (DocumentProgressiveInputKind::Raw, "`", "raw"),
    ] {
        let canonical = format!("\\{marker}{content}\\{marker}");
        let promoted = format!("{marker}{content}{marker}");
        assert_compiles(&canonical);

        let closing_start = canonical.len() - marker.len() - 1;
        let closing_plan = prepare_document_progressive_input(
            &canonical,
            closing_start,
            canonical.len(),
            &DocumentProgressiveInput {
                kind,
                typed_text: marker.into(),
            },
        )
        .expect("closing marker repair plan");
        assert_eq!(
            closing_plan.replace_start_offset,
            Some(0),
            "closing {kind:?}"
        );
        assert_eq!(
            closing_plan.replace_end_offset,
            Some(canonical.len()),
            "closing {kind:?}"
        );
        assert_eq!(closing_plan.replacement, promoted, "closing {kind:?}");
        assert_eq!(
            closing_plan.selection_offset,
            Some(closing_plan.replacement.len()),
            "closing {kind:?}"
        );
        assert_eq!(
            closing_plan.document_input_state,
            Some(DocumentProgressiveInputState::Complete),
            "closing {kind:?}"
        );
        assert_compiles(&apply_plan(&canonical, &closing_plan));

        let opening_plan = prepare_document_progressive_input(
            &canonical,
            0,
            marker.len() + 1,
            &DocumentProgressiveInput {
                kind,
                typed_text: marker.into(),
            },
        )
        .expect("opening marker repair plan");
        assert_eq!(
            opening_plan.replace_start_offset,
            Some(0),
            "opening {kind:?}"
        );
        assert_eq!(
            opening_plan.replace_end_offset,
            Some(canonical.len()),
            "opening {kind:?}"
        );
        assert_eq!(opening_plan.replacement, promoted, "opening {kind:?}");
        assert_eq!(
            opening_plan.selection_offset,
            Some(marker.len()),
            "opening {kind:?}"
        );
        assert_eq!(
            opening_plan.document_input_state,
            Some(DocumentProgressiveInputState::Complete),
            "opening {kind:?}"
        );
        assert_compiles(&apply_plan(&canonical, &opening_plan));
    }
}

#[test]
fn inline_marker_delete_and_retype_cycle_keeps_every_revision_compilable() {
    let original = "*strong*";
    let mut source = original.to_owned();
    assert_compiles(&source);

    let closing = prepare_source_edit(&source, 7, 8, "").expect("closing deletion plan");
    source = apply_plan(&source, &closing);
    assert_eq!(source, "\\*strong");
    assert_compiles(&source);

    source.push_str("\\*");
    assert_eq!(source, "\\*strong\\*");
    assert_compiles(&source);
    let closing_repair = prepare_document_progressive_input(
        &source,
        source.len() - 2,
        source.len(),
        &DocumentProgressiveInput {
            kind: DocumentProgressiveInputKind::Strong,
            typed_text: "*".into(),
        },
    )
    .expect("closing repair plan");
    source = apply_plan(&source, &closing_repair);
    assert_eq!(source, original);
    assert_compiles(&source);

    let opening = prepare_source_edit(&source, 0, 1, "").expect("opening deletion plan");
    source = apply_plan(&source, &opening);
    assert_eq!(source, "strong\\*");
    assert_compiles(&source);

    source.insert_str(0, "\\*");
    assert_eq!(source, "\\*strong\\*");
    assert_compiles(&source);
    let opening_repair = prepare_document_progressive_input(
        &source,
        0,
        2,
        &DocumentProgressiveInput {
            kind: DocumentProgressiveInputKind::Strong,
            typed_text: "*".into(),
        },
    )
    .expect("opening repair plan");
    source = apply_plan(&source, &opening_repair);
    assert_eq!(source, original);
    assert_compiles(&source);
}

#[test]
fn inline_marker_repair_rebases_text_typed_before_the_provider_returns() {
    for (kind, marker, content) in [
        (DocumentProgressiveInputKind::Strong, "*", "strong"),
        (DocumentProgressiveInputKind::Emph, "_", "emph"),
        (DocumentProgressiveInputKind::Raw, "`", "raw"),
    ] {
        let escaped_marker = format!("\\{marker}");
        let typed_text = format!("{marker}中");
        for (source, range, expected, selection_offset) in [
            {
                let source = format!("{escaped_marker}{content}{escaped_marker}中");
                let start = escaped_marker.len() + content.len();
                let end = source.len();
                let expected = format!("{marker}{content}{marker}中");
                let selection_offset = expected.len();
                (source, start..end, expected, selection_offset)
            },
            {
                let source = format!("{escaped_marker}中{content}{escaped_marker}");
                let end = escaped_marker.len() + "中".len();
                let expected = format!("{marker}中{content}{marker}");
                let selection_offset = format!("{marker}中").len();
                (source, 0..end, expected, selection_offset)
            },
        ] {
            assert_compiles(&source);
            let plan = prepare_document_progressive_input(
                &source,
                range.start,
                range.end,
                &DocumentProgressiveInput {
                    kind,
                    typed_text: typed_text.clone(),
                },
            )
            .expect("rapid-tail repair plan");

            assert_eq!(plan.replace_start_offset, Some(0), "{kind:?}");
            assert_eq!(plan.replace_end_offset, Some(source.len()), "{kind:?}");
            assert_eq!(plan.replacement, expected, "{kind:?}");
            assert_eq!(plan.selection_offset, Some(selection_offset), "{kind:?}");
            assert_eq!(
                plan.document_input_state,
                Some(DocumentProgressiveInputState::Complete),
                "{kind:?}"
            );
            assert_compiles(&apply_plan(&source, &plan));
        }
    }
}

#[test]
fn ambiguous_escaped_markers_never_repair_the_wrong_inline_pair() {
    let source = "\\*outer \\*inner\\*";
    let marker_start = source.len() - 2;
    let plan = prepare_document_progressive_input(
        source,
        marker_start,
        source.len(),
        &DocumentProgressiveInput {
            kind: DocumentProgressiveInputKind::Strong,
            typed_text: "*".into(),
        },
    )
    .expect("ambiguous marker plan");

    assert_eq!(plan.replacement, "\\*");
    assert_eq!(plan.replace_start_offset, None);
    assert_eq!(plan.replace_end_offset, None);
    assert_eq!(
        plan.document_input_state,
        Some(DocumentProgressiveInputState::Continue)
    );
    assert_compiles(source);
}

#[test]
fn source_backed_inline_marker_projection_forms_compile() {
    for source in [
        r"\**strong*\*",
        r"\__emph_\_",
        r"\``raw`\`",
        r"\**\__both_\_*\*",
        r"\`\```a`b``\`\`",
    ] {
        assert_compiles(source);
    }
}

#[test]
fn whitespace_after_an_opening_delimiter_remains_literal_text() {
    for (kind, marker) in [
        (DocumentProgressiveInputKind::Strong, "*"),
        (DocumentProgressiveInputKind::Emph, "_"),
        (DocumentProgressiveInputKind::Raw, "`"),
    ] {
        let typed = format!("{marker} text{marker}");
        let canonical = format!("\\{marker} text\\{marker}");
        let plan = prepare_progressive(&canonical, &typed, kind);
        assert_eq!(plan.replacement, canonical);
        assert_eq!(
            plan.document_input_state,
            Some(DocumentProgressiveInputState::Cancel)
        );
    }
}

#[test]
fn fenced_raw_enter_creates_a_complete_block_with_an_inner_caret() {
    let canonical = "\\`\\`\\`py\n";
    let plan = prepare_progressive(canonical, "```py\n", DocumentProgressiveInputKind::Raw);

    assert_eq!(plan.replacement, "```py\n\n```");
    assert_eq!(plan.selection_offset, Some("```py\n".len()));
    assert_eq!(
        plan.document_input_state,
        Some(DocumentProgressiveInputState::Complete)
    );
}

#[test]
fn a_backslash_is_doubled_until_the_following_character_arrives() {
    let initial = prepare_progressive("\\\\", "\\", DocumentProgressiveInputKind::Escape);
    assert_eq!(initial.replacement, "\\\\");
    assert_eq!(
        initial.document_input_state,
        Some(DocumentProgressiveInputState::Continue)
    );

    for typed in ["\\@", "\\ ", "\\\n", "\\中"] {
        let canonical = format!("\\\\{}", &typed[1..]);
        let plan = prepare_progressive(&canonical, typed, DocumentProgressiveInputKind::Escape);
        assert_eq!(plan.replacement, typed);
        assert_eq!(
            plan.document_input_state,
            Some(DocumentProgressiveInputState::Complete)
        );
    }
}

#[test]
fn progressive_marker_input_does_not_reinterpret_raw_content() {
    let source = "`a\\*b`";
    let start = source.find("\\*").expect("escaped marker");
    let end = start + "\\*".len();
    let plan = prepare_document_progressive_input(
        source,
        start,
        end,
        &DocumentProgressiveInput {
            kind: DocumentProgressiveInputKind::Strong,
            typed_text: "*".into(),
        },
    )
    .expect("progressive plan");

    assert_eq!(plan.replacement, "*");
    assert_eq!(
        plan.document_input_state,
        Some(DocumentProgressiveInputState::Cancel)
    );
}

#[test]
fn promoted_markup_keeps_inner_typst_metacharacters_literal() {
    let canonical = "\\*a\\#b\\*";
    let plan = prepare_progressive(canonical, "*a#b*", DocumentProgressiveInputKind::Strong);
    assert_eq!(plan.replacement, "*a\\#b*");
    assert_eq!(
        plan.document_input_state,
        Some(DocumentProgressiveInputState::Complete)
    );
    assert_compiles(&plan.replacement);

    let incomplete = prepare_progressive("\\*a\\#", "*a#", DocumentProgressiveInputKind::Strong);
    assert_eq!(incomplete.replacement, "\\*a\\#");
    assert_compiles(&incomplete.replacement);
}

#[test]
fn structural_markers_start_from_safe_literal_source() {
    for (canonical, typed, kind, expected) in [
        ("\\=", "=", DocumentProgressiveInputKind::Heading, "= "),
        ("\\-", "-", DocumentProgressiveInputKind::List, "- "),
        ("\\+", "+", DocumentProgressiveInputKind::Enum, "+ "),
        ("\\/", "/", DocumentProgressiveInputKind::Term, "/ :"),
    ] {
        assert_compiles(canonical);
        let plan = prepare_progressive(canonical, typed, kind);
        let edited = apply_plan(canonical, &plan);
        assert_eq!(edited, expected);
        assert_eq!(
            plan.document_input_state,
            Some(DocumentProgressiveInputState::Complete)
        );
        assert_compiles(&edited);
    }

    let source = "a\\/b";
    let plan = prepare_document_progressive_input(
        source,
        1,
        3,
        &DocumentProgressiveInput {
            kind: DocumentProgressiveInputKind::Term,
            typed_text: "/".into(),
        },
    )
    .expect("literal slash plan");
    assert_eq!(plan.replacement, "\\/");
    assert_eq!(
        plan.document_input_state,
        Some(DocumentProgressiveInputState::Cancel)
    );
    let edited = format!("{}{}{}", &source[..1], plan.replacement, &source[3..]);
    assert_compiles(&edited);
}

fn apply_plan(source: &str, plan: &tylina_tinymist::SourceEditPlan) -> String {
    let start = plan.replace_start_offset.unwrap_or(0);
    let end = plan.replace_end_offset.unwrap_or(source.len());
    format!("{}{}{}", &source[..start], plan.replacement, &source[end..])
}

fn assert_compiles(source: &str) {
    let workspace = tylina_tinymist::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
        .with_file("/workspace/main.typ", source);
    tylina_tinymist::TinymistSourceMapper::compile(workspace)
        .unwrap_or_else(|error| panic!("source should compile: {error}\n{source}"));
}

fn prepare_progressive(
    canonical: &str,
    typed_text: &str,
    kind: DocumentProgressiveInputKind,
) -> tylina_tinymist::SourceEditPlan {
    prepare_document_progressive_input(
        canonical,
        0,
        canonical.len(),
        &DocumentProgressiveInput {
            kind,
            typed_text: typed_text.into(),
        },
    )
    .expect("progressive plan")
}
