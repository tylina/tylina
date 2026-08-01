use super::*;

#[test]
fn toggles_function_style_back_to_original_source() {
    let wrapped =
        prepare_source_command("中文", 0, "中文".len(), SourceCommandKind::ToggleUnderline)
            .unwrap()
            .unwrap();
    assert_eq!(apply("中文", &wrapped), "#underline[中文]");

    let source = "#underline[中文]";
    let unwrapped =
        prepare_source_command(source, 0, source.len(), SourceCommandKind::ToggleUnderline)
            .unwrap()
            .unwrap();
    assert_eq!(apply(source, &unwrapped), "中文");
    assert_eq!(
        unwrapped.selection_start_offset..unwrapped.selection_end_offset,
        0.."中文".len()
    );
}

#[test]
fn toggles_function_style_from_its_content_selection() {
    let source = "#underline[text]";
    let plan = prepare_source_command(
        source,
        "#underline[".len(),
        "#underline[text".len(),
        SourceCommandKind::ToggleUnderline,
    )
    .unwrap()
    .unwrap();
    assert_eq!(apply(source, &plan), "text");
}

#[test]
fn toggles_all_function_backed_companion_styles_in_both_directions() {
    for (command, name) in [
        (SourceCommandKind::ToggleUnderline, "underline"),
        (SourceCommandKind::ToggleHighlight, "highlight"),
        (SourceCommandKind::ToggleStrikethrough, "strike"),
        (SourceCommandKind::ToggleSuperscript, "super"),
        (SourceCommandKind::ToggleSubscript, "sub"),
    ] {
        let wrapped = prepare_source_command("text", 0, 4, command)
            .unwrap()
            .unwrap();
        let wrapped_source = format!("#{name}[text]");
        assert_eq!(apply("text", &wrapped), wrapped_source);

        let unwrapped = prepare_source_command(&wrapped_source, 0, wrapped_source.len(), command)
            .unwrap()
            .unwrap();
        assert_eq!(apply(&wrapped_source, &unwrapped), "text");
    }
}

#[test]
fn applies_and_updates_a_provider_owned_text_color_wrapper() {
    let source = "中文 text";
    let wrapped = prepare_source_command_with_value(
        source,
        0,
        "中文".len(),
        SourceCommandKind::SetTextColor,
        Some("D73A49"),
    )
    .unwrap()
    .unwrap();
    let colored = apply(source, &wrapped);
    assert_eq!(colored, "#text(fill: rgb(\"#d73a49\"))[中文] text");

    let content_start = colored.find("中文").unwrap();
    let updated = prepare_source_command_with_value(
        &colored,
        content_start,
        content_start + "中文".len(),
        SourceCommandKind::SetTextColor,
        Some("#0969Da"),
    )
    .unwrap()
    .unwrap();
    let updated_source = apply(&colored, &updated);
    assert_eq!(updated_source, "#text(fill: rgb(\"#0969da\"))[中文] text");
    let workspace = crate::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
        .with_file("/workspace/main.typ", &updated_source);
    crate::TinymistSourceMapper::compile(workspace)
        .unwrap_or_else(|error| panic!("colored source should compile: {error}\n{updated_source}"));
}

#[test]
fn rejects_an_invalid_text_color_value() {
    let error = prepare_source_command_with_value(
        "text",
        0,
        4,
        SourceCommandKind::SetTextColor,
        Some("red"),
    )
    .unwrap_err();
    assert_eq!(
        error.to_string(),
        "text color must be a six-digit hexadecimal color"
    );
}

#[test]
fn toggles_typst_markup_pairs_without_string_scanning() {
    for (source, command) in [
        ("*strong*", SourceCommandKind::ToggleStrong),
        ("_emph_", SourceCommandKind::ToggleEmphasis),
        ("`raw`", SourceCommandKind::ToggleRaw),
    ] {
        let plan = prepare_source_command(source, 0, source.len(), command)
            .unwrap()
            .unwrap();
        assert_eq!(apply(source, &plan), &source[1..source.len() - 1]);
    }
}

