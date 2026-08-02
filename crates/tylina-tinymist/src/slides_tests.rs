use super::*;
use crate::{MemoryWorkspace, TinymistSourceMapper};

const MAIN_FILE: &str = "/workspace/main.typ";

#[test]
fn inspects_touying_semantics_without_reading_function_names() {
    let source = r#"
#set page(width: 320pt, height: 180pt, margin: 20pt)
#let frame(body, logical) = [
  #metadata((kind: "touying-new-slide")) <touying-metadata>
  #metadata((t: "NewSlide")) <pdfpc>
  #metadata((t: "Idx", v: logical - 1)) <pdfpc>
  #metadata((t: "LogicalSlide", v: logical)) <pdfpc>
  #body
  #pagebreak()
]

#frame([= Section], 1)
#frame([== First slide

Alpha], 2)
#frame([== Second slide

Beta], 3)
"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("slide inspection should run");

    assert_eq!(inspection.kind, SlideDeckKind::Touying);
    assert_eq!(inspection.logical_slides.len(), 3, "{inspection:#?}");
    assert_eq!(inspection.pages.len(), 3);
    assert_eq!(
        inspection.logical_slides[0].outline_kind,
        SlideOutlineKind::Section
    );
    assert_eq!(
        inspection.logical_slides[1].outline_kind,
        SlideOutlineKind::Slide
    );
    assert_eq!(
        inspection.logical_slides[1].title.as_deref(),
        Some("First slide")
    );
    assert!(
        inspection.logical_slides[1].range.is_some(),
        "{inspection:#?}"
    );
    assert_eq!(
        inspection.insertions,
        vec![
            SlideInsertionKind::Section,
            SlideInsertionKind::Subsection,
            SlideInsertionKind::DividedSlide,
            SlideInsertionKind::Slide,
        ]
    );
    assert!(inspection.supports_speaker_notes);
}

#[test]
fn finds_reorderable_owners_in_the_real_touying_performance_deck() {
    let source = include_str!("../../../apps/desktop/tests/fixtures/performance/touying.typ");
    let snapshot = compile(source);
    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("real Touying deck inspection");
    let owned = inspection
        .logical_slides
        .iter()
        .filter(|slide| slide.range.is_some())
        .collect::<Vec<_>>();
    assert!(owned.len() >= 2, "{inspection:#?}");
    assert!(
        inspection.logical_slides[0].range.is_some(),
        "{inspection:#?}"
    );
    assert!(
        !inspection.logical_slides[0].can_move_later,
        "the compiled section anchor must not advertise a move that planning rejects"
    );

    let first_slide = inspection
        .logical_slides
        .iter()
        .position(|slide| slide.title.as_deref() == Some("Slide 1"))
        .expect("Slide 1 owner");
    let second_slide = inspection
        .logical_slides
        .iter()
        .position(|slide| slide.title.as_deref() == Some("Slide 2"))
        .expect("Slide 2 owner");
    assert!(inspection.logical_slides[first_slide].can_move_later);
    assert!(inspection.logical_slides[second_slide].can_move_earlier);
    let move_plan = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::Move {
                logical_slide_index: first_slide,
                target_logical_slide_index: second_slide,
                position: SlideMovePosition::After,
            },
        )
        .expect("real Touying move planning")
        .unwrap_or_else(|| panic!("real Touying move plan for {inspection:#?}"));
    let moved = compile(&apply_plan(source, &move_plan))
        .inspect_slide_deck(MAIN_FILE)
        .expect("moved real Touying inspection");
    let titles = moved
        .logical_slides
        .iter()
        .filter_map(|slide| slide.title.as_deref())
        .collect::<Vec<_>>();
    let moved_first = titles.iter().position(|title| *title == "Slide 1").unwrap();
    let moved_second = titles.iter().position(|title| *title == "Slide 2").unwrap();
    assert!(moved_second < moved_first, "{titles:#?}");
}

