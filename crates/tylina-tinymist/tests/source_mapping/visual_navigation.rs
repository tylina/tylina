use super::*;

#[test]
fn moves_between_wrapped_visual_lines_without_changing_source_lines() {
    let source = "#set page(width: 150pt, height: 220pt, margin: 12pt)\n\
#set text(size: 12pt)\n\
Alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike.\n";
    let start = source.find("bravo").expect("fixture has first visual line") + 2;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let result = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            Some(origin.x),
            None,
            None,
        )
        .expect("visual navigation query should run")
        .expect("wrapped paragraph should have a lower visual line");

    assert_eq!(result.target.kind, DocumentTargetKind::Text);
    assert_eq!(result.target.range.start.line, result.target.range.end.line);
    assert_eq!(result.target.range.start.line, 2);
    assert!(
        result.target.range.start.offset > start,
        "Down should advance within the same wrapped source line: {result:?}",
    );
    assert!(
        result.position.y > origin.y,
        "Down should land on lower rendered geometry: origin={origin:?}, result={result:?}",
    );
}

#[test]
fn moves_between_visual_lines_across_source_lines_in_one_paragraph() {
    let source = "#set page(width: 150pt, height: 220pt, margin: 12pt)\n\
#set text(size: 12pt)\n\
Alpha bravo charlie delta\n\
echo foxtrot golf hotel\n\
india juliet kilo lima mike.\n";
    let start = source.find("bravo").expect("fixture has first source line") + 2;
    let second_source_line = source.find("echo").expect("fixture has second source line");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let result = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            Some(origin.x),
            None,
            None,
        )
        .expect("visual navigation query should run")
        .expect("a source newline inside one paragraph should remain visually traversable");

    assert_eq!(result.target.kind, DocumentTargetKind::Text);
    assert!(
        result.target.range.start.offset >= second_source_line,
        "Down should cross the source newline when the rendered row does: {result:?}",
    );
    assert!(
        result.position.y > origin.y,
        "Down should land on the next rendered row: origin={origin:?}, result={result:?}",
    );

    let return_result = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            result.target.range.start.offset,
            DocumentTargetDirection::Up,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(result.position)),
            Some(origin.x),
            None,
            None,
        )
        .expect("reverse visual navigation query should run")
        .expect("Up should return across source newlines in the same paragraph");

    assert!(
        return_result.target.range.start.offset < second_source_line,
        "Up should return to the first source line: {return_result:?}",
    );
    assert!(
        return_result.position.y < result.position.y,
        "Up should land on the previous rendered row: result={result:?}, return={return_result:?}",
    );
}

#[test]
fn visual_down_skips_source_lines_that_share_the_rendered_row() {
    let source = "#set page(width: 150pt, height: 220pt, margin: 12pt)\n\
#set text(size: 12pt)\n\
Alpha\n\
bravo\n\
charlie\n\
delta\n\
echo\n\
foxtrot\n\
golf\n\
hotel\n\
india\n\
juliet\n\
kilo\n\
lima.\n";
    let start = source.find("Alpha").expect("fixture has first source line") + 2;
    let adjacent_source_line = source
        .find("bravo")
        .expect("fixture has adjacent source line");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let result = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            Some(origin.x),
            None,
            None,
        )
        .expect("visual navigation query should run")
        .expect("a visual move should skip source lines on the current rendered row");

    assert_eq!(result.target.kind, DocumentTargetKind::Text);
    assert!(
        result.target.range.start.offset > adjacent_source_line + "bravo".len(),
        "Down should not stop on the next source line when it shares the current row: {result:?}",
    );
    assert!(result.position.y > origin.y);
}

#[test]
fn visual_navigation_crosses_inline_markup_in_a_multiline_source_paragraph() {
    for markup in ["*bravo*", "_bravo_", "`bravo`"] {
        assert_visual_navigation_crosses_transparent_markup(markup);
    }
}

#[test]
fn visual_navigation_crosses_source_projected_inline_markers() {
    assert_visual_navigation_crosses_transparent_markup(r"\**bravo*\*");
}

#[test]
fn visual_navigation_crosses_scalar_markup_in_a_multiline_source_paragraph() {
    for markup in [r"\#", "...", "\"bravo\""] {
        assert_visual_navigation_crosses_transparent_markup(markup);
    }
}

