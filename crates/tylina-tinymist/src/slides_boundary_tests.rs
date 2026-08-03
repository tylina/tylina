use super::*;
use crate::{MemoryWorkspace, TinymistSourceMapper};

const MAIN_FILE: &str = "/workspace/main.typ";

#[test]
fn touying_divided_slides_keep_separate_owners_under_one_subsection() {
    let source =
        include_str!("../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    let snapshot = compile(source);
    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("complex Touying inspection");
    let prime_index = inspection
        .logical_slides
        .iter()
        .position(|slide| slide.title.as_deref() == Some("Prime numbers"))
        .expect("Prime numbers subsection slide");
    let others_index = inspection
        .logical_slides
        .iter()
        .skip(prime_index + 1)
        .position(|slide| slide.title.as_deref() == Some("Others"))
        .map(|offset| prime_index + 1 + offset)
        .expect("following Others section");
    let divided = &inspection.logical_slides[prime_index..others_index];
    assert_eq!(
        divided.len(),
        2,
        "fixture should contain one explicit division"
    );

    let first = divided[0]
        .range
        .as_ref()
        .expect("subsection's first slide should own source");
    let continuation = divided[1]
        .range
        .as_ref()
        .expect("pagebreak continuation should own source");
    assert_eq!(
        first.start.offset,
        source.find("== Prime numbers").expect("subsection heading")
    );
    assert_eq!(first.end.offset, continuation.start.offset);
    let first_entry = divided[0]
        .entry_caret
        .as_ref()
        .expect("subsection slide should expose a natural entry caret");
    assert_eq!(first_entry.start.offset, first_entry.end.offset);
    assert!(first.start.offset < first_entry.start.offset);
    assert!(first_entry.end.offset < first.end.offset);
    let expected_first_entry = source
        .find("There are infinitely many primes.")
        .expect("last visible content on the first divided page")
        + "There are infinitely many primes.".len();
    assert_eq!(first_entry.start.offset, expected_first_entry);
    assert!(
        !source[first_entry.start.offset..]
            .trim_start()
            .starts_with("#pagebreak"),
        "first page entry caret must stay in its body"
    );
    let continuation_entry = divided[1]
        .entry_caret
        .as_ref()
        .expect("divided slide should expose a natural entry caret");
    assert_eq!(
        continuation_entry.start.offset,
        continuation_entry.end.offset
    );
    assert!(continuation.start.offset < continuation_entry.start.offset);
    assert!(continuation_entry.end.offset <= continuation.end.offset);
    assert!(
        source[continuation.start.offset..continuation.end.offset]
            .trim_start()
            .starts_with("#pagebreak(weak: true)"),
        "continuation owner was {:?}",
        &source[continuation.start.offset..continuation.end.offset]
    );

    for logical_slide_index in prime_index..others_index {
        for action in [
            SlideEditAction::Duplicate {
                logical_slide_index,
            },
            SlideEditAction::InsertSubslide {
                logical_slide_index,
            },
        ] {
            let plan = snapshot
                .prepare_slide_edit(MAIN_FILE, &action)
                .expect("divided slide action planning")
                .unwrap_or_else(|| {
                    panic!("divided slide {logical_slide_index} should support {action:?}")
                });
            compile(&apply_plan(source, &plan));
        }
        assert!(
            snapshot
                .prepare_slide_edit(
                    MAIN_FILE,
                    &SlideEditAction::Delete {
                        logical_slide_index,
                    },
                )
                .expect("divided slide deletion planning")
                .is_some(),
            "divided slide {logical_slide_index} should be deletable"
        );
    }

    let move_plan = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::Move {
                logical_slide_index: prime_index + 1,
                target_logical_slide_index: prime_index,
                position: SlideMovePosition::Before,
            },
        )
        .expect("divided slide move planning")
        .expect("divided slide move plan");
    let moved = apply_plan(source, &move_plan);
    let heading = moved.find("== Prime numbers").expect("retained heading");
    let moved_body = moved.find("Suppose to the contrary").expect("moved body");
    let divider = moved.find("#pagebreak(weak: true)").expect("divider");
    let original_body = moved
        .find("A natural number is called")
        .expect("original body");
    assert!(heading < moved_body && moved_body < divider && divider < original_body);
    compile(&moved);
}