#[test]
fn discovers_a_custom_constructor_at_real_touying_insertion_boundaries() {
    let source = include_str!("../../../apps/desktop/tests/fixtures/performance/touying.typ");
    let snapshot = compile(source);
    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("real Touying deck inspection");
    let candidates = [
        ("alert", "alert(${1:})"),
        ("align", "align(${1:})"),
        ("block", "block(${1:})"),
        ("box", "box(${1:})"),
        ("canvas", "canvas(${1:})"),
        ("canvas-slide", "canvas-slide(${1:})"),
        ("columns", "columns(${1:})"),
    ]
    .into_iter()
    .map(|(label, insert_text)| SlideConstructorCandidate {
        label: label.to_owned(),
        insert_text: insert_text.to_owned(),
        insert_text_format: SlideConstructorTextFormat::Snippet,
    })
    .collect::<Vec<_>>();
    let indices = [
        0,
        inspection.logical_slides.len() / 2,
        inspection.logical_slides.len() - 1,
    ];

    for index in indices {
        let constructors = discover_slide_constructors(
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
            MAIN_FILE,
            &candidates,
            Some(index),
        )
        .expect("real Touying constructor discovery");
        assert_eq!(
            constructors
                .iter()
                .map(|constructor| constructor.label.as_str())
                .collect::<Vec<_>>(),
            vec!["canvas-slide"],
            "insertion boundary {index}: {constructors:#?}"
        );
    }
}

#[test]
fn discovers_real_touying_slide_completions_as_a_batch() {
    let source = include_str!("../../../apps/desktop/tests/fixtures/performance/touying.typ");
    let inspection = compile(source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("real Touying deck inspection");
    let candidates = [
        ("canvas-slide", "canvas-slide(${1:})"),
        ("centered-slide", "centered-slide(${1:})"),
        ("empty-slide", "empty-slide(${1:})"),
        ("focus-slide", "focus-slide(${1:})"),
        ("focus-slide.bracket", "focus-slide[${1:}]"),
        ("new-section-slide", "new-section-slide(${1:})"),
        ("slide", "slide(${1:})"),
        ("title-slide", "title-slide(${1:})"),
        ("touying-slide", "touying-slide(${1:})"),
    ]
    .into_iter()
    .map(|(label, insert_text)| SlideConstructorCandidate {
        label: label.to_owned(),
        insert_text: insert_text.to_owned(),
        insert_text_format: SlideConstructorTextFormat::Snippet,
    })
    .collect::<Vec<_>>();

    for after_logical_slide_index in [
        None,
        Some(0),
        Some(inspection.logical_slides.len() / 2),
        Some(inspection.logical_slides.len() - 1),
    ] {
        let constructors = discover_slide_constructors(
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
            MAIN_FILE,
            &candidates,
            after_logical_slide_index,
        )
        .expect("real Touying completion batch discovery should run");

        assert!(
            constructors.iter().any(|constructor| {
                constructor.label == "canvas-slide"
                    && constructor.source == "#canvas-slide[Slide content]"
            }),
            "insertion boundary {after_logical_slide_index:?}: {constructors:#?}"
        );
        assert!(
            constructors.iter().any(|constructor| {
                constructor.label == "empty-slide"
                    && constructor.source == "#empty-slide[Slide content]"
                    && constructor.selection_start_offset < constructor.selection_end_offset
            }),
            "insertion boundary {after_logical_slide_index:?}: {constructors:#?}"
        );
    }
}

#[test]
fn groups_polylux_overlays_by_compiled_logical_slide_metadata() {
    let source = r#"
#set page(width: 320pt, height: 180pt, margin: 20pt)
#let emit(body, page-index, logical, overlay) = [
  #metadata((t: "NewSlide")) <pdfpc>
  #metadata((t: "Idx", v: page-index)) <pdfpc>
  #metadata((t: "Overlay", v: overlay)) <pdfpc>
  #metadata((t: "LogicalSlide", v: logical)) <pdfpc>
  #body
  #pagebreak()
]

#emit([== First slide], 0, 1, 0)
#emit([== First slide], 1, 1, 1)
#emit([== Second slide], 2, 2, 0)
"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("slide inspection should run");

    assert_eq!(inspection.kind, SlideDeckKind::Polylux);
    assert_eq!(inspection.logical_slides.len(), 2);
    assert_eq!(inspection.logical_slides[0].first_page_index, 0);
    assert_eq!(inspection.logical_slides[0].last_page_index, 1);
    assert_eq!(inspection.logical_slides[0].subslide_count, 2);
    assert_eq!(inspection.pages[0].overlay_index, 0);
    assert_eq!(inspection.pages[1].overlay_index, 1);
    assert_eq!(inspection.pages[2].logical_slide_index, 1);
    assert_eq!(inspection.insertions, vec![SlideInsertionKind::Slide]);
    assert!(!inspection.supports_speaker_notes);
}

