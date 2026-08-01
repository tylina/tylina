use super::*;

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
fn resolves_rendered_field_access_values_as_complete_document_targets() {
    let source = "Symbols: #sym.AA #sym.acute\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for expression in ["#sym.AA", "#sym.acute"] {
        let expression_start = source.find(expression).expect("fixture has field access");
        let member_offset = expression_start + expression.find('.').unwrap() + 1;
        let target = snapshot
            .document_target_for_source_offset(MAIN_FILE, member_offset)
            .expect("document target query should run")
            .expect("rendered field access target should resolve");

        assert_eq!(target.kind.as_str(), "visibleStructure");
        assert_eq!(
            &source[target.range.start.offset..target.range.end.offset],
            expression
        );
    }
}

#[test]
fn resolves_document_points_without_flattening_editable_text_or_raw_content() {
    let source = "Text _emph_ `raw` #sym.AA $x + y$\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for text in ["Text", "emph", "raw"] {
        let offset = source.find(text).expect("fixture has editable text") + 1;
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                offset,
                Some(DocumentTargetContext {
                    selected_start_offset: offset,
                    selected_end_offset: offset,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Right,
                    intent: Some(DocumentTargetIntent::Point),
                }),
            )
            .expect("point target query should run")
            .expect("editable text point should resolve");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, offset);
        assert_eq!(target.range.end.offset, offset);
        let text_start = source.find(text).expect("fixture has editable text");
        let text_range = target
            .text_edit_range
            .expect("point text target should expose its exact syntax leaf");
        assert_eq!(text_range.start.offset, text_start);
        assert_eq!(text_range.end.offset, text_start + text.len());
    }

    for expression in ["#sym.AA", "$x + y$"] {
        let start = source
            .find(expression)
            .expect("fixture has visual expression");
        let offset = start + 1;
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                offset,
                Some(DocumentTargetContext {
                    selected_start_offset: offset,
                    selected_end_offset: offset,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Right,
                    intent: Some(DocumentTargetIntent::Point),
                }),
            )
            .expect("point target query should run")
            .expect("visual expression point should resolve");

        assert_eq!(target.kind, DocumentTargetKind::VisibleStructure);
        assert_eq!(
            &source[target.range.start.offset..target.range.end.offset],
            expression
        );
    }
}

