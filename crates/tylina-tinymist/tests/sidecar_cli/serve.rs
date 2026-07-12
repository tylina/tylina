use super::*;

#[test]
fn sidecar_serve_reuses_session_across_memory_file_updates() {
    let first = serve_request(
        1,
        "#set page(margin: 20pt)\nOne page.\n",
        json!({ "kind": "compileToSvgPages" }),
    );
    let second = serve_request(
        2,
        "#set page(margin: 20pt)\nFirst page.\n#pagebreak()\nSecond page.\n",
        json!({ "kind": "compileToSvgPages" }),
    );
    let responses = run_sidecar_server(vec![first, second]);

    assert_eq!(responses[0]["id"], 1);
    assert_eq!(
        responses[0]["result"]["pages"]
            .as_array()
            .expect("first response should include pages")
            .len(),
        1
    );
    assert_eq!(responses[1]["id"], 2);
    assert_eq!(
        responses[1]["result"]["pages"]
            .as_array()
            .expect("second response should include pages")
            .len(),
        2,
        "serve mode should update memory files inside the same long-lived sidecar process",
    );
}

#[test]
fn sidecar_serve_returns_true_incremental_svg_frames() {
    let source = "#set page(width: 220pt, height: 120pt, margin: 10pt)\nFirst page unchanged.\n#pagebreak()\nSecond page before.\n";
    let edited_source = "#set page(width: 220pt, height: 120pt, margin: 10pt)\nFirst page unchanged.\n#pagebreak()\nSecond page after.\n";
    let first = serve_request_with_revision(
        1,
        source,
        0,
        json!({
            "kind": "compileToIncrementalSvgFrame",
            "full": true
        }),
    );
    let second = serve_request_with_revision(
        2,
        edited_source,
        1,
        json!({
            "kind": "compileToIncrementalSvgFrame",
            "full": false
        }),
    );
    let responses = run_sidecar_server(vec![first, second]);

    let first_frame = &responses[0]["result"]["incrementalSvgFrame"];
    assert_eq!(first_frame["sourceRevision"], 0);
    assert_eq!(first_frame["frameKind"], "new");
    let first_bytes = STANDARD
        .decode(
            first_frame["frameBase64"]
                .as_str()
                .expect("first response should include base64 frame"),
        )
        .expect("first incremental frame should be valid base64");
    assert!(
        first_bytes.starts_with(b"new,"),
        "initial full-current frame should use the typst.ts/Tinymist new prefix",
    );

    let second_frame = &responses[1]["result"]["incrementalSvgFrame"];
    assert_eq!(second_frame["sourceRevision"], 1);
    assert_eq!(second_frame["frameKind"], "diff-v1");
    assert!(
        second_frame.get("changedPages").is_none(),
        "true incremental frame response must not reuse the page-string patch shape",
    );
    let second_bytes = STANDARD
        .decode(
            second_frame["frameBase64"]
                .as_str()
                .expect("second response should include base64 frame"),
        )
        .expect("second incremental frame should be valid base64");
    assert!(
        second_bytes.starts_with(b"diff-v1,"),
        "warm edit frame should use the typst.ts/Tinymist diff-v1 prefix",
    );
}

#[test]
fn sidecar_serve_recompiles_changing_drafts_with_one_transient_revision() {
    let first = serve_request_with_revision(
        1,
        "Before after.\n",
        0,
        json!({
            "kind": "compileToIncrementalSvgFrame",
            "full": true
        }),
    );
    let second = serve_request_with_revision(
        2,
        "Before $x$ after.\n",
        1,
        json!({
            "kind": "compileToIncrementalSvgFrame",
            "full": false
        }),
    );
    let third = serve_request_with_revision(
        3,
        "Before $x + y$ after.\n",
        1,
        json!({
            "kind": "compileToIncrementalSvgFrame",
            "full": false
        }),
    );
    let responses = run_sidecar_server(vec![first, second, third]);

    let second_frame = &responses[1]["result"]["incrementalSvgFrame"];
    let third_frame = &responses[2]["result"]["incrementalSvgFrame"];
    assert_eq!(second_frame["sourceRevision"], 1);
    assert_eq!(third_frame["sourceRevision"], 1);
    assert_eq!(second_frame["frameKind"], "diff-v1");
    assert_eq!(third_frame["frameKind"], "diff-v1");
    assert_ne!(
        second_frame["frameBase64"], third_frame["frameBase64"],
        "draft contents must drive a fresh incremental frame even when the transient revision is stable",
    );
}

