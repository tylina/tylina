use super::*;

#[test]
fn enters_comments_as_invisible_targets_from_the_preceding_line() {
    for (prefix, comment) in [
        ("", "// test"),
        ("", "/* test */"),
        ("A", "// test"),
        ("A", "/* test */"),
    ] {
        let source = format!("{prefix}\n{comment}\n");
        let comment_start = source.find(comment).expect("fixture has comment");
        let comment_end = comment_start + comment.len();
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                comment_start,
                Some(DocumentTargetContext {
                    selected_start_offset: 0,
                    selected_end_offset: 0,
                    origin_start_offset: Some(0),
                    origin_end_offset: Some(0),
                    direction: DocumentTargetDirection::Down,
                    intent: None,
                }),
            )
            .expect("comment target query should run")
            .expect("comment should be enterable from the previous line");

        assert_eq!(target.kind.as_str(), "invisibleSource");
        assert_eq!(target.range.start.offset, comment_start);
        assert_eq!(target.range.end.offset, comment_end);
    }
}

#[test]
fn groups_adjacent_line_comments_as_one_invisible_target() {
    let comments = "// ══════════════════════════════════════\n\
// Title Slide\n\
// ══════════════════════════════════════";
    let source = format!("A\n{comments}\nB\n");
    let comment_start = source.find(comments).expect("fixture has comments");
    let comment_end = comment_start + comments.len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    for (relative_offset, _) in comments.match_indices("//") {
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                comment_start + relative_offset,
                Some(DocumentTargetContext {
                    selected_start_offset: 0,
                    selected_end_offset: 0,
                    origin_start_offset: Some(0),
                    origin_end_offset: Some(0),
                    direction: DocumentTargetDirection::Down,
                    intent: None,
                }),
            )
            .expect("comment target query should run")
            .expect("adjacent comments should resolve as one target");

        assert_eq!(target.kind.as_str(), "invisibleSource");
        assert_eq!(target.range.start.offset, comment_start);
        assert_eq!(target.range.end.offset, comment_end);
    }
}