#[test]
fn keeps_physical_overflow_pages_in_the_same_compiled_subslide() {
    let source = r#"
#set page(width: 320pt, height: 180pt, margin: 20pt)
#metadata((t: "NewSlide")) <pdfpc>
#metadata((t: "Idx", v: 0)) <pdfpc>
#metadata((t: "Overlay", v: 0)) <pdfpc>
#metadata((t: "LogicalSlide", v: 1)) <pdfpc>
== Overflowing slide

First physical page.
#pagebreak()
Continuation of the same subslide.
#pagebreak()
#metadata((t: "NewSlide")) <pdfpc>
#metadata((t: "Idx", v: 2)) <pdfpc>
#metadata((t: "Overlay", v: 0)) <pdfpc>
#metadata((t: "LogicalSlide", v: 2)) <pdfpc>
== Next slide
"#;
    let inspection = compile(source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("overflow inspection should run");

    assert_eq!(inspection.logical_slides.len(), 2, "{inspection:#?}");
    assert_eq!(inspection.logical_slides[0].first_page_index, 0);
    assert_eq!(inspection.logical_slides[0].last_page_index, 1);
    assert_eq!(inspection.logical_slides[0].subslide_count, 1);
    assert_eq!(inspection.pages[0].overlay_index, 0);
    assert_eq!(inspection.pages[1].overlay_index, 0);
}

#[test]
fn falls_back_to_touying_subslide_markers_without_pdfpc_metadata() {
    let source = r#"
#set page(width: 320pt, height: 180pt, margin: 20pt)
#metadata((kind: "touying-new-slide")) <touying-metadata>
#metadata((kind: "touying-new-subslide")) <touying-metadata>
== Animated slide

First step.
#pagebreak()
#metadata((kind: "touying-new-subslide")) <touying-metadata>
Second step.
"#;
    let inspection = compile(source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("Touying fallback inspection should run");

    assert_eq!(inspection.kind, SlideDeckKind::Touying);
    assert_eq!(inspection.logical_slides.len(), 1, "{inspection:#?}");
    assert_eq!(inspection.logical_slides[0].subslide_count, 2);
    assert_eq!(inspection.pages[0].overlay_index, 0);
    assert_eq!(inspection.pages[1].overlay_index, 1);
}

#[test]
fn separates_animation_subslides_from_overflow_in_the_complex_touying_example() {
    let source =
        include_str!("../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    let inspection = compile(source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("complex Touying inspection should run");

    let simple = inspection
        .logical_slides
        .iter()
        .find(|slide| slide.title.as_deref() == Some("Simple Animation"))
        .expect("simple animation slide");
    assert_eq!(simple.subslide_count, 3, "{simple:#?}");
    assert!(simple.can_add_subslide, "{simple:#?}");

    let callback = inspection
        .logical_slides
        .iter()
        .find(|slide| slide.title.as_deref() == Some("Callback Style Animation"))
        .expect("callback animation slide");
    assert_eq!(callback.subslide_count, 3, "{callback:#?}");
    assert!(!callback.can_add_subslide, "{callback:#?}");

    let overflow = inspection
        .logical_slides
        .iter()
        .find(|slide| slide.title.as_deref() == Some("Multiple Pages"))
        .expect("multiple pages slide");
    assert!(
        overflow.last_page_index > overflow.first_page_index,
        "fixture must contain a physical overflow: {overflow:#?}"
    );
    assert_eq!(overflow.subslide_count, 1, "{overflow:#?}");
    assert!(
        inspection.pages[overflow.first_page_index..=overflow.last_page_index]
            .iter()
            .all(|page| page.overlay_index == 0),
        "overflow pages must remain in one subslide: {inspection:#?}"
    );
}

#[test]
fn treats_unmarked_paged_documents_as_generic_physical_pages() {
    let source = "#set page(width: 320pt, height: 180pt)\nOne\n#pagebreak()\nTwo";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("slide inspection should run");

    assert_eq!(inspection.kind, SlideDeckKind::Generic);
    assert_eq!(inspection.pages.len(), 2);
    assert_eq!(inspection.logical_slides.len(), 2);
    assert!(inspection.insertions.is_empty());
}

#[test]
fn excludes_nonrendering_preamble_from_a_single_slide_source_range() {
    let source = r#"
#set page(width: 320pt, height: 180pt, margin: 20pt)
#let helper = 42

#metadata((kind: "touying-new-slide")) <touying-metadata>
== Only slide

Body
"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("slide inspection should run");
    let range = inspection.logical_slides[0]
        .range
        .as_ref()
        .expect("the source-backed slide should have a range");
    let selected = &source[range.start.offset..range.end.offset];

    assert!(selected.contains("== Only slide"));
    assert!(!selected.contains("#set page"));
    assert!(!selected.contains("#let helper"));
}

#[test]
fn touying_logical_range_owns_its_nonrendering_speaker_note() {
    let source = include_str!("../tests/fixtures/touying-skill.typ");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    let inspection = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("slide inspection should run");
    let first_content_slide = inspection
        .logical_slides
        .iter()
        .filter_map(|slide| slide.range.as_ref())
        .map(|range| &source[range.start.offset..range.end.offset])
        .find(|selected| selected.contains("First English Slide"))
        .expect("the first content slide should have a source range");

    assert!(first_content_slide.contains("#speaker-note[Explain the first slide.]"));
    assert!(!first_content_slide.contains("== Second Slide"));
    let note_page = inspection
        .pages
        .iter()
        .find(|page| page.speaker_note.as_deref() == Some("Explain the reveal."))
        .expect("compiled note page");
    let note_logical_slide_index = note_page.logical_slide_index;
    let shared_note_range = note_page
        .speaker_note_range
        .as_ref()
        .expect("the note should expose one editable source range")
        .clone();
    assert!(
        inspection
            .pages
            .iter()
            .filter(|page| page.logical_slide_index == note_logical_slide_index)
            .count()
            > 1,
        "fixture should expose multiple subslides for the note"
    );
    assert!(
        inspection
            .pages
            .iter()
            .filter(|page| page.logical_slide_index == note_logical_slide_index)
            .all(|page| {
                page.speaker_note.as_deref() == Some("Explain the reveal.")
                    && page.speaker_note_source.as_deref() == Some("Explain the reveal.")
                    && page.speaker_note_range.as_ref() == Some(&shared_note_range)
            }),
        "a unique logical-slide note should be available from every subslide"
    );
    assert_eq!(
        note_page.speaker_note_source.as_deref(),
        Some("Explain the reveal.")
    );
    assert_eq!(
        &source[shared_note_range.start.offset..shared_note_range.end.offset],
        "Explain the reveal."
    );
}

#[test]
fn duplicates_and_deletes_a_touying_logical_slide_with_its_note() {
    let source = include_str!("../tests/fixtures/touying-skill.typ");
    let snapshot = compile(source);
    let inspection = snapshot.inspect_slide_deck(MAIN_FILE).expect("inspection");
    let first_slide_index = inspection
        .logical_slides
        .iter()
        .position(|slide| slide.title.as_deref() == Some("中文 First English Slide"))
        .expect("first content slide");

    let duplicate = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::Duplicate {
                logical_slide_index: first_slide_index,
            },
        )
        .expect("duplicate planning")
        .expect("duplicate plan");
    let duplicated_source = apply_plan(source, &duplicate);
    assert_eq!(
        duplicated_source
            .matches("#speaker-note[Explain the first slide.]")
            .count(),
        2
    );
    assert_eq!(
        compile(&duplicated_source)
            .inspect_slide_deck(MAIN_FILE)
            .expect("duplicated inspection")
            .logical_slides
            .len(),
        inspection.logical_slides.len() + 1
    );

    let delete = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::Delete {
                logical_slide_index: first_slide_index,
            },
        )
        .expect("delete planning")
        .expect("delete plan");
    let deleted_source = apply_plan(source, &delete);
    assert!(!deleted_source.contains("Explain the first slide."));
    assert_eq!(
        compile(&deleted_source)
            .inspect_slide_deck(MAIN_FILE)
            .expect("deleted inspection")
            .logical_slides
            .len(),
        inspection.logical_slides.len() - 1
    );
}

#[test]
fn moves_a_touying_logical_slide_with_its_speaker_note() {
    let source = include_str!("../tests/fixtures/touying-skill.typ");
    let snapshot = compile(source);
    let inspection = snapshot.inspect_slide_deck(MAIN_FILE).expect("inspection");
    let first_slide_index = inspection
        .logical_slides
        .iter()
        .position(|slide| slide.title.as_deref() == Some("中文 First English Slide"))
        .expect("first content slide");
    let second_slide_index = inspection
        .logical_slides
        .iter()
        .position(|slide| slide.title.as_deref() == Some("Second Slide"))
        .expect("second content slide");

    let plan = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::Move {
                logical_slide_index: first_slide_index,
                target_logical_slide_index: second_slide_index,
                position: SlideMovePosition::After,
            },
        )
        .expect("move planning")
        .unwrap_or_else(|| panic!("move plan for {inspection:#?}"));
    let moved_source = apply_plan(source, &plan);
    let first_heading = moved_source.find("== 中文 First English Slide").unwrap();
    let first_note = moved_source
        .find("#speaker-note[Explain the first slide.]")
        .unwrap();
    let second_heading = moved_source.find("== Second Slide").unwrap();
    let second_note = moved_source
        .find("#speaker-note[Explain the reveal.]")
        .unwrap();
    assert!(second_heading < second_note);
    assert!(second_note < first_heading);
    assert!(first_heading < first_note);

    let moved = compile(&moved_source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("moved inspection");
    let titles = moved
        .logical_slides
        .iter()
        .filter_map(|slide| slide.title.as_deref())
        .collect::<Vec<_>>();
    assert_eq!(
        titles,
        vec![
            "中文 Touying English Deck",
            "Second Slide",
            "中文 First English Slide"
        ]
    );
    let moved_note_page = moved
        .pages
        .iter()
        .find(|page| page.title.as_deref() == Some("中文 First English Slide"))
        .expect("moved page");
    assert_eq!(
        moved_note_page.speaker_note.as_deref(),
        Some("Explain the first slide.")
    );
}

#[test]
fn inserts_only_deck_supported_touying_sources_that_still_compile() {
    let source = include_str!("../tests/fixtures/touying-skill.typ");
    let snapshot = compile(source);
    let inspection = snapshot.inspect_slide_deck(MAIN_FILE).expect("inspection");
    let after = inspection.logical_slides.len() - 1;

    for insertion_kind in [
        SlideInsertionKind::Section,
        SlideInsertionKind::Subsection,
        SlideInsertionKind::DividedSlide,
        SlideInsertionKind::Slide,
    ] {
        let plan = snapshot
            .prepare_slide_edit(
                MAIN_FILE,
                &SlideEditAction::Insert {
                    insertion_kind,
                    after_logical_slide_index: Some(after),
                },
            )
            .expect("insertion planning")
            .expect("supported insertion plan");
        let edited = apply_plan(source, &plan);
        let edited_inspection = compile(&edited)
            .inspect_slide_deck(MAIN_FILE)
            .expect("inserted inspection");
        assert!(
            edited_inspection.logical_slides.len() > inspection.logical_slides.len(),
            "{insertion_kind:?} did not create a logical slide"
        );
        assert!(plan.selection_start_offset < plan.selection_end_offset);
    }
}

#[test]
fn adds_one_compiled_animation_step_to_a_touying_heading_slide() {
    let source = include_str!("../tests/fixtures/touying-skill.typ");
    let snapshot = compile(source);
    let before = snapshot.inspect_slide_deck(MAIN_FILE).expect("inspection");
    let target = before
        .logical_slides
        .iter()
        .position(|slide| slide.title.as_deref() == Some("中文 First English Slide"))
        .expect("source-owned Touying slide");
    assert!(before.logical_slides[target].can_add_subslide);

    let plan = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::InsertSubslide {
                logical_slide_index: target,
            },
        )
        .expect("subslide planning")
        .expect("Touying subslide plan");
    assert_eq!(
        &apply_plan(source, &plan)[plan.selection_start_offset..plan.selection_end_offset],
        "Write here"
    );
    let after = compile(&apply_plan(source, &plan))
        .inspect_slide_deck(MAIN_FILE)
        .expect("edited Touying inspection");
    assert_eq!(after.logical_slides.len(), before.logical_slides.len());
    assert_eq!(
        after.logical_slides[target].subslide_count,
        before.logical_slides[target].subslide_count + 1
    );
}

