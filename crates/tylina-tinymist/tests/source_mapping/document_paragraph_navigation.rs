use super::*;

#[test]
fn vertical_navigation_skips_the_empty_source_line_inside_a_paragraph_break() {
    let source = "Alpha\n\nBeta\n";
    let alpha_column = source.find("Alpha").expect("fixture has first paragraph") + 2;
    let blank_line = source.find("\n\n").expect("fixture has paragraph break") + 1;
    let beta_column = source.find("Beta").expect("fixture has second paragraph") + 2;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (selected_offset, direction, expected_offset) in [
        (alpha_column, DocumentTargetDirection::Down, beta_column),
        (beta_column, DocumentTargetDirection::Up, alpha_column),
    ] {
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                blank_line,
                Some(DocumentTargetContext {
                    selected_start_offset: selected_offset,
                    selected_end_offset: selected_offset,
                    origin_start_offset: Some(selected_offset),
                    origin_end_offset: Some(selected_offset),
                    direction,
                    intent: None,
                }),
            )
            .expect("paragraph navigation target query should run")
            .expect("vertical navigation should resolve beyond the paragraph break");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, expected_offset);
        assert_eq!(target.range.end.offset, expected_offset);
    }
}

#[test]
fn vertical_navigation_reaches_a_trailing_empty_paragraph_in_one_step() {
    let source = "Alpha\n\n";
    let alpha_start = source.find("Alpha").expect("fixture has paragraph");
    let blank_line = source.find("\n\n").expect("fixture has paragraph break") + 1;
    let trailing_paragraph = source.len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let down = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line,
            Some(DocumentTargetContext {
                selected_start_offset: alpha_start,
                selected_end_offset: alpha_start,
                origin_start_offset: Some(alpha_start),
                origin_end_offset: Some(alpha_start),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("trailing paragraph navigation query should run")
        .expect("Down should reach the trailing paragraph");
    assert_eq!(down.kind, DocumentTargetKind::Text);
    assert_eq!(down.range.start.offset, trailing_paragraph);
    assert_eq!(down.range.end.offset, trailing_paragraph);

    let up = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line,
            Some(DocumentTargetContext {
                selected_start_offset: trailing_paragraph,
                selected_end_offset: trailing_paragraph,
                origin_start_offset: Some(trailing_paragraph),
                origin_end_offset: Some(trailing_paragraph),
                direction: DocumentTargetDirection::Up,
                intent: None,
            }),
        )
        .expect("leading paragraph navigation query should run")
        .expect("Up should cross the paragraph break");
    assert_eq!(up.kind, DocumentTargetKind::Text);
    assert_eq!(up.range.start.offset, alpha_start);
    assert_eq!(up.range.end.offset, alpha_start);
}

#[test]
fn vertical_navigation_keeps_leading_blank_lines_as_placeholder_anchors() {
    let source = "\n\nAlpha\n";
    let alpha_start = source.find("Alpha").expect("fixture has paragraph");
    let blank_line = source
        .find("\n\n")
        .expect("fixture has leading blank lines")
        + 1;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line,
            Some(DocumentTargetContext {
                selected_start_offset: alpha_start,
                selected_end_offset: alpha_start,
                origin_start_offset: Some(alpha_start),
                origin_end_offset: Some(alpha_start),
                direction: DocumentTargetDirection::Up,
                intent: None,
            }),
        )
        .expect("leading blank line navigation query should run");

    let target = target.expect("provider should confirm the blank-line placeholder");
    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert!(target.placeholder_anchor);
    assert_eq!(target.range.start.offset, blank_line);
    assert_eq!(target.range.end.offset, blank_line);
}

