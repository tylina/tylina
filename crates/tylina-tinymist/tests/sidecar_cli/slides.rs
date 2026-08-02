use super::*;

#[test]
fn discovers_semantic_custom_slide_constructors_in_a_private_session() {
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
#let fake-slide(body) = block(body)

#frame([== Existing slide], 1)
"#;
    let response = run_sidecar_server(vec![serve_request(
        1,
        source,
        json!({
            "kind": "discoverSlideConstructors",
            "filePath": MAIN_FILE,
            "afterLogicalSlideIndex": 0,
            "candidates": [
                {
                    "label": "canvas-slide.bracket",
                    "insertText": "canvas-slide[${}]",
                    "insertTextFormat": "snippet"
                },
                {
                    "label": "fake-slide.bracket",
                    "insertText": "fake-slide[${}]",
                    "insertTextFormat": "snippet"
                }
            ]
        }),
    )])
    .into_iter()
    .next()
    .expect("sidecar should return one response");

    assert_eq!(response["id"], 1);
    let constructors = response["result"]["slideConstructors"]
        .as_array()
        .expect("sidecar should return slide constructors");
    assert_eq!(constructors.len(), 1, "{response:#?}");
    assert_eq!(constructors[0]["label"], "canvas-slide");
    assert_eq!(constructors[0]["source"], "#canvas-slide[Slide content]");
}
