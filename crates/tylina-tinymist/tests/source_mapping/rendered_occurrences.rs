use std::collections::BTreeSet;

use super::*;

#[test]
fn keeps_every_touying_pause_occurrence_on_its_physical_page() {
    let source = include_str!("../fixtures/touying-skill.typ");
    let heading_offset = source
        .find("Second Slide")
        .expect("fixture has a heading before pause")
        + "Second ".len();
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot =
        TinymistSourceMapper::compile(workspace).expect("cached Touying fixture should compile");

    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, heading_offset)
        .expect("Touying heading caret mapping should run");
    let pages = positions
        .iter()
        .map(|position| position.page_index)
        .collect::<BTreeSet<_>>();

    assert!(
        pages.len() >= 2,
        "a heading shared by pause subslides must retain every physical occurrence: {positions:?}",
    );
    assert!(
        positions
            .iter()
            .all(|position| position.kind == RenderedPositionKind::Text),
        "Touying subslide occurrences should remain editable text carets: {positions:?}",
    );
}