#[test]
fn adds_one_compiled_animation_step_to_a_polylux_content_slide() {
    let source = include_str!("../tests/fixtures/polylux-duplicate.typ");
    let snapshot = compile(source);
    let before = snapshot.inspect_slide_deck(MAIN_FILE).expect("inspection");
    let target = before
        .logical_slides
        .iter()
        .position(|slide| slide.title.as_deref() == Some("Static slide"))
        .expect("source-owned Polylux slide");
    assert!(before.logical_slides[target].can_add_subslide);

    let plan = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::InsertSubslide {
                logical_slide_index: target,
            },
        )
        .expect("subslide planning")
        .expect("Polylux subslide plan");
    let edited = apply_plan(source, &plan);
    assert!(edited.contains("#show: later\n\nWrite here"));
    let after = compile(&edited)
        .inspect_slide_deck(MAIN_FILE)
        .expect("edited Polylux inspection");
    assert_eq!(after.logical_slides.len(), before.logical_slides.len());
    assert_eq!(
        after.logical_slides[target].subslide_count,
        before.logical_slides[target].subslide_count + 1
    );
}

#[test]
fn rejects_slide_insertions_for_an_unrecognized_paged_document() {
    let source = "#set page(width: 320pt, height: 180pt)\nOne";
    let snapshot = compile(source);

    assert_eq!(
        snapshot
            .prepare_slide_edit(
                MAIN_FILE,
                &SlideEditAction::Insert {
                    insertion_kind: SlideInsertionKind::Slide,
                    after_logical_slide_index: Some(0),
                },
            )
            .expect("planning should run"),
        None
    );
}

