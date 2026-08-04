use super::*;

fn link_hit(snapshot: &CompiledMappingSnapshot, source: &str, label: &str) -> PageHit {
    let start = source
        .find(label)
        .expect("fixture should contain link label");
    let bounds = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, start, start + label.len())
        .expect("link label mapping should run")
        .into_iter()
        .next()
        .expect("link label should have rendered bounds");
    PageHit {
        page_index: bounds.page_index,
        x: bounds.x + bounds.width / 2.0,
        y: bounds.y - bounds.height / 2.0,
    }
}

#[test]
fn resolves_external_link_from_compiled_frame_while_nearest_hit_keeps_text_editable() {
    let source = "#set page(margin: 20pt)\n#link(\"https://example.com/docs\")[Editable label]\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let hit = link_hit(&snapshot, source, "Editable label");

    assert_eq!(
        snapshot
            .document_link_target_at_point(hit)
            .expect("link hit query should run"),
        Some(DocumentLinkTarget::Url {
            url: "https://example.com/docs".into(),
        }),
    );

    let editable = snapshot
        .resolve_nearest_source_range_at_point(hit)
        .expect("nearest source hit should run")
        .expect("ordinary link click should resolve editable text");
    let label_start = source.find("Editable label").unwrap();
    assert!(editable.start.offset >= label_start);
    assert!(editable.end.offset <= label_start + "Editable label".len());
}

#[test]
fn resolves_internal_link_to_its_compiled_page_position() {
    let source = "#set page(width: 180pt, height: 100pt, margin: 20pt)\n#link(<target>)[Jump]\n#pagebreak()\n= Target <target>\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let target = snapshot
        .document_link_target_at_point(link_hit(&snapshot, source, "Jump"))
        .expect("link hit query should run")
        .expect("internal link should resolve");

    match target {
        DocumentLinkTarget::Position { page_index, x, y } => {
            assert_eq!(page_index, 1);
            assert!(x.is_finite() && y.is_finite());
            assert!(x >= 0.0 && y >= 0.0);
        }
        other => panic!("expected an internal position target, got {other:?}"),
    }
}

#[test]
fn maps_a_reference_source_range_to_its_rendered_label() {
    let source = "#set heading(numbering: \"1.\")\n= Target <target>\nSee @target.\n";
    let start = source.find("@target").expect("fixture has reference");
    let end = start + "@target".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let boxes = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, start, end)
        .expect("reference mapping should run");

    assert!(
        boxes
            .iter()
            .any(|box_| box_.width > 0.0 && box_.height > 0.0),
        "reference source range should produce visible selection boxes: {boxes:?}",
    );
}

#[test]
fn keeps_horizontal_navigation_inside_an_automatic_url_editable() {
    let source = "For details, see https://typst.app/universe/package/glossy.\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let url_end = source.find("glossy.").expect("fixture has URL") + "glossy".len();
    let target = snapshot
        .document_target_for_source_offset_with_context(
            MAIN_FILE,
            url_end - 1,
            Some(DocumentTargetContext {
                selected_start_offset: url_end,
                selected_end_offset: url_end,
                origin_start_offset: Some(url_end),
                origin_end_offset: Some(url_end),
                direction: DocumentTargetDirection::Left,
                intent: None,
            }),
        )
        .expect("document target query should run")
        .expect("automatic URL text should remain horizontally navigable");

    assert_eq!(target.kind.as_str(), "text");
    assert_eq!(target.range.start.offset, url_end - 1);
    assert_eq!(target.range.end.offset, url_end - 1);
}