#[test]
fn style_commands_preserve_attached_labels() {
    let strong = "*strong* <strong>";
    let unwrapped =
        prepare_source_command(strong, 0, strong.len(), SourceCommandKind::ToggleStrong)
            .unwrap()
            .unwrap();
    assert_eq!(apply(strong, &unwrapped), "strong <strong>");
    assert_eq!(unwrapped.selection_start_offset, 0);
    assert_eq!(unwrapped.selection_end_offset, "strong <strong>".len());

    let colored = "#text(fill: rgb(\"#d73a49\"))[Text] <colored>";
    let updated = prepare_source_command_with_value(
        colored,
        0,
        colored.len(),
        SourceCommandKind::SetTextColor,
        Some("#0969da"),
    )
    .unwrap()
    .unwrap();
    assert_eq!(
        apply(colored, &updated),
        "#text(fill: rgb(\"#0969da\"))[Text] <colored>"
    );

    for (command, expected) in [
        (SourceCommandKind::ToggleStrong, "*Text* <text>"),
        (SourceCommandKind::ToggleEmphasis, "_Text_ <text>"),
        (SourceCommandKind::ToggleRaw, "`Text` <text>"),
    ] {
        let source = "Text <text>";
        let plan = prepare_source_command(source, 0, source.len(), command)
            .unwrap()
            .unwrap();
        assert_eq!(apply(source, &plan), expected);
        assert_eq!(plan.selection_start_offset, 0);
        assert_eq!(plan.selection_end_offset, expected.len());
    }

    let source = "Text <first> <second>";
    let wrapped = prepare_source_command(source, 0, source.len(), SourceCommandKind::ToggleStrong)
        .unwrap()
        .unwrap();
    assert_eq!(apply(source, &wrapped), "*Text* <first> <second>");
    assert_eq!(
        wrapped.selection_end_offset,
        "*Text* <first> <second>".len()
    );

    let source = "Text <text>";
    let colored = prepare_source_command_with_value(
        source,
        0,
        source.len(),
        SourceCommandKind::SetTextColor,
        Some("#0969da"),
    )
    .unwrap()
    .unwrap();
    assert_eq!(
        apply(source, &colored),
        "#text(fill: rgb(\"#0969da\"))[Text] <text>"
    );
}

#[test]
fn uses_a_compilable_raw_function_when_inline_delimiters_are_unsafe() {
    for (source, expected) in [
        ("line\nbreak", "#raw(\"line\\nbreak\")"),
        ("a\\`b", "#raw(\"a\\\\`b\")"),
    ] {
        let wrapped = prepare_source_command(source, 0, source.len(), SourceCommandKind::ToggleRaw)
            .unwrap()
            .unwrap();
        let wrapped_source = apply(source, &wrapped);
        assert_eq!(wrapped_source, expected);

        let workspace = crate::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
            .with_file("/workspace/main.typ", &wrapped_source);
        crate::TinymistSourceMapper::compile(workspace).unwrap_or_else(|error| {
            panic!("safe inline raw should compile: {error}\n{wrapped_source}")
        });

        let unwrapped = prepare_source_command(
            &wrapped_source,
            0,
            wrapped_source.len(),
            SourceCommandKind::ToggleRaw,
        )
        .unwrap()
        .unwrap();
        assert_eq!(apply(&wrapped_source, &unwrapped), source);
    }
}

#[test]
fn uses_function_style_when_native_markup_markers_cannot_form_an_exact_node() {
    for (command, expected) in [
        (SourceCommandKind::ToggleStrong, "Nam#strong[e]"),
        (SourceCommandKind::ToggleEmphasis, "Nam#emph[e]"),
    ] {
        let wrapped = prepare_source_command("Name", 3, 4, command)
            .unwrap()
            .unwrap();
        let wrapped_source = apply("Name", &wrapped);
        assert_eq!(wrapped_source, expected);
        let workspace = crate::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
            .with_file("/workspace/main.typ", &wrapped_source);
        crate::TinymistSourceMapper::compile(workspace)
            .unwrap_or_else(|error| panic!("safe inline style should compile: {error}"));
        assert_eq!(
            wrapped.selection_start_offset..wrapped.selection_end_offset,
            3..expected.len()
        );

        let unwrapped = prepare_source_command(expected, 3, expected.len(), command)
            .unwrap()
            .unwrap();
        assert_eq!(apply(expected, &unwrapped), "Name");
        assert_eq!(
            unwrapped.selection_start_offset..unwrapped.selection_end_offset,
            3..4
        );
    }
}