#[test]
fn touying_horizontal_rule_division_uses_the_same_source_slot_model() {
    let fixture =
        include_str!("../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    let source = fixture.replacen("#pagebreak(weak: true)", "---", 1);
    let snapshot = compile(&source);
    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("horizontal-rule Touying inspection");
    let prime_index = inspection
        .logical_slides
        .iter()
        .position(|slide| slide.title.as_deref() == Some("Prime numbers"))
        .expect("Prime numbers subsection slide");
    let continuation = inspection.logical_slides[prime_index + 1]
        .range
        .as_ref()
        .expect("horizontal-rule continuation owner");
    assert!(
        source[continuation.start.offset..continuation.end.offset]
            .trim_start()
            .starts_with("---")
    );
    let plan = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::Move {
                logical_slide_index: prime_index + 1,
                target_logical_slide_index: prime_index,
                position: SlideMovePosition::Before,
            },
        )
        .expect("horizontal-rule move planning")
        .expect("horizontal-rule move plan");
    compile(&apply_plan(&source, &plan));
}

#[test]
fn trailing_touying_divisions_keep_structure_actions() {
    let fixture =
        include_str!("../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");

    for boundary in ["---", "#pagebreak()", "#pagebreak(weak: true)"] {
        let source = format!("{fixture}\n\n{boundary}\n\nSlide content\n");
        let snapshot = compile(&source);
        let inspection = snapshot
            .inspect_slide_deck(MAIN_FILE)
            .unwrap_or_else(|error| panic!("trailing {boundary} inspection failed: {error}"));
        let logical_slide_index = inspection.logical_slides.len() - 1;
        let slide = &inspection.logical_slides[logical_slide_index];
        let range = slide
            .range
            .as_ref()
            .unwrap_or_else(|| panic!("trailing {boundary} should own source"));
        assert!(
            source[range.start.offset..range.end.offset]
                .trim_start()
                .starts_with(boundary),
            "trailing {boundary} owner was {:?}",
            &source[range.start.offset..range.end.offset]
        );
        assert_eq!(slide.title.as_deref(), Some("Appendix"));
        assert!(
            slide.can_add_subslide,
            "trailing {boundary} should add subslides"
        );
        assert!(slide.can_duplicate, "trailing {boundary} should duplicate");
        assert!(slide.can_delete, "trailing {boundary} should delete");
        assert!(
            slide.can_move_earlier,
            "trailing {boundary} should move earlier"
        );
        let logical_slide_count = inspection.logical_slides.len();
        let subslide_count = slide.subslide_count;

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
            SlideEditAction::Move {
                logical_slide_index,
                target_logical_slide_index: logical_slide_index - 1,
                position: SlideMovePosition::Before,
            },
        ] {
            let plan = snapshot
                .prepare_slide_edit(MAIN_FILE, &action)
                .unwrap_or_else(|error| {
                    panic!("trailing {boundary} failed to plan {action:?}: {error}")
                })
                .unwrap_or_else(|| panic!("trailing {boundary} should support {action:?}"));
            let edited_source = apply_plan(&source, &plan);
            let edited = compile(&edited_source)
                .inspect_slide_deck(MAIN_FILE)
                .unwrap_or_else(|error| {
                    panic!("trailing {boundary} {action:?} did not recompile: {error}")
                });
            match action {
                SlideEditAction::Duplicate { .. } => {
                    assert_eq!(edited.logical_slides.len(), logical_slide_count + 1);
                    assert_eq!(edited_source.matches("Slide content").count(), 2);
                }
                SlideEditAction::Delete { .. } => {
                    assert_eq!(edited.logical_slides.len(), logical_slide_count - 1);
                    assert!(!edited_source.contains("Slide content"));
                }
                SlideEditAction::InsertSubslide { .. } => {
                    assert_eq!(edited.logical_slides.len(), logical_slide_count);
                    assert_eq!(
                        edited.logical_slides[logical_slide_index].subslide_count,
                        subslide_count + 1
                    );
                }
                SlideEditAction::Move { .. } => {
                    assert_eq!(edited.logical_slides.len(), logical_slide_count);
                    let heading = edited_source.rfind("== Appendix").expect("heading");
                    let moved = edited_source.rfind("Slide content").expect("moved payload");
                    let divider = edited_source.rfind(boundary).expect("divider");
                    let original = edited_source
                        .rfind("Please pay attention")
                        .expect("original payload");
                    assert!(heading < moved && moved < divider && divider < original);
                }
                SlideEditAction::Insert { .. }
                | SlideEditAction::InsertConstructor { .. }
                | SlideEditAction::SetSpeakerNote { .. } => unreachable!(),
            }
        }
    }
}