fn assert_visual_navigation_crosses_transparent_markup(markup: &str) {
    let source = format!(
        "#set page(width: 150pt, height: 220pt, margin: 12pt)\n\
#set text(size: 12pt)\n\
Alpha\n\
{markup}\n\
charlie\n\
delta\n\
echo\n\
foxtrot\n\
golf\n\
hotel.\n"
    );
    let start = source.find("Alpha").expect("fixture has first source line") + 2;
    let markup_end = source.find(markup).expect("fixture has inline markup") + markup.len();
    let workspace =
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.clone());
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let down = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            Some(origin.x),
            None,
            None,
        )
        .expect("visual navigation query should run")
        .expect("inline text markup should be transparent to visual Down");

    assert_eq!(down.target.kind, DocumentTargetKind::Text);
    assert!(
        down.target.range.start.offset > markup_end,
        "Down should cross {markup:?}: {down:?}",
    );
    assert!(
        down.position.y > origin.y,
        "Down should reach a lower rendered row across {markup:?}",
    );

    let up = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            down.target.range.start.offset,
            DocumentTargetDirection::Up,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(down.position)),
            Some(origin.x),
            None,
            None,
        )
        .expect("reverse visual navigation query should run")
        .expect("inline text markup should be transparent to visual Up");

    assert!(
        up.target.range.start.offset < source.find(markup).expect("fixture has inline markup"),
        "Up should cross {markup:?}: {up:?}",
    );
    assert!(
        up.position.y < down.position.y,
        "Up should reach a higher rendered row across {markup:?}",
    );
}

#[test]
fn moves_to_rendered_visual_line_boundaries_in_a_wrapped_source_line() {
    let source = "#set page(width: 150pt, height: 220pt, margin: 12pt)\n\
#set text(size: 12pt)\n\
Alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike.\n";
    let start = source.find("bravo").expect("fixture has first visual line") + 2;
    let paragraph_end = source.rfind('\n').expect("fixture has paragraph end");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let start_target = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Left,
            DocumentVisualNavigationGranularity::VisualLine,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            None,
            None,
            None,
        )
        .expect("visual line start query should run")
        .expect("visual line start should resolve");
    let end_target = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Right,
            DocumentVisualNavigationGranularity::VisualLine,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            None,
            None,
            None,
        )
        .expect("visual line end query should run")
        .expect("visual line end should resolve");

    assert!(start_target.target.range.start.offset < start);
    assert!(end_target.target.range.start.offset > start);
    assert!(end_target.target.range.start.offset < paragraph_end);
    assert_eq!(start_target.position.page_index, origin.page_index);
    assert_eq!(end_target.position.page_index, origin.page_index);
    assert!(start_target.position.x < end_target.position.x);
}

#[test]
fn moves_to_the_first_and_last_rendered_document_boundaries() {
    let source = "#set page(width: 180pt, height: 100pt, margin: 12pt)\n\
First paragraph.\n\
\n\
Middle paragraph.\n\
\n\
Last paragraph.\n";
    let start = source.find("Middle").expect("fixture has middle paragraph") + 3;
    let first_start = source.find("First").expect("fixture has first paragraph");
    let last_start = source.find("Last").expect("fixture has last paragraph");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let first = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Up,
            DocumentVisualNavigationGranularity::Document,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            None,
            None,
            None,
        )
        .expect("document start query should run")
        .expect("document start should resolve");
    let last = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Document,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            None,
            None,
            None,
        )
        .expect("document end query should run")
        .expect("document end should resolve");

    assert_eq!(first.target.kind, DocumentTargetKind::Text);
    assert_eq!(first.target.range.start.offset, first_start);
    assert!(last.target.range.start.offset >= last_start);
    assert!(last.position.page_index >= first.position.page_index);
}

#[test]
fn declines_visual_navigation_across_invisible_style_rules() {
    let source = "#set page(width: 260pt, height: 260pt, margin: 12pt)\n\
#set text(size: 11pt)\n\
Small line with a long ending.\n\
#set text(size: 28pt)\n\
Large line.\n\
#set text(size: 13pt)\n\
Final line with another long ending.\n";
    let start = source.find("ending.").expect("fixture has first ending") + 3;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let result = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            Some(origin.x),
            None,
            None,
        )
        .expect("visual navigation query should run");

    assert!(
        result.is_none(),
        "an invisible set rule must be handled by semantic navigation: {result:?}",
    );
}

