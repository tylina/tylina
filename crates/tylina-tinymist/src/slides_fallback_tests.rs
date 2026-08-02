use super::*;
use crate::{MemoryWorkspace, TinymistSourceMapper};

const MAIN_FILE: &str = "/workspace/main.typ";

#[test]
fn keeps_touying_navigation_and_animation_semantics_when_pdfpc_is_disabled() {
    let source = include_str!("../tests/fixtures/touying-skill.typ").replace(
        "config-page(width: 320pt, height: 180pt),",
        "config-page(width: 320pt, height: 180pt),\n  config-common(enable-pdfpc: false),",
    );
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &source);
    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("Touying must still compile without PDFPC metadata");
    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("Touying inspection must degrade without throwing");

    assert_eq!(inspection.kind, SlideDeckKind::Touying);
    assert_eq!(inspection.logical_slides.len(), 3, "{inspection:#?}");
    let animated = inspection
        .logical_slides
        .iter()
        .find(|slide| slide.title.as_deref() == Some("Second Slide"))
        .expect("animated slide");
    assert_eq!(animated.subslide_count, 2, "{animated:#?}");
    assert!(
        inspection.pages[animated.first_page_index..=animated.last_page_index]
            .iter()
            .map(|page| page.overlay_index)
            .eq([0, 1]),
        "{inspection:#?}"
    );
}

#[test]
fn ignores_incomplete_pdfpc_entries_instead_of_failing_inspection() {
    let source = r#"
#set page(width: 320pt, height: 180pt)
#metadata((t: "Note", v: "orphan note")) <pdfpc>
First page.
#pagebreak()
#metadata((t: "NewSlide")) <pdfpc>
#metadata((t: "Overlay", v: "invalid")) <pdfpc>
Second page.
"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("partial PDFPC metadata must not make inspection fail");

    assert_eq!(inspection.pages.len(), 2);
    assert!(inspection.pages.iter().all(|page| page.overlay_index == 0));
}