#[test]
fn keeps_native_markup_pairs_when_the_typst_parser_accepts_the_exact_wrapper() {
    for (command, expected) in [
        (SourceCommandKind::ToggleStrong, "*Name*"),
        (SourceCommandKind::ToggleEmphasis, "_Name_"),
    ] {
        let plan = prepare_source_command("Name", 0, 4, command)
            .unwrap()
            .unwrap();
        assert_eq!(apply("Name", &plan), expected);
    }
}

#[test]
fn continues_typst_list_and_enum_markers_after_native_enter() {
    for (source, offset, expected) in [
        ("- item\n", "- item\n".len(), "- item\n- "),
        ("  - item\n", "  - item\n".len(), "  - item\n  - "),
        ("  - item\n  ", "  - item\n  ".len(), "  - item\n  - "),
        (
            "- [ ] unchecked\n",
            "- [ ] unchecked\n".len(),
            "- [ ] unchecked\n- [ ] ",
        ),
        (
            "- [x] checked\n",
            "- [x] checked\n".len(),
            "- [x] checked\n- [ ] ",
        ),
        (
            "  - [x] nested\n  ",
            "  - [x] nested\n  ".len(),
            "  - [x] nested\n  - [ ] ",
        ),
        ("- [y] text\n", "- [y] text\n".len(), "- [y] text\n- "),
        (
            "- before [ ] after\n",
            "- before [ ] after\n".len(),
            "- before [ ] after\n- ",
        ),
        (
            "- [ ]without-space\n",
            "- [ ]without-space\n".len(),
            "- [ ]without-space\n- ",
        ),
        ("- \nitem", "- \n".len(), "- \n- item"),
        ("  - \nitem", "  - \n".len(), "  - \n  - item"),
        ("+ item\n", "+ item\n".len(), "+ item\n+ "),
        ("3. item\n", "3. item\n".len(), "3. item\n4. "),
        ("3. \nitem\n4. next", "3. \n".len(), "3. \n4. item\n5. next"),
    ] {
        let plan = prepare_source_command(source, offset, offset, SourceCommandKind::ContinueList)
            .unwrap()
            .unwrap_or_else(|| panic!("missing continuation plan for {source:?}"));
        assert_eq!(apply(source, &plan), expected);
    }
}

#[test]
fn continues_structured_items_after_document_paragraph_enter() {
    for (source, start, expected, expected_caret) in [
        (
            "- item\n\n",
            "- item".len(),
            "- item\n- ",
            "- item\n- ".len(),
        ),
        (
            "+ item\n\n",
            "+ item".len(),
            "+ item\n+ ",
            "+ item\n+ ".len(),
        ),
        (
            "3. item\n\n",
            "3. item".len(),
            "3. item\n4. ",
            "3. item\n4. ".len(),
        ),
        (
            "/ term: description\n\n",
            "/ term: description".len(),
            "/ term: description\n/ :",
            "/ term: description\n/ ".len(),
        ),
    ] {
        let plan =
            prepare_source_command(source, start, start + 2, SourceCommandKind::ContinueList)
                .unwrap()
                .unwrap();
        assert_eq!(apply(source, &plan), expected);
        assert_eq!(plan.selection_start_offset, expected_caret);
        assert_eq!(plan.selection_end_offset, expected_caret);
    }
}

