use super::*;

fn text_box(snapshot: &CompiledMappingSnapshot, source: &str, text: &str) -> RenderedSelectionBox {
    let start = source.find(text).expect("fixture should contain text");
    snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, start, start + text.len())
        .expect("text range mapping should run")
        .into_iter()
        .next()
        .expect("text should have a rendered box")
}

#[test]
fn nearest_hit_places_the_caret_at_the_end_of_a_line_from_its_right_margin() {
    let source = "#set page(width: 240pt, height: 180pt, margin: 20pt)\nAlpha\n\nOmega\n";
    let alpha_end = source.find("Alpha").expect("fixture has Alpha") + "Alpha".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let alpha = text_box(&snapshot, source, "Alpha");
    let hit = PageHit {
        page_index: alpha.page_index,
        x: alpha.x + alpha.width + 36.0,
        y: alpha.y - alpha.height / 2.0,
    };

    assert_eq!(
        snapshot
            .resolve_source_range_at_point(hit)
            .expect("exact mapping should run"),
        None,
        "the right page margin must remain an exact-hit miss",
    );

    let resolved = snapshot
        .resolve_nearest_source_range_at_point(hit)
        .expect("nearest mapping should run")
        .expect("same-page text should provide a nearest caret");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert_eq!(resolved.start.offset, alpha_end);
    assert_eq!(resolved.end.offset, alpha_end);

    let resolved_target = snapshot
        .document_target_for_hit(hit, RenderedHitResolutionMode::Nearest, None)
        .expect("nearest target mapping should run")
        .expect("same-page text should provide a nearest target");
    assert_eq!(resolved_target.hit_range.start.offset, alpha_end);
    assert_eq!(resolved_target.hit_range.end.offset, alpha_end);
    assert_eq!(resolved_target.target.kind, DocumentTargetKind::Text);
    assert_eq!(resolved_target.target.range.start.offset, alpha_end);
    assert_eq!(resolved_target.target.range.end.offset, alpha_end);
}

#[test]
fn nearest_hit_places_the_caret_at_the_start_of_a_line_from_its_left_margin() {
    let source = "#set page(width: 240pt, height: 180pt, margin: 20pt)\nAlpha\n\nOmega\n";
    let omega_start = source.find("Omega").expect("fixture has Omega");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let omega = text_box(&snapshot, source, "Omega");
    let hit = PageHit {
        page_index: omega.page_index,
        x: omega.x - 12.0,
        y: omega.y - omega.height / 2.0,
    };

    let resolved = snapshot
        .resolve_nearest_source_range_at_point(hit)
        .expect("nearest mapping should run")
        .expect("same-page text should provide a nearest caret");

    assert_eq!(resolved.start.offset, omega_start);
    assert_eq!(resolved.end.offset, omega_start);
}

#[test]
fn nearest_hit_uses_physical_distance_between_rendered_paragraphs() {
    let source = "#set page(width: 240pt, height: 180pt, margin: 20pt)\nAlpha\n\nOmega\n";
    let omega_start = source.find("Omega").expect("fixture has Omega");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let alpha = text_box(&snapshot, source, "Alpha");
    let omega = text_box(&snapshot, source, "Omega");
    let alpha_center_y = alpha.y - alpha.height / 2.0;
    let omega_center_y = omega.y - omega.height / 2.0;
    let hit = PageHit {
        page_index: omega.page_index,
        x: omega.x,
        y: alpha_center_y * 0.25 + omega_center_y * 0.75,
    };

    let resolved = snapshot
        .resolve_nearest_source_range_at_point(hit)
        .expect("nearest mapping should run")
        .expect("one paragraph should be physically nearest");

    assert_eq!(resolved.start.offset, omega_start);
    assert_eq!(resolved.end.offset, omega_start);
}

#[test]
fn nearest_hit_uses_horizontal_distance_for_targets_on_the_same_visual_row() {
    let source = "#set page(width: 260pt, height: 140pt, margin: 20pt)\n#grid(columns: (1fr, 1fr), gutter: 24pt, [Left], [Right])\n";
    let right_start = source.find("Right").expect("fixture has right column text");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let left = text_box(&snapshot, source, "Left");
    let right = text_box(&snapshot, source, "Right");
    assert!(
        right.x > left.x + left.width,
        "fixture should render two columns"
    );
    let hit = PageHit {
        page_index: right.page_index,
        x: right.x - 8.0,
        y: right.y - right.height / 2.0,
    };

    let resolved = snapshot
        .resolve_nearest_source_range_at_point(hit)
        .expect("nearest mapping should run")
        .expect("right-column text should be nearest");

    assert_eq!(resolved.start.offset, right_start);
    assert_eq!(resolved.end.offset, right_start);
}