#[test]
fn vertical_paragraph_navigation_preserves_the_frontend_utf16_column() {
    let source = "A😀B\n\n中文档\n";
    let origin = source.find('😀').expect("fixture has emoji") + '😀'.len_utf8();
    let blank_line = source.find("\n\n").expect("fixture has paragraph break") + 1;
    let destination = source.find("中文档").expect("fixture has CJK line") + "中文档".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line,
            Some(DocumentTargetContext {
                selected_start_offset: origin,
                selected_end_offset: origin,
                origin_start_offset: Some(origin),
                origin_end_offset: Some(origin),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("mixed text paragraph navigation query should run")
        .expect("mixed text paragraph navigation should resolve");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, destination);
    assert_eq!(target.range.end.offset, destination);
}

#[test]
fn vertical_paragraph_navigation_keeps_the_destination_semantic_target() {
    for (source, expected_kind, target_marker) in [
        (
            "Alpha\n\n= Heading\n",
            DocumentTargetKind::VisibleStructure,
            "= Heading",
        ),
        (
            "Alpha\n\n#set text(red)\nBeta\n",
            DocumentTargetKind::InvisibleSource,
            "#set text(red)",
        ),
    ] {
        let origin = source.find("Alpha").expect("fixture has first paragraph");
        let blank_line = source.find("\n\n").expect("fixture has paragraph break") + 1;
        let expected_start = source
            .find(target_marker)
            .expect("fixture has semantic target");
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                blank_line,
                Some(DocumentTargetContext {
                    selected_start_offset: origin,
                    selected_end_offset: origin,
                    origin_start_offset: Some(origin),
                    origin_end_offset: Some(origin),
                    direction: DocumentTargetDirection::Down,
                    intent: None,
                }),
            )
            .expect("semantic paragraph navigation query should run")
            .expect("semantic destination should resolve");

        assert_eq!(target.kind, expected_kind);
        assert_eq!(target.range.start.offset, expected_start);
    }
}

#[test]
fn vertical_navigation_from_empty_paragraph_skips_destination_indentation() {
    let source = "#let cols(left, right) = grid(columns: (1fr, 1fr), left, right)\n\
#cols[\n  #v(0.4em)\n\n  #rect[Target.]\n][\n  Other.\n]\n";
    let blank_line = source.find("\n\n").expect("fixture has an empty paragraph") + 1;
    let next_line_start = blank_line + 1;
    let structure_start = source
        .find("#rect")
        .expect("fixture has a visible structure");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            next_line_start,
            Some(DocumentTargetContext {
                selected_start_offset: blank_line,
                selected_end_offset: blank_line,
                origin_start_offset: Some(blank_line),
                origin_end_offset: Some(blank_line),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("empty paragraph navigation query should run")
        .expect("Down should enter the adjacent visible structure");

    assert_eq!(target.kind, DocumentTargetKind::VisibleStructure);
    assert_eq!(target.range.start.offset, structure_start);

    let previous_line_start = source
        .find("  #v")
        .expect("fixture has an indented structure");
    let previous_structure_start = source.find("#v").expect("fixture has a previous structure");
    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            previous_line_start,
            Some(DocumentTargetContext {
                selected_start_offset: blank_line,
                selected_end_offset: blank_line,
                origin_start_offset: Some(blank_line),
                origin_end_offset: Some(blank_line),
                direction: DocumentTargetDirection::Up,
                intent: None,
            }),
        )
        .expect("reverse empty paragraph navigation query should run")
        .expect("Up should enter the adjacent semantic structure");

    assert_eq!(target.kind, DocumentTargetKind::InvisibleSource);
    assert_eq!(target.range.start.offset, previous_structure_start);
}

#[test]
fn vertical_navigation_keeps_an_indented_content_block_closing_boundary_as_an_anchor() {
    let source = "#rect[\n  Body.\n\n  ]\n";
    let blank_line = source
        .find("\n\n")
        .expect("fixture has a trailing empty paragraph")
        + 1;
    let closing_line_start = blank_line + 1;
    let closing_boundary = source.find(']').expect("fixture has a closing boundary");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            closing_line_start,
            Some(DocumentTargetContext {
                selected_start_offset: blank_line,
                selected_end_offset: blank_line,
                origin_start_offset: Some(blank_line),
                origin_end_offset: Some(blank_line),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("closing boundary navigation query should run");

    assert_placeholder_target(target, closing_boundary);
}

#[test]
fn vertical_navigation_enters_indented_paragraph_text_from_trailing_paragraph() {
    let source = "\
#set page(width: 520pt, height: 680pt, margin: 38pt)

= Nodes argument review


    The tags below are positional arguments of one `stack` call.


    The following cards are adjacent content arguments.

";
    let trailing_paragraph = source.len();
    let blank_line = trailing_paragraph - 1;
    let expected_offset = source
        .find("The following cards")
        .expect("fixture has indented paragraph");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            blank_line,
            Some(DocumentTargetContext {
                selected_start_offset: trailing_paragraph,
                selected_end_offset: trailing_paragraph,
                origin_start_offset: Some(trailing_paragraph),
                origin_end_offset: Some(trailing_paragraph),
                direction: DocumentTargetDirection::Up,
                intent: None,
            }),
        )
        .expect("indented paragraph navigation query should run")
        .expect("Up should enter the adjacent indented paragraph");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, expected_offset);
    assert_eq!(target.range.end.offset, expected_offset);
}

#[test]
fn vertical_paragraph_navigation_preserves_column_after_each_lines_indentation() {
    let source = "    Alpha text\n\n  Beta text\n";
    let alpha_offset = source.find("Alpha").expect("fixture has first paragraph") + 3;
    let blank_line = source.find("\n\n").expect("fixture has paragraph break") + 1;
    let beta_offset = source.find("Beta").expect("fixture has second paragraph") + 3;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (origin, direction, expected_offset) in [
        (alpha_offset, DocumentTargetDirection::Down, beta_offset),
        (beta_offset, DocumentTargetDirection::Up, alpha_offset),
    ] {
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                blank_line,
                Some(DocumentTargetContext {
                    selected_start_offset: origin,
                    selected_end_offset: origin,
                    origin_start_offset: Some(origin),
                    origin_end_offset: Some(origin),
                    direction,
                    intent: None,
                }),
            )
            .expect("indented column navigation query should run")
            .expect("vertical move should enter the adjacent indented paragraph");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, expected_offset);
        assert_eq!(target.range.end.offset, expected_offset);
    }
}