#[test]
fn splits_a_term_label_without_leaving_an_unclosed_term() {
    let source = "/ te~rm: description";
    let start = "/ te".len();
    let pending_workspace = crate::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
        .with_file("/workspace/main.typ", source);
    crate::TinymistSourceMapper::compile(pending_workspace).unwrap_or_else(|error| {
        panic!("pending paragraph Enter source should compile: {error}\n{source}")
    });
    let plan = prepare_source_command(
        source,
        start,
        start + 1,
        SourceCommandKind::FinishDocumentParagraphBreak,
    )
    .unwrap()
    .unwrap();
    let result = apply(source, &plan);
    assert_eq!(result, "/ te:\n/ rm: description");

    let workspace = crate::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
        .with_file("/workspace/main.typ", &result);
    crate::TinymistSourceMapper::compile(workspace)
        .unwrap_or_else(|error| panic!("split term source should compile: {error}\n{result}"));
}

#[test]
fn finishes_compilable_document_paragraph_breaks_for_plain_and_list_markup() {
    for (source, expected, expected_caret) in [
        ("段落~Next", "段落\n\nNext", "段落\n\n".len()),
        ("- item~", "- item\n- ", "- item\n- ".len()),
        (
            "/ term: description~",
            "/ term: description\n/ :",
            "/ term: description\n/ ".len(),
        ),
    ] {
        let start = source.find('~').unwrap();
        let pending_workspace = crate::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
            .with_file("/workspace/main.typ", source);
        crate::TinymistSourceMapper::compile(pending_workspace).unwrap_or_else(|error| {
            panic!("pending paragraph Enter source should compile: {error}\n{source}")
        });

        let plan = prepare_source_command(
            source,
            start,
            start + 1,
            SourceCommandKind::FinishDocumentParagraphBreak,
        )
        .unwrap()
        .unwrap();
        let result = apply(source, &plan);
        assert_eq!(result, expected);
        assert_eq!(plan.selection_start_offset, expected_caret);
        assert_eq!(plan.selection_end_offset, expected_caret);

        let workspace = crate::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
            .with_file("/workspace/main.typ", &result);
        crate::TinymistSourceMapper::compile(workspace).unwrap_or_else(|error| {
            panic!("finished paragraph Enter source should compile: {error}\n{result}")
        });
    }
}

#[test]
fn paragraph_enter_on_an_empty_list_item_does_not_leave_an_extra_blank_line() {
    for (source, start, expected) in [
        ("- \n\n", "- ".len(), "\n"),
        ("  - \n\n", "  - ".len(), "\n  "),
    ] {
        let plan =
            prepare_source_command(source, start, start + 2, SourceCommandKind::ContinueList)
                .unwrap()
                .unwrap();
        assert_eq!(apply(source, &plan), expected);
    }
}

#[test]
fn paragraph_enter_in_a_blank_paragraph_after_a_list_does_not_continue_the_list() {
    for prefix in ["- item\n\n", "+ item\n\n", "/ term: description\n\n"] {
        let source = format!("{prefix}\n\n");
        let start = prefix.len();
        let plan =
            prepare_source_command(&source, start, start + 2, SourceCommandKind::ContinueList)
                .unwrap();

        assert!(plan.is_none(), "source: {source:?}");
    }
}

#[test]
fn keeps_text_typed_after_document_paragraph_enter_in_the_continued_item() {
    for (source, start, expected, expected_caret) in [
        (
            "- item\n\nhello",
            "- item".len(),
            "- item\n- hello",
            "- item\n- ".len(),
        ),
        (
            "/ term: description\n\nnext",
            "/ term: description".len(),
            "/ term: description\n/ next:",
            "/ term: description\n/ ".len(),
        ),
    ] {
        let plan =
            prepare_source_command(source, start, start + 2, SourceCommandKind::ContinueList)
                .unwrap()
                .unwrap();
        assert_eq!(apply(source, &plan), expected);
        assert_eq!(plan.selection_start_offset, expected_caret);
        assert_eq!(plan.selection_end_offset, expected_caret);
    }
}

#[test]
fn preserves_plain_source_indentation_after_enter() {
    let source = "  text\n";
    let plan = prepare_source_command(
        source,
        source.len(),
        source.len(),
        SourceCommandKind::ContinueList,
    )
    .unwrap()
    .unwrap();
    assert_eq!(apply(source, &plan), "  text\n  ");
}