#[test]
fn moves_between_adjacent_plain_paragraphs() {
    let source = "#set page(width: 260pt, height: 260pt, margin: 12pt)\n\
First paragraph with a long ending.\n\
\n\
Second paragraph with another long ending.\n";
    let start = source.find("ending.").expect("fixture has first ending") + 3;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let result = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            Some(origin.x),
            None,
            None,
        )
        .expect("visual navigation query should run")
        .expect("an ordinary paragraph break should remain visually traversable");

    assert_eq!(result.target.kind, DocumentTargetKind::Text);
    assert_eq!(result.target.range.start.line, 3);
    assert_eq!(result.preferred_x, origin.x);
}

#[test]
fn declines_visual_navigation_across_an_explicit_page_break() {
    let source = "#set page(width: 180pt, height: 100pt, margin: 12pt)\n\
First page line.\n\
#pagebreak()\n\
Second page line.\n";
    let start = source
        .find("page line")
        .expect("fixture has first page text")
        + 4;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let result = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            Some(origin.x),
            None,
            None,
        )
        .expect("visual navigation query should run");

    assert!(
        result.is_none(),
        "an explicit page break must be handled by semantic navigation: {result:?}",
    );
}

#[test]
fn declines_visual_navigation_across_an_invisible_comment() {
    let source = "#set page(width: 260pt, height: 260pt, margin: 12pt)\n\
First visible line.\n\
// explain the transition\n\
Second visible line.\n";
    let start = source.find("visible line").expect("fixture has first line") + 5;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let result = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            Some(origin.x),
            None,
            None,
        )
        .expect("visual navigation query should run");

    assert!(
        result.is_none(),
        "an invisible comment must be handled by semantic navigation: {result:?}",
    );
}

#[test]
fn declines_visual_navigation_when_page_columns_require_a_flow_transition() {
    let mut source =
        "#set page(width: 300pt, height: 180pt, margin: 12pt, columns: 2)\n".to_owned();
    for index in 0..18 {
        source.push_str(&format!("Paragraph {index:02} with text.\n\n"));
    }
    let workspace =
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.clone());
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let start = source
        .find("Paragraph 07")
        .expect("fixture has the last first-column paragraph")
        + 5;
    let origin = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, start)
        .expect("origin mapping should run")
        .into_iter()
        .next()
        .expect("origin should have rendered geometry");

    let result = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            Some(origin.x),
            None,
            None,
        )
        .expect("visual navigation query should run");

    assert!(
        result.is_none(),
        "the page-global y order must not skip the second column: {result:?}",
    );
}

#[test]
fn moves_across_pages_when_the_source_flow_is_adjacent() {
    let mut source = "#set page(width: 220pt, height: 80pt, margin: 12pt)\n".to_owned();
    for index in 0..12 {
        source.push_str(&format!("Paragraph {index:02}.\n\n"));
    }
    let workspace =
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.clone());
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let paragraphs = (0..12)
        .map(|index| {
            let needle = format!("Paragraph {index:02}");
            let offset = source.find(&needle).expect("paragraph exists") + 5;
            let position = snapshot
                .rendered_positions_for_source_offset(MAIN_FILE, offset)
                .expect("paragraph mapping should run")
                .into_iter()
                .next()
                .expect("paragraph should have rendered geometry");
            (offset, position)
        })
        .collect::<Vec<_>>();
    let [(start, origin), (_, expected)] = paragraphs
        .windows(2)
        .find(|window| window[0].1.page_index < window[1].1.page_index)
        .expect("fixture should cross a page")
    else {
        unreachable!("windows always contain two paragraph positions")
    };

    let result = snapshot
        .document_target_for_visual_navigation(
            MAIN_FILE,
            *start,
            DocumentTargetDirection::Down,
            DocumentVisualNavigationGranularity::Character,
            Some(RenderedVisualNavigationOrigin::from(*origin)),
            Some(origin.x),
            None,
            None,
        )
        .expect("visual navigation query should run")
        .expect("an adjacent source flow should cross the page");

    assert_eq!(result.target.kind, DocumentTargetKind::Text);
    assert_eq!(result.position.page_index, expected.page_index);
    assert!(result.target.range.start.offset > *start);
}