#[test]
fn edits_and_adds_touying_speaker_notes_without_matching_note_text() {
    let source = include_str!("../tests/fixtures/touying-skill.typ");
    let snapshot = compile(source);
    let inspection = snapshot.inspect_slide_deck(MAIN_FILE).expect("inspection");
    let note_page = inspection
        .pages
        .iter()
        .find(|page| page.speaker_note.as_deref() == Some("Explain the first slide."))
        .expect("note page");
    let edit = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::SetSpeakerNote {
                page_index: note_page.page_index,
                source: "Revised *speaker* note.".to_owned(),
            },
        )
        .expect("note planning")
        .expect("editable note plan");
    let edited_source = apply_plan(source, &edit);
    let edited = compile(&edited_source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("edited inspection");
    assert!(
        edited
            .pages
            .iter()
            .any(|page| page.speaker_note.as_deref() == Some("Revised *speaker* note."))
    );

    let without_notes = source
        .replace("\n#speaker-note[Explain the first slide.]", "")
        .replace("\n#speaker-note[Explain the reveal.]", "");
    let no_note_snapshot = compile(&without_notes);
    let no_note_inspection = no_note_snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("inspection without notes");
    let first_content_page = no_note_inspection
        .pages
        .iter()
        .find(|page| page.title.as_deref() == Some("中文 First English Slide"))
        .expect("first content page");
    let add = no_note_snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::SetSpeakerNote {
                page_index: first_content_page.page_index,
                source: "New note.".to_owned(),
            },
        )
        .expect("add note planning")
        .expect("add note plan");
    let added_source = apply_plan(&without_notes, &add);
    let added = compile(&added_source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("added inspection");
    assert!(
        added
            .pages
            .iter()
            .any(|page| page.speaker_note.as_deref() == Some("New note."))
    );
}

