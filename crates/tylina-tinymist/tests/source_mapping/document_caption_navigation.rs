use super::*;

#[test]
fn advances_character_caret_inside_figure_caption() {
    let source = r##"#set page(width: 300pt, height: 220pt, margin: 18pt)
#figure(
  table(columns: 2, [A], [B]),
  caption: [Figure caption alpha remains editable.],
) <matrix-figure>
"##;
    let caption_start = source
        .find("Figure caption alpha")
        .expect("fixture has caption text");
    let current_offset = caption_start + 1;
    let next_offset = caption_start + 2;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            next_offset,
            Some(DocumentTargetContext {
                selected_start_offset: current_offset,
                selected_end_offset: current_offset,
                origin_start_offset: Some(current_offset),
                origin_end_offset: Some(current_offset),
                direction: DocumentTargetDirection::Right,
                intent: None,
            }),
        )
        .expect("caption target query should run")
        .expect("caption character should remain an editable text target");

    assert_eq!(target.kind, DocumentTargetKind::Text);
    assert_eq!(target.range.start.offset, next_offset);
    assert_eq!(target.range.end.offset, next_offset);
}