#[test]
fn sidecar_serve_removes_memory_files_missing_from_workspace_updates() {
    let first = serve_workspace_request(
        1,
        vec![
            (MAIN_FILE, "#import \"dep.typ\": dep_text\n#dep_text\n"),
            (
                "/workspace/dep.typ",
                "#let dep_text = [Imported 中文 English]\n",
            ),
        ],
        json!({ "kind": "compileToSvgPages" }),
    );
    let second = serve_workspace_request(
        2,
        vec![(MAIN_FILE, "#import \"dep.typ\": dep_text\n#dep_text\n")],
        json!({ "kind": "compileToSvgPages" }),
    );
    let responses = run_sidecar_server(vec![first, second]);

    assert_eq!(responses[0]["id"], 1);
    assert!(
        responses[0]["result"]["pages"]
            .as_array()
            .is_some_and(|pages| !pages.is_empty()),
        "first request should compile through the imported memory file: {responses:?}",
    );
    assert_eq!(responses[1]["id"], 2);
    assert!(
        responses[1]["error"]
            .as_str()
            .is_some_and(|error| error.contains("dep.typ")),
        "second request must not keep serving the removed imported memory file: {responses:?}",
    );
}

#[test]
fn sidecar_serve_updates_included_memory_files() {
    let chapter_file = "/workspace/chapter.typ";
    let first = serve_workspace_request(
        1,
        vec![
            (MAIN_FILE, "#include \"chapter.typ\"\n"),
            (chapter_file, "Included 中文 English page.\n"),
        ],
        json!({ "kind": "compileToSvgPages" }),
    );
    let second = serve_workspace_request(
        2,
        vec![
            (MAIN_FILE, "#include \"chapter.typ\"\n"),
            (
                chapter_file,
                "Included 中文 English first page.\n#pagebreak()\nIncluded 中文 English second page.\n",
            ),
        ],
        json!({ "kind": "compileToSvgPages" }),
    );
    let responses = run_sidecar_server(vec![first, second]);

    assert_eq!(responses[0]["id"], 1);
    assert_eq!(
        responses[0]["result"]["pages"]
            .as_array()
            .expect("first response should include pages")
            .len(),
        1
    );
    assert_eq!(responses[1]["id"], 2);
    assert_eq!(
        responses[1]["result"]["pages"]
            .as_array()
            .expect("second response should include pages")
            .len(),
        2,
        "serve mode should update included memory files inside the same long-lived sidecar process",
    );
}

#[test]
fn sidecar_serve_updates_data_resources() {
    let first = serve_workspace_request_with_resources(
        1,
        vec![(
            MAIN_FILE,
            "#set page(width: 240pt, height: 120pt, margin: 10pt)\n#let note = read(\"data.txt\")\n#let rows = csv(\"items.csv\", row-type: dictionary)\n#note\n#rows.at(0).Name: #rows.at(0).Value\n#if rows.len() > 1 [#pagebreak() #rows.at(1).Name: #rows.at(1).Value]\n",
        )],
        vec![
            ("/workspace/data.txt", "数据文件 English first."),
            ("/workspace/items.csv", "Name,Value\n中文键,English value\n"),
        ],
        json!({ "kind": "compileToSvgPages" }),
    );
    let second = serve_workspace_request_with_resources(
        2,
        vec![(
            MAIN_FILE,
            "#set page(width: 240pt, height: 120pt, margin: 10pt)\n#let note = read(\"data.txt\")\n#let rows = csv(\"items.csv\", row-type: dictionary)\n#note\n#rows.at(0).Name: #rows.at(0).Value\n#if rows.len() > 1 [#pagebreak() #rows.at(1).Name: #rows.at(1).Value]\n",
        )],
        vec![
            ("/workspace/data.txt", "数据文件 English updated."),
            (
                "/workspace/items.csv",
                "Name,Value\n中文键,English value\n第二键,English updated value\n",
            ),
        ],
        json!({ "kind": "compileToSvgPages" }),
    );
    let responses = run_sidecar_server(vec![first, second]);

    assert_eq!(
        responses[0]["result"]["pages"]
            .as_array()
            .expect("first response should include pages")
            .len(),
        1,
        "first response should compile the first data resources into one page: {responses:?}",
    );
    assert_eq!(
        responses[1]["result"]["pages"]
            .as_array()
            .expect("second response should include pages")
            .len(),
        2,
        "second response should compile the updated CSV data resource into two pages: {responses:?}",
    );
}