#[test]
fn nearest_hit_never_crosses_a_physical_page_boundary() {
    let source =
        "#set page(width: 180pt, height: 100pt, margin: 20pt)\nFirst\n#pagebreak()\nSecond\n";
    let second_end = source.find("Second").expect("fixture has second-page text") + "Second".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let first = text_box(&snapshot, source, "First");
    let second = text_box(&snapshot, source, "Second");
    assert_ne!(
        first.page_index, second.page_index,
        "fixture should span pages"
    );
    let hit = PageHit {
        page_index: second.page_index,
        x: second.x + second.width + 30.0,
        y: second.y - second.height / 2.0,
    };

    let resolved = snapshot
        .resolve_nearest_source_range_at_point(hit)
        .expect("nearest mapping should run")
        .expect("second page should have a nearest target");

    assert_eq!(resolved.start.offset, second_end);
    assert_eq!(resolved.end.offset, second_end);
}

#[test]
fn nearest_hit_returns_a_generic_source_backed_non_text_structure() {
    let source =
        "#set page(width: 160pt, height: 120pt, margin: 20pt)\n#rect(width: 24pt, height: 18pt)\n";
    let structure_start = source.find("#rect").expect("fixture has rect");
    let structure_end = source.trim_end().len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let structure = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, structure_start, structure_end)
        .expect("structure mapping should run")
        .into_iter()
        .next()
        .expect("rect should have a rendered box");
    let hit = PageHit {
        page_index: structure.page_index,
        x: structure.x + structure.width + 8.0,
        y: structure.y - structure.height / 2.0,
    };

    assert_eq!(
        snapshot
            .resolve_source_range_at_point(hit)
            .expect("exact mapping should run"),
        None,
        "the point outside the rect should remain an exact-hit miss",
    );

    let resolved = snapshot
        .resolve_nearest_source_range_at_point(hit)
        .expect("nearest mapping should run")
        .expect("source-backed rect should be a nearest target");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(resolved.start.offset <= structure_start);
    assert!(structure_end <= resolved.end.offset);

    let target = snapshot
        .document_target_for_hit(hit, RenderedHitResolutionMode::Nearest, None)
        .expect("nearest target query should run")
        .expect("non-text hit should resolve to a semantic point target");
    assert_eq!(target.hit_range, resolved);
    assert_eq!(target.target.kind, DocumentTargetKind::VisibleStructure);
    assert!(target.target.range.start.offset <= structure_start);
    assert!(structure_end <= target.target.range.end.offset);
}

#[test]
fn rendered_hit_prefers_text_over_its_enclosing_shape() {
    let source = "#set page(width: 180pt, height: 120pt, margin: 20pt)\n#rect(fill: luma(230), inset: 8pt)[Editable]\n";
    let editable_start = source.find("Editable").expect("fixture has text");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let editable = text_box(&snapshot, source, "Editable");
    let hit = PageHit {
        page_index: editable.page_index,
        x: editable.x + editable.width / 2.0,
        y: editable.y - editable.height / 2.0,
    };

    for mode in [
        RenderedHitResolutionMode::Exact,
        RenderedHitResolutionMode::Nearest,
    ] {
        let resolved = snapshot
            .document_target_for_hit(hit, mode, None)
            .expect("target query should run")
            .expect("rendered text should resolve to a point target");

        assert_eq!(resolved.target.kind, DocumentTargetKind::Text, "{mode:?}");
        assert_eq!(
            resolved.hit_range.start.offset, resolved.hit_range.end.offset,
            "{mode:?}"
        );
        assert!(
            (editable_start..=editable_start + "Editable".len())
                .contains(&resolved.target.range.start.offset),
            "{mode:?}"
        );
        assert_eq!(
            resolved.target.range.start, resolved.target.range.end,
            "{mode:?}"
        );
    }
}

#[test]
fn exact_hit_maps_source_backed_line_geometry_instead_of_ignoring_non_rect_shapes() {
    let source =
        "#set page(width: 160pt, height: 120pt, margin: 20pt)\n#line(length: 48pt, stroke: 4pt)\n";
    let structure_start = source.find("#line").expect("fixture has line");
    let structure_end = source.trim_end().len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let line = snapshot
        .rendered_selection_boxes_for_source_range(MAIN_FILE, structure_start, structure_end)
        .expect("line mapping should run")
        .into_iter()
        .max_by(|left, right| left.width.total_cmp(&right.width))
        .expect("line should have rendered geometry");

    let resolved = snapshot
        .resolve_source_range_at_point(PageHit {
            page_index: line.page_index,
            x: line.x + line.width / 2.0,
            y: line.y - line.height / 2.0,
        })
        .expect("exact line mapping should run")
        .expect("source-backed line should be exactly clickable");

    assert_eq!(resolved.file_path, MAIN_FILE);
    assert!(resolved.start.offset <= structure_start);
    assert!(structure_end <= resolved.end.offset);
}
