use tylina_tinymist::prepare_source_edit;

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
fn an_open_expression_inside_an_existing_call_keeps_its_delimiter() {
    let source = "#outer(value)";
    let start = source.find("value").expect("value start");
    let end = start + "value".len();
    let plan = prepare_source_edit(source, start, end, "other").expect("source edit plan");

    assert_eq!(plan.replacement, "other");
    assert_eq!(plan.trailing_separator, None);
}
