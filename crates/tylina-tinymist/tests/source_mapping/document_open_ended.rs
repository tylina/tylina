use super::*;

#[test]
fn token_ended_visual_structures_select_before_crossing_their_terminator() {
    for (source, expression) in [
        ("#sym.AA \n", "#sym.AA"),
        ("#sym.AA;\n", "#sym.AA"),
        ("#sym.AA\n", "#sym.AA"),
    ] {
        let structure_start = source.find(expression).expect("fixture has expression");
        let structure_end = structure_start + expression.len();
        let atomic_end = if source.as_bytes().get(structure_end) == Some(&b';') {
            structure_end + 1
        } else {
            structure_end
        };
        let selected_offset = structure_end + 1;
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

        let target = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                structure_end,
                Some(DocumentTargetContext {
                    selected_start_offset: selected_offset,
                    selected_end_offset: selected_offset,
                    origin_start_offset: Some(selected_offset),
                    origin_end_offset: Some(selected_offset),
                    direction: DocumentTargetDirection::Left,
                    intent: None,
                }),
            )
            .expect("token-ended navigation target query should run")
            .expect("token-ended visual structure should select before its terminator");

        let from_left = snapshot
            .document_target_for_source_offset_with_context(
                MAIN_FILE,
                structure_start + 1,
                Some(DocumentTargetContext {
                    selected_start_offset: structure_start,
                    selected_end_offset: structure_start,
                    origin_start_offset: Some(structure_start),
                    origin_end_offset: Some(structure_start),
                    direction: DocumentTargetDirection::Right,
                    intent: None,
                }),
            )
            .expect("left-entry navigation target query should run")
            .expect("open-ended visual structure should select when entered from the left");

        for target in [target, from_left] {
            assert_eq!(target.kind.as_str(), "visibleStructure");
            assert_eq!(target.range.start.offset, structure_start);
            assert_eq!(target.range.end.offset, atomic_end);
            assert!(target.open_ended);
        }
    }
}

#[test]
fn semicolon_terminated_open_expression_deletes_as_one_source_target() {
    let source = "#sym.AA;\n";
    let atomic_end = source.find('\n').expect("fixture has line ending");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            atomic_end,
            Some(DocumentTargetContext {
                selected_start_offset: atomic_end,
                selected_end_offset: atomic_end,
                origin_start_offset: Some(atomic_end),
                origin_end_offset: Some(atomic_end),
                direction: DocumentTargetDirection::Left,
                intent: Some(DocumentTargetIntent::Delete),
            }),
        )
        .expect("deletion target query should run")
        .expect("terminated symbol should remain one deletion target");

    assert_eq!(
        &source[target.range.start.offset..target.range.end.offset],
        "#sym.AA;"
    );
    assert!(target.open_ended);
}

#[test]
fn standalone_hashed_identifiers_use_the_common_open_ended_target_capability() {
    let source = "#let val = 3\n#val \n";
    let expression = "#val";
    let structure_start = source
        .rfind(expression)
        .expect("fixture has identifier expression");
    let structure_end = structure_start + expression.len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let from_left = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_start + 1,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_start,
                origin_start_offset: Some(structure_start),
                origin_end_offset: Some(structure_start),
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("left-entry target query should run")
        .expect("hashed identifier should select when entered from the left");
    let from_terminator = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_end,
            Some(DocumentTargetContext {
                selected_start_offset: structure_end + 1,
                selected_end_offset: structure_end + 1,
                origin_start_offset: Some(structure_end + 1),
                origin_end_offset: Some(structure_end + 1),
                direction: DocumentTargetDirection::Left,
                intent: None,
            }),
        )
        .expect("terminator-entry target query should run")
        .expect("hashed identifier should select before crossing its terminator");

    for target in [from_left, from_terminator] {
        assert_eq!(target.kind.as_str(), "visibleStructure");
        assert_eq!(target.range.start.offset, structure_start);
        assert_eq!(target.range.end.offset, structure_end);
        assert!(target.open_ended);
    }
}

#[test]
fn standalone_hashed_identifiers_without_output_are_invisible_targets() {
    let source = "#let val = none\n\n#val\n";
    let expression = "#val";
    let structure_start = source
        .rfind(expression)
        .expect("fixture has identifier expression");
    let structure_end = structure_start + expression.len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_start + 1,
            Some(DocumentTargetContext {
                selected_start_offset: structure_start,
                selected_end_offset: structure_start,
                origin_start_offset: Some(structure_start),
                origin_end_offset: Some(structure_start),
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("identifier target query should run")
        .expect("unrendered hashed identifier should remain an editable target");

    assert_eq!(target.kind.as_str(), "invisibleSource");
    assert_eq!(target.range.start.offset, structure_start);
    assert_eq!(target.range.end.offset, structure_end);
    assert!(target.open_ended);
}

#[test]
fn references_share_the_open_ended_document_target_capability() {
    let source = "#set heading(numbering: \"1.\")\n= Target <target>\nSee @target \n";
    let expression = "@target";
    let structure_start = source.find(expression).expect("fixture has reference");
    let structure_end = structure_start + expression.len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            structure_end,
            Some(DocumentTargetContext {
                selected_start_offset: structure_end + 1,
                selected_end_offset: structure_end + 1,
                origin_start_offset: Some(structure_end + 1),
                origin_end_offset: Some(structure_end + 1),
                direction: DocumentTargetDirection::Left,
                intent: None,
            }),
        )
        .expect("reference target query should run")
        .expect("reference should select before crossing its terminator");

    assert_eq!(target.range.start.offset, structure_start);
    assert_eq!(target.range.end.offset, structure_end);
    assert!(target.open_ended);
}
