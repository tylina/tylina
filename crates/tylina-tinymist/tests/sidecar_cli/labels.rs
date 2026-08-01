use super::*;

#[test]
fn sidecar_keeps_a_heading_label_inside_one_structural_owner() {
    let source = "=== Topics <topics>\n\nBody\n";
    let heading_end = source.find("\n\n").expect("fixture has a paragraph break");
    let caret = source.find("Topics").expect("fixture has a heading") + 2;
    let requests = vec![
        serve_request(
            1,
            source,
            json!({
                "kind": "inspectDocumentContext",
                "filePath": MAIN_FILE,
                "startOffset": 0,
                "endOffset": heading_end,
                "includeStructuralActions": true
            }),
        ),
        serve_request(
            2,
            source,
            json!({
                "kind": "documentNodes",
                "filePath": MAIN_FILE
            }),
        ),
        serve_request(
            3,
            source,
            json!({
                "kind": "selectionLadderForSourceRange",
                "filePath": MAIN_FILE,
                "startOffset": caret,
                "endOffset": caret
            }),
        ),
    ];
    let responses = run_sidecar_server(requests);

    let context = &responses[0]["result"]["documentContext"];
    assert_eq!(context["kind"], "heading");
    assert_eq!(context["headingLevel"], 3);
    assert_eq!(context["range"]["start"]["offset"], 0);
    assert_eq!(context["range"]["end"]["offset"], heading_end);
    assert_eq!(
        context["structuralActions"]["range"]["end"]["offset"],
        heading_end
    );

    let nodes = responses[1]["result"]["documentNodes"]
        .as_array()
        .expect("sidecar should return Document Nodes");
    assert_eq!(nodes.len(), 2);
    assert_eq!(nodes[0]["kind"], "heading");
    assert_eq!(nodes[0]["range"]["end"]["offset"], heading_end);

    let ranges = responses[2]["result"]["ranges"]
        .as_array()
        .expect("sidecar should return a selection ladder");
    assert!(
        ranges.iter().any(|range| {
            range["start"]["offset"] == 0 && range["end"]["offset"] == heading_end
        })
    );
    assert!(!ranges.iter().any(|range| {
        range["start"]["offset"] == 0
            && range["end"]["offset"]
                .as_u64()
                .is_some_and(|end| end < heading_end as u64)
    }));
}