#[test]
fn discovers_and_inserts_a_zero_argument_slide_constructor() {
    let source = r#"
#set page(width: 320pt, height: 180pt, margin: 20pt)
#let frame(body, logical) = [
  #metadata((kind: "touying-new-slide")) <touying-metadata>
  #metadata((t: "NewSlide")) <pdfpc>
  #metadata((t: "Idx", v: logical - 1)) <pdfpc>
  #metadata((t: "LogicalSlide", v: logical)) <pdfpc>
  #body
  #pagebreak()
]
#let title-slide() = frame([Title], 2)

#frame([== Existing slide], 1)
#frame([== Later slide], 3)
"#;
    let candidate = SlideConstructorCandidate {
        label: "title-slide".to_owned(),
        insert_text: "title-slide()".to_owned(),
        insert_text_format: SlideConstructorTextFormat::Snippet,
    };
    let constructors = discover_slide_constructors(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
        MAIN_FILE,
        &[candidate],
        Some(0),
    )
    .expect("zero-argument constructor discovery should run");

    assert_eq!(constructors.len(), 1, "{constructors:#?}");
    let constructor = &constructors[0];
    assert_eq!(constructor.label, "title-slide");
    assert_eq!(constructor.source, "#title-slide()");
    assert_eq!(constructor.selection_start_offset, "#title-slide(".len());
    assert_eq!(
        constructor.selection_end_offset,
        constructor.selection_start_offset
    );

    let snapshot = compile(source);
    let before = snapshot
        .inspect_slide_deck(MAIN_FILE)
        .expect("base inspection");
    let plan = snapshot
        .prepare_slide_edit(
            MAIN_FILE,
            &SlideEditAction::InsertConstructor {
                constructor: constructor.clone(),
                after_logical_slide_index: Some(0),
            },
        )
        .expect("zero-argument insertion planning")
        .expect("validated zero-argument insertion");
    assert_eq!(plan.selection_start_offset, plan.selection_end_offset);
    let edited_source = apply_plan(source, &plan);
    assert!(
        edited_source.contains("#title-slide()\n\n#frame([== Later slide]"),
        "{edited_source}"
    );
    let after = compile(&edited_source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("zero-argument constructor insertion should compile");
    assert_eq!(after.logical_slides.len(), before.logical_slides.len() + 1);
}