#[test]
fn raw_block_enter_uses_a_single_line_break_and_preserves_source_indentation() {
    for inserted_break in ["\n", "\n\n"] {
        let source = format!("#box[\n  ```typ\n    let value = 1{inserted_break}\n  ```\n]\n");
        let start = source.find("let value = 1").unwrap() + "let value = 1".len();
        let plan = prepare_source_command(
            &source,
            start,
            start + inserted_break.len(),
            SourceCommandKind::ContinueList,
        )
        .unwrap()
        .unwrap_or_else(|| panic!("missing raw indentation plan for {inserted_break:?}"));
        let expected = "#box[\n  ```typ\n    let value = 1\n    \n  ```\n]\n";

        assert_eq!(apply(&source, &plan), expected);
        assert_eq!(
            plan.selection_start_offset,
            expected.find("\n    \n").unwrap() + "\n    ".len(),
        );
        assert_eq!(plan.selection_end_offset, plan.selection_start_offset);
    }
}

#[test]
fn paragraph_enter_outside_raw_keeps_the_document_paragraph_break() {
    let source = "Paragraph\n\n\nNext";
    let start = "Paragraph".len();
    let plan =
        prepare_source_command(source, start, start + 2, SourceCommandKind::ContinueList).unwrap();

    assert!(plan.is_none());
}

#[test]
fn a_second_enter_removes_an_empty_list_item() {
    for (source, expected) in [("- item\n- \n", "- item\n\n"), ("- \n", "\n")] {
        let plan = prepare_source_command(
            source,
            source.len(),
            source.len(),
            SourceCommandKind::ContinueList,
        )
        .unwrap()
        .unwrap();
        assert_eq!(apply(source, &plan), expected);
    }
}

#[test]
fn exits_a_list_at_a_content_blocks_base_indentation() {
    let source = "#box([\n    - item\n    - \n\n\n    next\n])";
    let start = source.find("    - \n\n").unwrap() + "    - ".len();
    let plan = prepare_source_command(source, start, start + 2, SourceCommandKind::ContinueList)
        .unwrap()
        .unwrap();

    assert_eq!(
        apply(source, &plan),
        "#box([\n    - item\n\n    \n    next\n])"
    );
}

#[test]
fn enter_on_an_empty_nested_item_outdents_one_level_before_exiting() {
    for (source, expected) in [
        ("- parent\n  - \n", "- parent\n- "),
        ("- parent\n    - \n    ", "- parent\n- "),
        ("+ parent\n  + \n  ", "+ parent\n+ "),
    ] {
        let plan = prepare_source_command(
            source,
            source.len(),
            source.len(),
            SourceCommandKind::ContinueList,
        )
        .unwrap()
        .unwrap();
        assert_eq!(apply(source, &plan), expected);
        assert_eq!(
            plan.selection_start_offset,
            expected.len(),
            "caret should follow the outdented marker for {source:?}",
        );
    }
}

#[test]
fn enter_on_an_indented_empty_item_without_a_parent_exits_at_its_base_indentation() {
    let source = "  - \n";
    let plan = prepare_source_command(
        source,
        source.len(),
        source.len(),
        SourceCommandKind::ContinueList,
    )
    .unwrap()
    .unwrap();

    assert_eq!(apply(source, &plan), "\n  ");
    assert_eq!(plan.selection_start_offset, "\n  ".len());
    assert_eq!(plan.selection_end_offset, "\n  ".len());
}

#[test]
fn indents_and_outdents_only_ast_confirmed_list_lines() {
    let source = "- first\n- second";
    let indent = prepare_source_command(source, 2, source.len(), SourceCommandKind::IndentList)
        .unwrap()
        .unwrap();
    assert_eq!(apply(source, &indent), "  - first\n  - second");

    let nested = "  - nested";
    let outdent = prepare_source_command(
        nested,
        nested.len(),
        nested.len(),
        SourceCommandKind::OutdentList,
    )
    .unwrap()
    .unwrap();
    assert_eq!(apply(nested, &outdent), "- nested");

    let followed_by_text = "- first\n- second\nplain";
    let plain_start = followed_by_text.find("plain").unwrap();
    let selected_lines = prepare_source_command(
        followed_by_text,
        0,
        plain_start,
        SourceCommandKind::IndentList,
    )
    .unwrap()
    .unwrap();
    assert_eq!(
        apply(followed_by_text, &selected_lines),
        "  - first\n  - second\nplain"
    );

    assert!(
        prepare_source_command("plain text", 3, 3, SourceCommandKind::IndentList)
            .unwrap()
            .is_none()
    );
}

