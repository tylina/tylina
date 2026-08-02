use super::*;
use crate::{
    MemoryWorkspace, TinymistSourceMapper, document::source_without_attached_label_definitions,
};

const MAIN_FILE: &str = "/workspace/main.typ";

#[test]
fn duplicates_every_source_owned_slide_in_the_touying_skill_fixture() {
    assert_every_owned_slide_duplicates(
        include_str!("../tests/fixtures/touying-skill.typ"),
        "Touying skill fixture",
    );
}

#[test]
fn duplicates_every_source_owned_slide_in_the_real_touying_performance_deck() {
    assert_every_owned_slide_duplicates(
        include_str!("../../../apps/desktop/tests/fixtures/performance/touying.typ"),
        "Touying performance fixture",
    );
}

#[test]
fn duplicates_every_source_owned_slide_in_the_complex_touying_example() {
    let source =
        include_str!("../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    assert_every_owned_slide_duplicates(source, "Touying complex official example fixture");
}

#[test]
fn safely_deletes_and_reorders_every_owned_slide_in_the_complex_touying_example() {
    let source =
        include_str!("../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    assert_every_owned_slide_deletes(source, "Touying complex official example fixture");
    assert_every_adjacent_owned_slide_moves(source, "Touying complex official example fixture");
    assert_unowned_slide_actions_are_unavailable(
        source,
        "Touying complex official example fixture",
    );
}

#[test]
fn duplicates_every_touying_title_implicit_explicit_focus_and_callback_slide() {
    let source = include_str!("../tests/fixtures/touying-duplicate-variants.typ");
    let inspection = compile(source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("Touying constructor variants inspection");
    assert!(
        inspection
            .logical_slides
            .iter()
            .filter(|slide| slide.range.is_some())
            .count()
            >= 5,
        "constructor variants fixture should expose all major source-owned slide forms",
    );
    assert!(
        inspection
            .logical_slides
            .iter()
            .any(|slide| slide.subslide_count >= 3),
        "callback slide should preserve its three compiled subslides",
    );
    assert_every_owned_slide_duplicates(source, "Touying constructor variants fixture");
}

#[test]
fn duplicates_every_source_owned_polylux_slide_with_its_overlays() {
    let source = include_str!("../tests/fixtures/polylux-duplicate.typ");
    let inspection = compile(source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("Polylux duplicate fixture inspection");
    assert_eq!(inspection.logical_slides.len(), 4);
    assert!(
        inspection
            .logical_slides
            .iter()
            .all(|slide| slide.range.is_some())
    );
    let custom_range = inspection.logical_slides[3]
        .range
        .as_ref()
        .expect("custom Polylux wrapper range");
    assert!(
        source[custom_range.start.offset..custom_range.end.offset].starts_with("#deck-card"),
        "custom Polylux wrapper should own the outer source call",
    );
    assert_every_owned_slide_duplicates(source, "Polylux fixture");
    assert_every_owned_slide_deletes(source, "Polylux fixture");
    assert_every_adjacent_owned_slide_moves(source, "Polylux fixture");
}

fn assert_every_owned_slide_duplicates(source: &str, fixture: &str) {
    let snapshot = compile(source);
    let before = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .unwrap_or_else(|error| panic!("{fixture} inspection failed: {error}"));
    let owned_indices = before
        .logical_slides
        .iter()
        .enumerate()
        .filter_map(|(index, slide)| slide.range.as_ref().map(|_| index))
        .collect::<Vec<_>>();
    assert!(
        !owned_indices.is_empty(),
        "{fixture} has no source-owned slides"
    );

    for logical_slide_index in owned_indices {
        let original_slide = &before.logical_slides[logical_slide_index];
        let original_range = original_slide.range.as_ref().expect("owned slide range");
        let owner_range = original_range.start.offset..original_range.end.offset;
        let original_source = &source[owner_range.clone()];
        let expected_duplicate = source_without_attached_label_definitions(
            &typst::syntax::Source::detached(source),
            &owner_range,
        )
        .expect("safe duplicate source");
        let original_page_count =
            original_slide.last_page_index - original_slide.first_page_index + 1;
        let original_overlay_indices = before.pages
            [original_slide.first_page_index..=original_slide.last_page_index]
            .iter()
            .map(|page| page.overlay_index)
            .collect::<Vec<_>>();
        let original_notes = before
            .pages
            .iter()
            .filter(|page| page.logical_slide_index == logical_slide_index)
            .filter_map(|page| page.speaker_note_source.as_deref())
            .collect::<Vec<_>>();
        let plan = snapshot
            .prepare_slide_edit(
                MAIN_FILE,
                &SlideEditAction::Duplicate {
                    logical_slide_index,
                },
            )
            .unwrap_or_else(|error| {
                panic!("{fixture} slide {logical_slide_index} duplicate planning failed: {error}")
            })
            .unwrap_or_else(|| {
                panic!("{fixture} slide {logical_slide_index} has no duplicate plan")
            });
        let duplicated_source = apply_plan(source, &plan);

        assert_eq!(
            &duplicated_source[plan.selection_start_offset..plan.selection_end_offset],
            expected_duplicate,
            "{fixture} slide {logical_slide_index} did not preserve its safe source owner",
        );
        let duplicated = compile(&duplicated_source)
            .inspect_slide_deck(MAIN_FILE)
            .unwrap_or_else(|error| {
                panic!("{fixture} slide {logical_slide_index} duplicate failed: {error}")
            });
        assert_eq!(
            duplicated.logical_slides.len(),
            before.logical_slides.len() + 1,
            "{fixture} slide {logical_slide_index} changed the logical slide count incorrectly; source owner: {original_source:?}",
        );
        let duplicated_logical_index = logical_slide_index + 1;
        let duplicate = &duplicated.logical_slides[duplicated_logical_index];
        assert_eq!(
            duplicate.last_page_index - duplicate.first_page_index + 1,
            original_page_count,
            "{fixture} slide {logical_slide_index} did not preserve physical pages",
        );
        assert_eq!(
            duplicate.subslide_count, original_slide.subslide_count,
            "{fixture} slide {logical_slide_index} did not preserve subslides",
        );
        assert_eq!(
            duplicated.pages[duplicate.first_page_index..=duplicate.last_page_index]
                .iter()
                .map(|page| page.overlay_index)
                .collect::<Vec<_>>(),
            original_overlay_indices,
            "{fixture} slide {logical_slide_index} changed overlay semantics",
        );
        assert_eq!(
            duplicate.title, original_slide.title,
            "{fixture} slide {logical_slide_index} did not preserve its title",
        );
        let duplicated_notes = duplicated
            .pages
            .iter()
            .filter(|page| page.logical_slide_index == duplicated_logical_index)
            .filter_map(|page| page.speaker_note_source.as_deref())
            .collect::<Vec<_>>();
        assert_eq!(
            duplicated_notes, original_notes,
            "{fixture} slide {logical_slide_index} did not preserve its speaker notes",
        );
    }
}

fn assert_every_owned_slide_deletes(source: &str, fixture: &str) {
    let snapshot = compile(source);
    let before = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .unwrap_or_else(|error| panic!("{fixture} inspection failed: {error}"));
    let owned_indices = before
        .logical_slides
        .iter()
        .enumerate()
        .filter_map(|(index, slide)| slide.range.as_ref().map(|_| index))
        .collect::<Vec<_>>();
    assert!(
        !owned_indices.is_empty(),
        "{fixture} has no source-owned slides"
    );

    for logical_slide_index in owned_indices {
        let plan = snapshot
            .prepare_slide_edit(
                MAIN_FILE,
                &SlideEditAction::Delete {
                    logical_slide_index,
                },
            )
            .unwrap_or_else(|error| {
                panic!("{fixture} slide {logical_slide_index} delete planning failed: {error}")
            })
            .unwrap_or_else(|| panic!("{fixture} slide {logical_slide_index} has no delete plan"));
        let deleted_source = apply_plan(source, &plan);
        let deleted = compile(&deleted_source)
            .inspect_slide_deck(MAIN_FILE)
            .unwrap_or_else(|error| {
                panic!("{fixture} slide {logical_slide_index} delete failed: {error}")
            });
        assert_eq!(
            deleted.logical_slides.len() + 1,
            before.logical_slides.len(),
            "{fixture} slide {logical_slide_index} changed the logical slide count incorrectly",
        );
    }
}

fn assert_every_adjacent_owned_slide_moves(source: &str, fixture: &str) {
    let snapshot = compile(source);
    let before = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .unwrap_or_else(|error| panic!("{fixture} inspection failed: {error}"));
    let signatures = slide_signatures(&before);
    let adjacent_owned = before
        .logical_slides
        .windows(2)
        .enumerate()
        .filter_map(|(index, pair)| {
            (pair[0].range.is_some() && pair[1].range.is_some()).then_some(index)
        })
        .collect::<Vec<_>>();
    assert!(
        !adjacent_owned.is_empty(),
        "{fixture} has no adjacent source-owned slides"
    );

    for earlier in adjacent_owned {
        assert_slide_move(
            source,
            fixture,
            &snapshot,
            &before,
            &signatures,
            earlier,
            earlier + 1,
            SlideMovePosition::After,
        );
        assert_slide_move(
            source,
            fixture,
            &snapshot,
            &before,
            &signatures,
            earlier + 1,
            earlier,
            SlideMovePosition::Before,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn assert_slide_move(
    source: &str,
    fixture: &str,
    snapshot: &CompiledMappingSnapshot,
    before: &SlideDeckInspection,
    signatures: &[SlideSignature],
    logical_slide_index: usize,
    target_logical_slide_index: usize,
    position: SlideMovePosition,
) {
    let plan = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::Move {
                logical_slide_index,
                target_logical_slide_index,
                position,
            },
        )
        .unwrap_or_else(|error| {
            panic!(
                "{fixture} slide {logical_slide_index} move {position:?} planning failed: {error}"
            )
        })
        .unwrap_or_else(|| {
            panic!("{fixture} slide {logical_slide_index} has no move {position:?} plan")
        });
    let moved_source = apply_plan(source, &plan);
    let moved = compile(&moved_source)
        .inspect_slide_deck(MAIN_FILE)
        .unwrap_or_else(|error| {
            panic!("{fixture} slide {logical_slide_index} move {position:?} failed: {error}")
        });
    assert_eq!(
        moved.logical_slides.len(),
        before.logical_slides.len(),
        "{fixture} slide {logical_slide_index} move {position:?} changed the slide count",
    );

    let mut expected = signatures.to_vec();
    let moved_signature = expected.remove(logical_slide_index);
    let target_in_remainder = if logical_slide_index < target_logical_slide_index {
        target_logical_slide_index - 1
    } else {
        target_logical_slide_index
    };
    let insertion_index = match position {
        SlideMovePosition::Before => target_in_remainder,
        SlideMovePosition::After => target_in_remainder + 1,
    };
    expected.insert(insertion_index, moved_signature);
    assert_eq!(
        slide_signatures(&moved),
        expected,
        "{fixture} slide {logical_slide_index} move {position:?} changed slide semantics",
    );
}

fn assert_unowned_slide_actions_are_unavailable(source: &str, fixture: &str) {
    let snapshot = compile(source);
    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .unwrap_or_else(|error| panic!("{fixture} inspection failed: {error}"));
    let unowned_indices = inspection
        .logical_slides
        .iter()
        .enumerate()
        .filter_map(|(index, slide)| slide.range.is_none().then_some(index))
        .collect::<Vec<_>>();
    assert!(
        !unowned_indices.is_empty(),
        "{fixture} should exercise ambiguous logical pages"
    );

    for logical_slide_index in unowned_indices {
        for action in [
            SlideEditAction::Duplicate {
                logical_slide_index,
            },
            SlideEditAction::Delete {
                logical_slide_index,
            },
            SlideEditAction::InsertSubslide {
                logical_slide_index,
            },
        ] {
            assert!(
                snapshot
                    .prepare_slide_edit(MAIN_FILE, &action)
                    .unwrap_or_else(|error| {
                        panic!(
                            "{fixture} slide {logical_slide_index} unavailable action failed: {error}"
                        )
                    })
                    .is_none(),
                "{fixture} slide {logical_slide_index} exposed an unsafe action",
            );
        }
        if logical_slide_index > 0 {
            assert!(
                snapshot
                    .prepare_slide_edit(
                        MAIN_FILE,
                        &SlideEditAction::Move {
                            logical_slide_index,
                            target_logical_slide_index: logical_slide_index - 1,
                            position: SlideMovePosition::Before,
                        },
                    )
                    .expect("unavailable move planning")
                    .is_none(),
                "{fixture} slide {logical_slide_index} exposed an unsafe move",
            );
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct SlideSignature {
    title: Option<String>,
    outline_kind: SlideOutlineKind,
    subslide_count: usize,
    physical_page_count: usize,
    overlay_indices: Vec<usize>,
    speaker_notes: Vec<Option<String>>,
}

fn slide_signatures(inspection: &SlideDeckInspection) -> Vec<SlideSignature> {
    inspection
        .logical_slides
        .iter()
        .map(|slide| SlideSignature {
            title: slide.title.clone(),
            outline_kind: slide.outline_kind,
            subslide_count: slide.subslide_count,
            physical_page_count: slide.last_page_index - slide.first_page_index + 1,
            overlay_indices: inspection.pages[slide.first_page_index..=slide.last_page_index]
                .iter()
                .map(|page| page.overlay_index)
                .collect(),
            speaker_notes: inspection.pages[slide.first_page_index..=slide.last_page_index]
                .iter()
                .map(|page| page.speaker_note.clone())
                .collect(),
        })
        .collect()
}

fn compile(source: &str) -> CompiledMappingSnapshot {
    TinymistSourceMapper::compile(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
    )
    .expect("fixture should compile")
}

fn apply_plan(source: &str, plan: &SourceCommandPlan) -> String {
    let mut edited = source.to_owned();
    let mut edits = plan.edits.iter().collect::<Vec<_>>();
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.start_offset));
    for edit in edits {
        edited.replace_range(edit.start_offset..edit.end_offset, &edit.replacement);
    }
    edited
}
