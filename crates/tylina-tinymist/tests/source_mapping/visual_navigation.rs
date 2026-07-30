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
fn keeps_the_visual_x_goal_across_different_text_sizes() {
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

    let first = snapshot
        .document_target_on_adjacent_visual_line(
            MAIN_FILE,
            start,
            DocumentTargetDirection::Down,
            Some(RenderedVisualNavigationOrigin::from(origin)),
            origin.x,
            None,
            None,
        )
        .expect("first visual navigation query should run")
        .expect("large line should be reachable");
    let second = snapshot
        .document_target_on_adjacent_visual_line(
            MAIN_FILE,
            first.target.range.start.offset,
            DocumentTargetDirection::Down,
            Some(RenderedVisualNavigationOrigin::from(first.position)),
            first.preferred_x,
            None,
            None,
        )
        .expect("second visual navigation query should run")
        .expect("final line should be reachable");

    assert_eq!(first.target.range.start.line, 4);
    assert_eq!(second.target.range.start.line, 6);
    assert_eq!(first.preferred_x, origin.x);
    assert_eq!(second.preferred_x, origin.x);
    assert!(
        first.position.height > origin.height * 2.0,
        "the destination should carry its real large-font line height: {first:?}",
    );
}

#[test]
fn moves_to_the_adjacent_visual_line_across_pages() {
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
        .expect("visual navigation query should run")
        .expect("the next page should have a visual target");

    assert_eq!(origin.page_index, 0);
    assert_eq!(result.position.page_index, 1);
    assert_eq!(result.target.kind, DocumentTargetKind::Text);
    assert_eq!(result.target.range.start.line, 3);
}