#[test]
fn vertical_navigation_crosses_an_internal_content_block_paragraph_break() {
    let source = "\
#let chalk-card(title, body, accent: none) = body

#chalk-card([Simple Graphs], [
    No loops or multiple edges. The most common type studied in introductory courses.

    Example: friendship networks, road maps.
], accent: red)
";
    let first_paragraph = source
        .find("No loops")
        .expect("fixture has first body paragraph");
    let second_paragraph = source
        .find("Example")
        .expect("fixture has second body paragraph");
    let text_column = "Example".len();
    let blank_line = source
        .find("courses.\n\n")
        .expect("fixture has internal body paragraph break")
        + "courses.\n".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (origin, direction, expected_offset) in [
        (
            second_paragraph + text_column,
            DocumentTargetDirection::Up,
            first_paragraph + text_column,
        ),
        (
            first_paragraph + text_column,
            DocumentTargetDirection::Down,
            second_paragraph + text_column,
        ),
    ] {
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                blank_line,
                Some(DocumentTargetContext {
                    selected_start_offset: origin,
                    selected_end_offset: origin,
                    origin_start_offset: Some(origin),
                    origin_end_offset: Some(origin),
                    direction,
                    intent: None,
                }),
            )
            .expect("content block paragraph navigation query should run")
            .expect("vertical move should cross the internal content block paragraph break");

        assert_eq!(target.kind, DocumentTargetKind::Text);
        assert_eq!(target.range.start.offset, expected_offset);
        assert_eq!(target.range.end.offset, expected_offset);
    }
}