#[test]
fn discovers_the_zero_argument_title_slide_in_the_complex_touying_example() {
    let source =
        include_str!("../../../apps/desktop/tests/fixtures/performance/touying-complex.typ");
    let candidate = SlideConstructorCandidate {
        label: "title-slide".to_owned(),
        insert_text: "title-slide(${1:})".to_owned(),
        insert_text_format: SlideConstructorTextFormat::Snippet,
    };

    let constructors = discover_slide_constructors(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
        MAIN_FILE,
        &[candidate],
        Some(0),
    )
    .expect("complex Touying title-slide discovery should run");

    assert_eq!(constructors.len(), 1, "{constructors:#?}");
    assert_eq!(constructors[0].label, "title-slide");
    assert_eq!(constructors[0].source, "#title-slide()");
    assert_eq!(
        constructors[0].selection_start_offset,
        constructors[0].selection_end_offset
    );
}

#[test]
fn discovers_a_constructor_that_adds_one_logical_slide_with_overflow_pages() {
    let source = r#"
#set page(width: 320pt, height: 180pt, margin: 20pt)
#let frame(body, page-index, logical) = [
  #metadata((kind: "touying-new-slide")) <touying-metadata>
  #metadata((t: "NewSlide")) <pdfpc>
  #metadata((t: "Idx", v: page-index)) <pdfpc>
  #metadata((t: "Overlay", v: 0)) <pdfpc>
  #metadata((t: "LogicalSlide", v: logical)) <pdfpc>
  #body
  #pagebreak()
]
#let overflow-slide(body) = [
  #metadata((kind: "touying-new-slide")) <touying-metadata>
  #metadata((t: "NewSlide")) <pdfpc>
  #metadata((t: "Idx", v: 2)) <pdfpc>
  #metadata((t: "Overlay", v: 0)) <pdfpc>
  #metadata((t: "LogicalSlide", v: 3)) <pdfpc>
  #body
  #pagebreak()
  Continuation of the same compiled subslide.
  #pagebreak()
]

