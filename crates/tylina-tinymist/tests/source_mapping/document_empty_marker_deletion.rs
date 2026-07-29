use super::*;

#[test]
fn resolves_empty_structure_markers_as_atomic_backspace_targets() {
    for (line, caret, expected_start, expected_end) in [
        ("= ", 2, 0, 2),
        ("- ", 2, 0, 2),
        ("+ ", 2, 0, 2),
        ("1. ", 3, 0, 3),
        ("/ :", 2, 0, 3),
        ("-   ", 4, 0, 4),
        ("  - ", 4, 2, 4),
        ("  / :", 4, 2, 5),
    ] {
        let source = format!("{line}\nAfter.\n");
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                caret - 1,
                Some(DocumentTargetContext {
                    selected_start_offset: caret,
                    selected_end_offset: caret,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Left,
                    intent: Some(DocumentTargetIntent::Delete),
                }),
            )
            .expect("empty marker deletion query should run")
            .expect("empty marker should resolve atomically");

        assert_eq!(target.kind, DocumentTargetKind::Text, "{line:?}");
        assert_eq!(target.range.start.offset, expected_start, "{line:?}");
        assert_eq!(target.range.end.offset, expected_end, "{line:?}");
    }
}

#[test]
fn keeps_backspace_inside_nonempty_structures_as_text_deletion() {
    for line in ["= Title", "- item", "+ item", "1. item", "/ term: detail"] {
        let source = format!("{line}\nAfter.\n");
        let caret = line.len();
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
            .expect("nonempty structure deletion query should run")
            .expect("ordinary structure text should resolve as text");

        assert_eq!(target.kind, DocumentTargetKind::Text, "{line:?}");
        assert_eq!(target.range.start.offset, candidate, "{line:?}");
        assert_eq!(target.range.end.offset, candidate, "{line:?}");
    }
}

#[test]
fn does_not_treat_comments_as_empty_structure_content() {
    for line in ["= // keep", "- // keep", "+ // keep", "/ : /* keep */"] {
        let source = format!("{line}\nAfter.\n");
        let caret = line.len();
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                caret - 1,
                Some(DocumentTargetContext {
                    selected_start_offset: caret,
                    selected_end_offset: caret,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Left,
                    intent: Some(DocumentTargetIntent::Delete),
                }),
            )
            .expect("comment-owned deletion query should run");

        assert!(
            !target.is_some_and(|target| {
                target.kind == DocumentTargetKind::Text
                    && target.range.start.offset == 0
                    && target.range.end.offset == line.len()
            }),
            "{line:?} must not resolve as an empty marker",
        );
    }
}

#[test]
fn keeps_forward_delete_after_empty_structure_slots_on_the_text_merge_path() {
    for (line, caret) in [("= ", 2), ("- ", 2), ("+ ", 2), ("1. ", 3), ("/ :", 3)] {
        let source = format!("{line}\nAfter.\n");
        let workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source.clone());
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                caret + 1,
                Some(DocumentTargetContext {
                    selected_start_offset: caret,
                    selected_end_offset: caret,
                    origin_start_offset: None,
                    origin_end_offset: None,
                    direction: DocumentTargetDirection::Right,
                    intent: Some(DocumentTargetIntent::Delete),
                }),
            )
            .expect("forward deletion query should run")
            .expect("the next text boundary should remain editable");

        assert_eq!(target.kind, DocumentTargetKind::Text, "{line:?}");
        assert_eq!(target.range.start.offset, caret + 1, "{line:?}");
        assert_eq!(target.range.end.offset, caret + 1, "{line:?}");

        let merged_source = format!("{line}After.\n");
        let merged_workspace =
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, merged_source);
        TinymistSourceMapper::compile(merged_workspace)
            .unwrap_or_else(|error| panic!("{line:?} should accept the merged text: {error}"));
    }
}
