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
        .document_target_on_adjacent_visual_line(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            origin.x,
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
        .document_target_on_adjacent_visual_line(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            origin.x,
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
        .document_target_on_adjacent_visual_line(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            origin.x,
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
        .document_target_on_adjacent_visual_line(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            origin.x,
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
        .document_target_on_adjacent_visual_line(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            origin.x,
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
        .document_target_on_adjacent_visual_line(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            origin.x,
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
        .document_target_on_adjacent_visual_line(
            MAIN_FILE,
            *start,
            DocumentTargetDirection::Down,
            Some(RenderedVisualNavigationOrigin::from(*origin)),
            origin.x,
            None,
            None,
        )
        .expect("visual navigation query should run")
        .expect("an adjacent source flow should cross the page");

    assert_eq!(result.target.kind, DocumentTargetKind::Text);
    assert_eq!(result.position.page_index, expected.page_index);
    assert!(result.target.range.start.offset > *start);
}