#frame([== Existing], 0, 1)
#frame([== Later], 1, 2)
"#;
    let candidate = SlideConstructorCandidate {
        label: "overflow-slide".to_owned(),
        insert_text: "overflow-slide(${1:})".to_owned(),
        insert_text_format: SlideConstructorTextFormat::Snippet,
    };
    let constructors = discover_slide_constructors(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
        MAIN_FILE,
        &[candidate],
        Some(1),
    )
    .expect("overflow constructor discovery should run");

    assert_eq!(constructors.len(), 1, "{constructors:#?}");
    assert_eq!(constructors[0].label, "overflow-slide");
}

#[test]
fn discovers_a_constructor_among_invalid_and_non_slide_function_completions() {
    let source = r#"
#set page(width: 320pt, height: 180pt, margin: 20pt)
#let frame(body, logical) = [
  #metadata((kind: "touying-new-slide")) <touying-metadata>
  #metadata((t: "NewSlide")) <pdfpc>
  #metadata((t: "Idx", v: logical - 1)) <pdfpc>
  #metadata((t: "LogicalSlide", v: logical)) <pdfpc>
  #body
  #pagebreak()
]
#let canvas-slide(body) = frame(body, 2)

#frame([== Existing slide], 1)
#frame([== Later slide], 3)
"#;
    let labels = [
        "block",
        "box",
        "missing-one",
        "rect",
        "quote",
        "strong",
        "canvas-slide",
        "emph",
        "hide",
        "missing-two",
        "text",
        "missing-three",
    ];
    let candidates = labels
        .into_iter()
        .map(|label| SlideConstructorCandidate {
            label: label.to_owned(),
            insert_text: format!("{label}(${{1:}})"),
            insert_text_format: SlideConstructorTextFormat::Snippet,
        })
        .collect::<Vec<_>>();

    let constructors = discover_slide_constructors(
        MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source),
        MAIN_FILE,
        &candidates,
        Some(0),
    )
    .expect("mixed semantic constructor discovery should run");

    assert_eq!(
        constructors
            .iter()
            .map(|constructor| constructor.label.as_str())
            .collect::<Vec<_>>(),
        vec!["canvas-slide"]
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