#[test]
fn indents_and_outdents_an_empty_list_item_at_its_caret() {
    let source = "- ";
    let indent = prepare_source_command(
        source,
        source.len(),
        source.len(),
        SourceCommandKind::IndentList,
    )
    .unwrap()
    .unwrap();
    assert_eq!(apply(source, &indent), "  - ");
    assert_eq!(indent.selection_start_offset, "  - ".len());

    let nested = "  - ";
    let outdent = prepare_source_command(
        nested,
        nested.len(),
        nested.len(),
        SourceCommandKind::OutdentList,
    )
    .unwrap()
    .unwrap();
    assert_eq!(apply(nested, &outdent), "- ");
    assert_eq!(outdent.selection_start_offset, "- ".len());
}

#[test]
fn indents_and_outdents_arbitrary_source_lines() {
    let source = "#let x = 1\n#show: x";
    let second_line_caret = source.find("show").unwrap();
    let indent = prepare_source_command(
        source,
        second_line_caret,
        second_line_caret,
        SourceCommandKind::IndentLines,
    )
    .unwrap()
    .unwrap();
    assert_eq!(apply(source, &indent), "#let x = 1\n  #show: x");
    assert_eq!(
        indent.selection_start_offset,
        second_line_caret + 2,
        "the caret follows the indented line",
    );

    let first_line_selection = prepare_source_command(
        source,
        0,
        source.find('\n').unwrap(),
        SourceCommandKind::IndentLines,
    )
    .unwrap()
    .unwrap();
    assert_eq!(
        apply(source, &first_line_selection),
        "  #let x = 1\n#show: x"
    );

    let indented = "\t#let x = 1\n  #show: x";
    let outdent =
        prepare_source_command(indented, 0, indented.len(), SourceCommandKind::OutdentLines)
            .unwrap()
            .unwrap();
    assert_eq!(apply(indented, &outdent), "#let x = 1\n#show: x");
}

#[test]
fn line_indent_moves_a_line_start_caret_after_the_new_indentation() {
    let plan = prepare_source_command("#let x = 1", 0, 0, SourceCommandKind::IndentLines)
        .unwrap()
        .unwrap();
    assert_eq!(apply("#let x = 1", &plan), "  #let x = 1");
    assert_eq!(plan.selection_start_offset, 2);
    assert_eq!(plan.selection_end_offset, 2);
}

#[test]
fn raw_code_rejects_list_indent_but_accepts_exact_source_line_indent() {
    let source = "```typ\n  let value = 1\n\tshow(value)\n```\n";
    let content_start = source.find("let value").unwrap();
    let content_end = source.find("\n```").unwrap();

    assert!(
        prepare_source_command(
            source,
            content_start,
            content_start,
            SourceCommandKind::IndentList,
        )
        .unwrap()
        .is_none()
    );

    let indent = prepare_source_command(
        source,
        content_start,
        content_end,
        SourceCommandKind::IndentLines,
    )
    .unwrap()
    .unwrap();
    let indented = "```typ\n    let value = 1\n  \tshow(value)\n```\n";
    assert_eq!(apply(source, &indent), indented);

    let outdent = prepare_source_command(
        indented,
        indented.find("let value").unwrap(),
        indented.find("\n```").unwrap(),
        SourceCommandKind::OutdentLines,
    )
    .unwrap()
    .unwrap();
    assert_eq!(apply(indented, &outdent), source);
}

