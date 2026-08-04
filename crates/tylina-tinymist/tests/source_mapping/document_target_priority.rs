use super::*;

#[test]
fn resolves_visible_math_after_a_non_rendered_text_boundary_candidate() {
    let source = "Before $(P + 1) - P = 1$ after.\n";
    let math_start = source.find("$(P + 1)").expect("fixture has inline math");
    let math_end = source.find(" after.").expect("fixture has trailing text");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, math_start)
        .expect("document target query should run")
        .expect("the visible structure owning the boundary should resolve");

    assert_eq!(target.kind, DocumentTargetKind::VisibleStructure);
    assert_eq!(target.range.start.offset, math_start);
    assert_eq!(target.range.end.offset, math_end);
}

#[test]
fn does_not_promote_an_inline_editable_call_at_its_source_boundary() {
    let source = "Before #rect(width: 20pt, height: 10pt) after.\n";
    let rect_start = source.find("#rect").expect("fixture has inline rect");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset(MAIN_FILE, rect_start)
        .expect("document target query should run");

    assert!(target.is_none());
}