#[test]
fn vertical_navigation_keeps_content_block_boundary_paragraphs_as_anchors() {
    for (source, origin_marker, direction) in [
        (
            "#rect[\n\n    Body text.\n]\n",
            "Body text.",
            DocumentTargetDirection::Up,
        ),
        (
            "#rect[\n    Body text.\n\n]\n",
            "Body text.",
            DocumentTargetDirection::Down,
        ),
    ] {
        let origin = source.find(origin_marker).expect("fixture has body text");
        let blank_line = source
            .find("\n\n")
            .expect("fixture has boundary paragraph break")
            + 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                blank_line,
                Some(DocumentTargetContext {
                    selected_start_offset: origin,
                    selected_end_offset: origin,
                    origin_start_offset: Some(origin),
                    origin_end_offset: Some(origin),
                    direction,
                    intent: None,
                }),
            )
            .expect("content block boundary navigation query should run");

        assert_placeholder_target(target, blank_line);
    }
}

#[test]
fn vertical_navigation_keeps_block_raw_delimiters_as_anchors() {
    let source = "#let code-block(title, body) = body\n\
#code-block([API Request])[\n\
  ```http\n\
  {\n\
    \"content\": \"Explain...\"\n\
  }\n\
  ```\n\
]\n\
\n\
Next paragraph.\n";
    let last_line = source.rfind('}').expect("fixture has final raw line");
    let closing_delimiter = source.rfind("```").expect("fixture has closing delimiter");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            closing_delimiter,
            Some(DocumentTargetContext {
                selected_start_offset: last_line,
                selected_end_offset: last_line,
                origin_start_offset: Some(last_line),
                origin_end_offset: Some(last_line),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("raw delimiter navigation query should run");

    assert_placeholder_target(target, closing_delimiter);
}

#[test]
fn vertical_navigation_reaches_a_transformed_block_raw_closing_delimiter() {
    let source = "#import \"@preview/codly:1.3.0\": *\n\
#import \"@preview/codly-languages:0.1.1\": *\n\
#show: codly-init.with()\n\
#codly(languages: codly-languages)\n\
#let code-block(title, body) = body\n\
#code-block([API Request])[\n\
  ```http\n\
  {\n\
    \"content\": \"Explain...\"\n\
  }\n\
  ```\n\
]\n\
\n\
Next paragraph.\n";
    let next_paragraph = source
        .find("Next paragraph")
        .expect("fixture has following paragraph");
    let closing_delimiter = source.rfind("```").expect("fixture has closing delimiter");
    let indentation = source[..closing_delimiter]
        .rfind('\n')
        .map_or(0, |offset| offset + 1);
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            indentation,
            Some(DocumentTargetContext {
                selected_start_offset: next_paragraph,
                selected_end_offset: next_paragraph,
                origin_start_offset: Some(next_paragraph),
                origin_end_offset: Some(next_paragraph),
                direction: DocumentTargetDirection::Up,
                intent: None,
            }),
        )
        .expect("transformed raw delimiter navigation query should run");

    let target = target.expect("closing raw delimiter must remain reachable");
    assert_eq!(target.range.start.offset, closing_delimiter);
}

#[test]
fn vertical_navigation_selects_an_inline_visible_structure_at_its_boundary() {
    let source = "#let stat-row(..items) = grid(..items.pos().map(item => item.at(\"value\")))\n\
#stat-row(\n\
  (value: [98.7%]),\n\
  (value: [#sym.lt 0.1%]),\n\
)\n";
    let origin = source.find("98.7%").expect("fixture has origin text");
    let candidate = source
        .find("#sym.lt")
        .expect("fixture has inline structure");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            candidate,
            Some(DocumentTargetContext {
                selected_start_offset: origin,
                selected_end_offset: origin,
                origin_start_offset: Some(origin),
                origin_end_offset: Some(origin),
                direction: DocumentTargetDirection::Down,
                intent: None,
            }),
        )
        .expect("inline structure navigation query should run")
        .expect("vertical navigation must not stall on an inline structure boundary");

    assert_eq!(target.kind, DocumentTargetKind::VisibleStructure);
    assert_eq!(target.range.start.offset, candidate);
    assert_eq!(target.range.end.offset, candidate + "#sym.lt".len());
}