#[test]
fn list_indentation_renumbers_only_the_affected_ordered_list_tree() {
    let source = "1. first\n2. second\n3. third";
    let second = source.find("second").unwrap();
    let indent = prepare_source_command(source, second, second, SourceCommandKind::IndentList)
        .unwrap()
        .unwrap();
    assert_eq!(apply(source, &indent), "1. first\n  1. second\n2. third");

    let nested = "1. first\n  1. second\n2. third";
    let second = nested.find("second").unwrap();
    let outdent = prepare_source_command(nested, second, second, SourceCommandKind::OutdentList)
        .unwrap()
        .unwrap();
    assert_eq!(apply(nested, &outdent), "1. first\n2. second\n3. third");
}

#[test]
fn full_line_indentation_keeps_explicit_ordered_list_numbering_semantic() {
    let source = "1. first\n2. second\n3. third";
    let second_line_start = source.find('\n').unwrap() + 1;
    let second_line_end = source[second_line_start..]
        .find('\n')
        .map(|offset| second_line_start + offset)
        .unwrap();
    let plan = prepare_source_command(
        source,
        second_line_start,
        second_line_end,
        SourceCommandKind::IndentLines,
    )
    .unwrap()
    .unwrap();
    assert_eq!(apply(source, &plan), "1. first\n  1. second\n2. third");
}

#[test]
fn ordered_list_normalization_is_scoped_to_the_selected_list_block() {
    let source = "1. untouched\n3. untouched\n\n7. selected\n9. selected";
    let selected = source.rfind("selected").unwrap();
    let plan = prepare_source_command(
        source,
        selected,
        selected,
        SourceCommandKind::NormalizeOrderedLists,
    )
    .unwrap()
    .unwrap();
    assert_eq!(
        apply(source, &plan),
        "1. untouched\n3. untouched\n\n7. selected\n8. selected"
    );
}

#[test]
fn does_not_treat_plain_text_comments_or_raw_as_lists() {
    for source in ["text\n", "// - item\n", "`- item`\n"] {
        assert!(
            prepare_source_command(
                source,
                source.len(),
                source.len(),
                SourceCommandKind::ContinueList,
            )
            .unwrap()
            .is_none()
        );
    }
}

#[test]
fn changes_real_heading_markers_and_ignores_raw_heading_text() {
    let source = "== Heading";
    let up = prepare_source_command(source, 4, 4, SourceCommandKind::IncreaseHeading)
        .unwrap()
        .unwrap();
    assert_eq!(apply(source, &up), "=== Heading");

    let down = prepare_source_command(source, 4, 4, SourceCommandKind::DecreaseHeading)
        .unwrap()
        .unwrap();
    assert_eq!(apply(source, &down), "= Heading");

    let raw = "`= Heading`";
    assert!(
        prepare_source_command(raw, 3, 3, SourceCommandKind::IncreaseHeading)
            .unwrap()
            .is_none()
    );
}

#[test]
fn sets_provider_confirmed_block_heading_levels_without_text_guessing() {
    let heading = "== Heading";
    let set_four = prepare_source_command(heading, 4, 4, SourceCommandKind::SetHeading4)
        .unwrap()
        .unwrap();
    assert_eq!(apply(heading, &set_four), "==== Heading");

    let paragraph = prepare_source_command(heading, 4, 4, SourceCommandKind::SetParagraph)
        .unwrap()
        .unwrap();
    assert_eq!(apply(heading, &paragraph), "Heading");

    let text = "First line\nSecond line";
    let set_three = prepare_source_command(
        text,
        "First line\nSec".len(),
        "First line\nSec".len(),
        SourceCommandKind::SetHeading3,
    )
    .unwrap()
    .unwrap();
    assert_eq!(apply(text, &set_three), "First line\n=== Second line");

    assert!(
        prepare_source_command("`Heading`", 2, 2, SourceCommandKind::SetHeading1)
            .unwrap()
            .is_none()
    );
}

#[test]
fn changes_a_labeled_heading_without_detaching_its_label() {
    let source = "=== Topics <topics>";
    let plan = prepare_source_command(source, 0, source.len(), SourceCommandKind::SetHeading2)
        .expect("labeled heading command should be valid")
        .expect("labeled heading should accept a provider block command");

    assert_eq!(apply(source, &plan), "== Topics <topics>");
}