#[test]
fn appended_touying_empty_slide_keeps_all_structure_actions() {
    let fixture =
        include_str!("../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    let source = format!("{fixture}\n\n#empty-slide[Slide content]\n");
    let snapshot = compile(&source);
    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("appended empty-slide inspection");
    let logical_slide_index = inspection.logical_slides.len() - 1;
    let slide = &inspection.logical_slides[logical_slide_index];
    let range = slide
        .range
        .as_ref()
        .expect("appended empty-slide should retain its source owner");
    assert_eq!(
        source[range.start.offset..range.end.offset].trim(),
        "#empty-slide[Slide content]"
    );
    let entry = slide
        .entry_caret
        .as_ref()
        .expect("appended empty-slide should expose an entry caret");
    let expected_entry =
        source.rfind("Slide content").expect("appended slide body") + "Slide content".len();
    assert_eq!(entry.start.offset, expected_entry);
    assert_eq!(entry.end.offset, expected_entry);
    assert!(slide.can_add_subslide);
    assert!(slide.can_duplicate);
    assert!(slide.can_delete);
    assert!(slide.can_move_earlier);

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
        SlideEditAction::Move {
            logical_slide_index,
            target_logical_slide_index: logical_slide_index - 1,
            position: SlideMovePosition::Before,
        },
    ] {
        let plan = snapshot
            .prepare_slide_edit(MAIN_FILE, &action)
            .expect("empty-slide action planning")
            .unwrap_or_else(|| panic!("appended empty-slide should support {action:?}"));
        compile(&apply_plan(&source, &plan));
    }
}

#[test]
fn empty_touying_content_block_entry_caret_stays_between_the_brackets() {
    let fixture =
        include_str!("../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    let source = format!("{fixture}\n\n#empty-slide[]\n");
    let snapshot = compile(&source);
    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("empty content slide inspection");
    let slide = inspection.logical_slides.last().expect("appended slide");
    let range = slide
        .range
        .as_ref()
        .unwrap_or_else(|| panic!("empty content slide source owner: {inspection:#?}"));
    assert_eq!(
        source[range.start.offset..range.end.offset].trim(),
        "#empty-slide[]"
    );
    let entry = slide
        .entry_caret
        .as_ref()
        .expect("empty content slide entry caret");
    let expected_entry = source.rfind(']').expect("empty content closing bracket");
    assert_eq!(entry.start.offset, expected_entry);
    assert_eq!(entry.end.offset, expected_entry);
}

#[test]
fn simple_touying_heading_slide_duplicate_keeps_its_slide_identity() {
    let source = r#"#import "@preview/touying:0.7.3": *
#import themes.simple: *
#show: simple-theme.with(
  aspect-ratio: "16-9",
  config-page(width: 320pt, height: 180pt),
)
#set text(size: 12pt)
= 中文 Touying English Deck
== 中文 First English Slide
中文 Touying English first slide body.
== Second Slide
Second Touying English slide body.
"#;
    let snapshot = compile(source);
    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("simple Touying inspection");
    let logical_slide_index = inspection
        .logical_slides
        .iter()
        .position(|slide| slide.title.as_deref() == Some("中文 First English Slide"))
        .expect("first content slide");
    let owner = inspection.logical_slides[logical_slide_index]
        .range
        .as_ref()
        .expect("first content slide owner");
    assert!(
        source[owner.start.offset..owner.end.offset]
            .trim_start()
            .starts_with("== 中文 First English Slide"),
        "heading owner was {:?}",
        &source[owner.start.offset..owner.end.offset]
    );
    let plan = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::Duplicate {
                logical_slide_index,
            },
        )
        .expect("duplicate planning")
        .expect("duplicate plan");
    let duplicated = apply_plan(source, &plan);
    assert_eq!(
        duplicated
            .matches("中文 Touying English first slide body.")
            .count(),
        2
    );
    assert_eq!(
        compile(&duplicated)
            .inspect_slide_deck(MAIN_FILE)
            .expect("duplicated inspection")
            .logical_slides
            .iter()
            .filter(|slide| slide.title.as_deref() == Some("中文 First English Slide"))
            .count(),
        2
    );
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
