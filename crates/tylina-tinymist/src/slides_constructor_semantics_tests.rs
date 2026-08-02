use super::*;
use crate::{MemoryWorkspace, TinymistSourceMapper};

const MAIN_FILE: &str = "/workspace/main.typ";

#[test]
fn requires_a_slide_suffix_and_a_compiled_slide_effect_for_custom_constructors() {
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
#let canvas(body) = frame(body, 2)
#let canvas-slide(body) = frame(body, 2)
#let fake-slide(body) = block(body)

#frame([== Existing slide], 1)
#frame([== Later slide], 3)
"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let candidates = vec![
        SlideConstructorCandidate {
            label: "canvas.bracket".to_owned(),
            insert_text: "canvas[${}]".to_owned(),
            insert_text_format: SlideConstructorTextFormat::Snippet,
        },
        SlideConstructorCandidate {
            label: "canvas-slide.bracket".to_owned(),
            insert_text: "canvas-slide[${}]".to_owned(),
            insert_text_format: SlideConstructorTextFormat::Snippet,
        },
        SlideConstructorCandidate {
            label: "fake-slide.bracket".to_owned(),
            insert_text: "fake-slide[${}]".to_owned(),
            insert_text_format: SlideConstructorTextFormat::Snippet,
        },
        SlideConstructorCandidate {
            label: "canvas".to_owned(),
            insert_text: "canvas(${})".to_owned(),
            insert_text_format: SlideConstructorTextFormat::Snippet,
        },
        SlideConstructorCandidate {
            label: "canvas.bracket".to_owned(),
            insert_text: "canvas[body]".to_owned(),
            insert_text_format: SlideConstructorTextFormat::PlainText,
        },
    ];

    let constructors = discover_slide_constructors(workspace, MAIN_FILE, &candidates, Some(0))
        .expect("semantic constructor discovery should run");

    assert_eq!(constructors.len(), 1, "{constructors:#?}");
    let constructor = &constructors[0];
    assert_eq!(constructor.label, "canvas-slide");
    assert_eq!(constructor.source, "#canvas-slide[Slide content]");
    assert_eq!(
        &constructor.source[constructor.selection_start_offset..constructor.selection_end_offset],
        "Slide content"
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
        .expect("custom insertion planning")
        .expect("validated custom constructor insertion");
    let edited_source = apply_plan(source, &plan);
    assert!(
        edited_source.contains("#canvas-slide[Slide content]\n\n#frame([== Later slide]"),
        "{edited_source}"
    );
    let after = compile(&edited_source)
        .inspect_slide_deck(MAIN_FILE)
        .expect("custom insertion should compile");
    assert_eq!(after.logical_slides.len(), before.logical_slides.len() + 1);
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