#[test]
fn converts_provider_confirmed_typst_block_markers() {
    for (source, command, expected) in [
        ("Paragraph", SourceCommandKind::SetBulletList, "- Paragraph"),
        (
            "Paragraph",
            SourceCommandKind::SetNumberedList,
            "+ Paragraph",
        ),
        ("= Heading", SourceCommandKind::SetBulletList, "- Heading"),
        ("- item", SourceCommandKind::SetNumberedList, "+ item"),
        ("+ item", SourceCommandKind::SetParagraph, "item"),
        (
            "/ Term: detail",
            SourceCommandKind::SetParagraph,
            "Term: detail",
        ),
    ] {
        let plan = prepare_source_command(source, 0, source.len(), command)
            .unwrap()
            .unwrap();
        assert_eq!(apply(source, &plan), expected);
    }
}

#[test]
fn creates_a_compilable_term_item_from_a_provider_confirmed_block() {
    let source = "Concept";
    let plan = prepare_source_command(source, 0, source.len(), SourceCommandKind::SetTermList)
        .unwrap()
        .unwrap();
    let converted = apply(source, &plan);
    assert_eq!(converted, "/ Concept: ");
    let workspace = crate::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
        .with_file("/workspace/main.typ", &converted);
    crate::TinymistSourceMapper::compile(workspace)
        .unwrap_or_else(|error| panic!("term list conversion should compile: {error}"));
}

#[test]
fn inserts_a_real_blank_paragraph_below_the_captured_block() {
    for (source, end, expected, caret, expected_after_typing) in [
        ("Paragraph", 9, "Paragraph\n\n", 11, "Paragraph\n\nInserted"),
        (
            "ParagraphNext",
            9,
            "Paragraph\n\n\n\nNext",
            11,
            "Paragraph\n\nInserted\n\nNext",
        ),
        (
            "Paragraph\n\nNext",
            9,
            "Paragraph\n\n\n\nNext",
            11,
            "Paragraph\n\nInserted\n\nNext",
        ),
    ] {
        let plan = prepare_source_command(source, 0, end, SourceCommandKind::InsertParagraphBelow)
            .unwrap()
            .unwrap();
        assert_eq!(apply(source, &plan), expected);
        assert_eq!(plan.selection_start_offset, caret);
        assert_eq!(plan.selection_end_offset, caret);

        let mut after_typing = expected.to_owned();
        after_typing.insert_str(caret, "Inserted");
        assert_eq!(after_typing, expected_after_typing);
        let workspace = crate::MemoryWorkspace::new("/workspace", "/workspace/main.typ")
            .with_file("/workspace/main.typ", &after_typing);
        crate::TinymistSourceMapper::compile(workspace)
            .unwrap_or_else(|error| panic!("inserted paragraph should compile: {error}"));
    }
}

#[test]
fn deletes_a_provider_confirmed_block_with_its_adjacent_paragraph_break() {
    for (source, start, end, expected, caret) in [
        ("Alpha\n\nBeta", 0, 5, "Beta", 0),
        ("Alpha\n\nBeta", 7, 11, "Alpha", 5),
        ("= Heading\n\nBody", 0, 9, "Body", 0),
        (
            "=== Topics <topics>\n\nBody",
            0,
            "=== Topics <topics>".len(),
            "Body",
            0,
        ),
        ("Before\n\n- item\n\nAfter", 8, 14, "Before\n\nAfter", 8),
        ("Only", 0, 4, "", 0),
    ] {
        let plan = prepare_source_command(source, start, end, SourceCommandKind::DeleteBlock)
            .unwrap()
            .unwrap();
        assert_eq!(apply(source, &plan), expected);
        assert_eq!(plan.selection_start_offset, caret);
        assert_eq!(plan.selection_end_offset, caret);
    }
}

fn apply(source: &str, plan: &SourceCommandPlan) -> String {
    let mut output = source.to_owned();
    let mut edits = plan.edits.clone();
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.start_offset));
    for edit in edits {
        output.replace_range(edit.start_offset..edit.end_offset, &edit.replacement);
    }
    output
}