#[test]
fn resolves_invisible_source_as_an_atomic_document_selection_target() {
    let source = "#let x = 1\n\n中文预览样例。\n";
    let visible_start = source.find("中文").expect("fixture has visible text");
    let visible_end = source.find('。').expect("fixture has punctuation") + '。'.len_utf8();
    let blank_line_offset = source.find("\n\n").expect("fixture has blank line") + 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line_offset,
            Some(DocumentTargetContext {
                selected_start_offset: visible_end,
                selected_end_offset: visible_end,
                origin_start_offset: Some(visible_end),
                origin_end_offset: Some(visible_end),
                direction: DocumentTargetDirection::Up,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .expect("selection target query should run")
        .expect("invisible selection target should resolve");

    assert_eq!(target.kind.as_str(), "invisibleSource");
    assert_eq!(target.range.start.offset, 0);
    assert!(target.range.end.offset <= visible_start);
}

#[test]
fn resolves_a_selected_let_definition_as_one_invisible_document_target() {
    let source = "#let x = 3\n\nVisible text.\n";
    let definition_end = source.find('\n').expect("fixture has a definition line");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            0,
            Some(DocumentTargetContext {
                selected_start_offset: 0,
                selected_end_offset: definition_end,
                origin_start_offset: Some(0),
                origin_end_offset: Some(definition_end),
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .expect("definition target query should run")
        .expect("let definition should resolve");

    assert_eq!(target.kind.as_str(), "invisibleSource");
    assert_eq!(target.range.start.offset, 0);
    assert!(target.range.end.offset >= definition_end);
}

#[test]
fn resolves_document_selection_across_plain_source_line_breaks() {
    let source = "First line\nSecond line\n";
    let previous_line_offset = source.find("line").expect("fixture has first line") + 2;
    let current_offset = source.find("Second").expect("fixture has second line") + 2;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            previous_line_offset,
            Some(DocumentTargetContext {
                selected_start_offset: current_offset,
                selected_end_offset: current_offset,
                origin_start_offset: Some(current_offset),
                origin_end_offset: Some(current_offset),
                direction: DocumentTargetDirection::Up,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .expect("selection target query should run")
        .expect("previous visible line target should resolve");

    assert_eq!(target.kind.as_str(), "text");
    assert_eq!(target.range.start.offset, previous_line_offset);
    assert_eq!(target.range.end.offset, previous_line_offset);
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
    let backspace_invisible_caret = source.find("Gamma").expect("fixture has trailing text");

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
    let backspace_invisible_target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            backspace_invisible_caret - 1,
            Some(DocumentTargetContext {
                selected_start_offset: backspace_invisible_caret,
                selected_end_offset: backspace_invisible_caret,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Left,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("document target query should run")
        .expect("backspace invisible probe should resolve");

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
    assert_eq!(backspace_invisible_target.kind.as_str(), "invisibleSource");
    assert_eq!(
        &source[backspace_invisible_target.range.start.offset
            ..backspace_invisible_target.range.end.offset],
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
fn resolves_backspace_after_an_empty_term_description_to_the_complete_term_item() {
    let term = "/ text:";
    let source = format!("{term}\nAfter.\n");
    let term_end = term.len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            term_end - 1,
            Some(DocumentTargetContext {
                selected_start_offset: term_end,
                selected_end_offset: term_end,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Left,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("empty term deletion query should run")
        .expect("backspace after an empty description should resolve the complete term item");

    assert_eq!(target.kind, DocumentTargetKind::VisibleStructure);
    assert_eq!(target.range.start.offset, 0);
    assert_eq!(target.range.end.offset, term_end);
}

#[test]
fn resolves_delete_before_an_empty_term_description_to_the_complete_term_item() {
    let term = "/ text:";
    let source = format!("{term}\nAfter.\n");
    let term_end = term.len();
    let caret = term_end - 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            term_end,
            Some(DocumentTargetContext {
                selected_start_offset: caret,
                selected_end_offset: caret,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("empty term forward deletion query should run")
        .expect("delete before an empty description should resolve the complete term item");

    assert_eq!(target.kind, DocumentTargetKind::VisibleStructure);
    assert_eq!(target.range.start.offset, 0);
    assert_eq!(target.range.end.offset, term_end);
}

#[test]
fn resolves_delete_before_a_nonempty_term_description_to_the_complete_term_item() {
    let term = "/ text: detail";
    let source = format!("{term}\nAfter.\n");
    let colon = term.find(':').expect("fixture has a term separator");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            colon + 1,
            Some(DocumentTargetContext {
                selected_start_offset: colon,
                selected_end_offset: colon,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("nonempty term forward deletion query should run")
        .expect("delete before a term separator should resolve the complete term item");

    assert_eq!(target.kind, DocumentTargetKind::VisibleStructure);
    assert_eq!(target.range.start.offset, 0);
    assert_eq!(target.range.end.offset, term.len());
}

#[test]
fn keeps_backspace_inside_a_nonempty_term_description_as_text_deletion() {
    let term = "/ text: detail";
    let source = format!("{term}\nAfter.\n");
    let caret = term.len();
    let candidate = caret - 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            candidate,
            Some(DocumentTargetContext {
                selected_start_offset: caret,
                selected_end_offset: caret,
                origin_start_offset: None,
                origin_end_offset: None,
                direction: DocumentTargetDirection::Left,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("nonempty term deletion query should run")
        .expect("ordinary description deletion should resolve as text");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, candidate);
    assert_eq!(target.range.end.offset, candidate);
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
fn resolves_text_leaf_transformed_into_owned_visual_as_visible_structure() {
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

    assert_eq!(target.kind.as_str(), "visibleStructure");
    assert_eq!(target.range.start.offset, raw_start);
    assert_eq!(target.range.end.offset, raw_end);
}

#[test]
fn classifies_empty_attached_content_as_a_visual_structure_without_rendered_boxes() {
    let source = "Before #box[] After\n";
    let structure_start = source.find("#box[]").expect("fixture has box");
    let structure_end = structure_start + "#box[]".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, structure_start + "#".len())
        .expect("empty attached content target query should run")
        .expect("empty attached content should resolve");

    assert_eq!(target.kind.as_str(), "visibleStructure");
    assert_eq!(target.range.start.offset, structure_start);
    assert_eq!(target.range.end.offset, structure_end);
}

#[test]
fn keeps_intrinsically_invisible_bindings_invisible_when_they_contain_content() {
    let source = "#let hidden = []\nAfter\n";
    let target_start = source.find("#let").expect("fixture has let binding");
    let target_end = source.find("\nAfter").expect("fixture has following text");
    let probe = source.find("hidden").expect("fixture has binding name");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, probe)
        .expect("invisible binding target query should run")
        .expect("invisible binding should resolve");

    assert_eq!(target.kind.as_str(), "invisibleSource");
    assert_eq!(target.range.start.offset, target_start);
    assert_eq!(target.range.end.offset, target_end);
}

#[test]
fn resolves_escaped_document_characters_as_atomic_deletion_targets() {
    for expression in ["\\*", "\\_", "\\`", "\\@", "\\\\"] {
        let source = format!("{expression}\n");
        let caret = expression.len();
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
            .expect("escaped deletion query should run")
            .expect("escaped character should resolve atomically");

        assert_ne!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, 0);
        assert_eq!(target.range.end.offset, expression.len());
    }
}

#[test]
fn continues_selection_past_already_selected_visible_and_invisible_structures() {
    for expression in ["#box[Body]", "#pagebreak()"] {
        let source = format!("First line\n{expression}\nThird line\n");
        let selected_start = source
            .find(expression)
            .expect("fixture has selected structure");
        let selected_end = selected_start + expression.len();
        let first_line_probe = source.find("First").expect("fixture has first line") + 3;
        let third_line_probe = source.find("Third").expect("fixture has third line") + 3;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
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
                .expect("selection should continue after an atomic structure");

            assert_eq!(target.kind, DocumentTargetKind::Text);
            assert_eq!(target.range.start.offset, candidate_offset);
            assert_eq!(target.range.end.offset, candidate_offset);
        }
    }
}

#[test]
fn keeps_character_selection_collapsed_at_an_ordinary_text_leaf_boundary() {
    let source = "= Fixture\n\nFletcher edit target for repeatable selection.\n";
    let text_start = source.find("Fletcher").expect("fixture has ordinary text");
    let caret = text_start + 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            text_start,
            Some(DocumentTargetContext {
                selected_start_offset: caret,
                selected_end_offset: caret,
                origin_start_offset: Some(caret),
                origin_end_offset: Some(caret),
                direction: DocumentTargetDirection::Left,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .expect("ordinary text selection query should run")
        .expect("ordinary text selection should resolve");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, text_start);
    assert_eq!(target.range.end.offset, text_start);
}

#[test]
fn keeps_drag_selection_exact_when_it_ends_in_directly_rendered_quote_text() {
    let source = "== 随手记\n\n#quote(block: true)[\n  好的内容\n]\n";
    let selection_start = source.find("随手记").expect("fixture has heading text");
    let selection_end = source.find("好的内").expect("fixture has quote text") + "好的内".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            selection_end,
            Some(DocumentTargetContext {
                selected_start_offset: selection_start,
                selected_end_offset: selection_start,
                origin_start_offset: Some(selection_start),
                origin_end_offset: Some(selection_start),
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .expect("quote text selection query should run")
        .expect("directly rendered quote text should resolve");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, selection_end);
    assert_eq!(target.range.end.offset, selection_end);
}

#[test]
fn expands_selection_from_attached_content_to_the_complete_outer_structure() {
    let source = "#rect[text sel]\nAfter.\n";
    let selection_start = source.find("sel").expect("fixture has selected text");
    let structure_end = source.find("\nAfter.").expect("fixture has following text");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_end,
            Some(DocumentTargetContext {
                selected_start_offset: selection_start,
                selected_end_offset: structure_end - 1,
                origin_start_offset: Some(selection_start),
                origin_end_offset: Some(selection_start),
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .expect("attached content selection query should run")
        .expect("crossing the content boundary should resolve the outer structure");

    assert_eq!(target.kind.as_str(), "visibleStructure");
    assert_eq!(target.range.start.offset, 0);
    assert_eq!(target.range.end.offset, structure_end);
}

#[test]
fn keeps_selection_exact_when_crossing_into_directly_rendered_attached_text() {
    let source = "Alpha #box[Beta] Omega\n";
    let inner_text_offset = source.find("Beta").expect("fixture has inner text") + 2;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            inner_text_offset,
            Some(DocumentTargetContext {
                selected_start_offset: 0,
                selected_end_offset: 0,
                origin_start_offset: Some(0),
                origin_end_offset: Some(0),
                direction: DocumentTargetDirection::Right,
                intent: Some(DocumentTargetIntent::Select),
            }),
        )
        .expect("cross-structure pointer selection query should run")
        .expect("crossing into directly rendered content should resolve its text caret");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, inner_text_offset);
    assert_eq!(target.range.end.offset, inner_text_offset);
}
