use super::*;

#[test]
fn sidecar_maps_source_offset_and_rendered_hit_without_visible_text() {
    let source = "#set page(margin: 20pt)\nAlpha repeat repeat omega.\n";
    let first_repeat_offset = source.find("repeat").expect("fixture has first repeat");
    let first_repeat_end = first_repeat_offset + "repeat".len();
    let second_repeat_offset = source.rfind("repeat").expect("fixture has second repeat");

    let positions = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "sourceOffsetToRenderedPositions",
            "filePath": MAIN_FILE,
            "offset": first_repeat_offset + 2
        }
    }));

    let first_position = positions["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .expect("sidecar should return at least one rendered position");
    assert_eq!(first_position["pageIndex"], 0);
    assert!(first_position["x"].is_number());
    assert!(first_position["y"].is_number());
    assert!(first_position["height"].is_number());

    let boxes = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "sourceRangeToRenderedSelectionBoxes",
            "filePath": MAIN_FILE,
            "startOffset": first_repeat_offset,
            "endOffset": first_repeat_end
        }
    }));
    let first_box = boxes["boxes"]
        .as_array()
        .and_then(|boxes| boxes.first())
        .expect("first repeated word should produce a rendered selection box");
    let hit_x = first_box["x"]
        .as_f64()
        .expect("selection box x should be numeric")
        + first_box["width"]
            .as_f64()
            .expect("selection box width should be numeric")
            / 2.0;
    let hit_y = first_box["y"]
        .as_f64()
        .expect("selection box y should be numeric")
        - first_box["height"]
            .as_f64()
            .expect("selection box height should be numeric")
            / 2.0;

    let resolved = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "resolveSourceRangeForHit",
            "hit": {
                "pageIndex": first_position["pageIndex"],
                "pagePoint": {
                    "x": hit_x,
                    "y": hit_y
                },
                "renderGeneration": 1,
                "sourceRevision": 1,
                "pageSize": { "width": 0, "height": 0 },
                "pageOffset": { "x": 0, "y": 0 }
            }
        }
    }));

    let range = &resolved["range"];
    assert_eq!(range["filePath"], MAIN_FILE);
    assert_eq!(range["start"]["path"], MAIN_FILE);
    assert_eq!(range["end"]["path"], MAIN_FILE);
    assert_eq!(range["start"]["line"], 1);
    assert_eq!(range["end"]["line"], 1);

    let start_offset = range["start"]["offset"]
        .as_u64()
        .expect("start offset should be numeric") as usize;
    let end_offset = range["end"]["offset"]
        .as_u64()
        .expect("end offset should be numeric") as usize;

    assert!(
        start_offset >= first_repeat_offset,
        "sidecar resolved start should stay on the first repeated word: {resolved:?}",
    );
    assert!(
        end_offset < second_repeat_offset,
        "sidecar resolved end must not drift to the second repeated word: {resolved:?}",
    );

    let nearest = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "resolveSourceRangeForHit",
            "mode": "nearest",
            "hit": {
                "pageIndex": first_position["pageIndex"],
                "pagePoint": { "x": 500.0, "y": hit_y },
                "renderGeneration": 1,
                "sourceRevision": 1,
                "pageSize": { "width": 595, "height": 842 },
                "pageOffset": { "x": 0, "y": 0 }
            }
        }
    }));

    assert_eq!(
        nearest["range"]["start"]["offset"],
        source.trim_end().len(),
        "nearest mode should place a right-margin click at the visual line end: {nearest:?}",
    );
    assert_eq!(nearest["range"]["end"]["offset"], source.trim_end().len(),);
}

#[test]
fn sidecar_returns_font_sized_carets_for_english_and_chinese_text() {
    let source = "#set page(margin: 20pt)\n#set text(size: 16pt)\nEnglish caret.\n中文光标。\n";
    let english_offset = source.find("caret").expect("fixture has English text");
    let chinese_offset = source.find("光标").expect("fixture has Chinese text");

    let english = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "sourceOffsetToRenderedPositions",
            "filePath": MAIN_FILE,
            "offset": english_offset
        }
    }));
    let chinese = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "sourceOffsetToRenderedPositions",
            "filePath": MAIN_FILE,
            "offset": chinese_offset
        }
    }));

    assert_caret_height(&english, 16.0);
    assert_caret_height(&chinese, 16.0);
}

#[test]
fn sidecar_maps_cross_line_source_ranges_to_rendered_selection_boxes() {
    let source = "#set page(width: 260pt, height: 180pt, margin: 20pt)\n#set text(size: 14pt)\nFirst English line.\n第二行中文 mixed English.\n";
    let selection_start = source.find("English").expect("fixture has English text");
    let selection_end = source
        .find(" English.")
        .expect("fixture has second-line English")
        + " English".len();

    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "sourceRangeToRenderedSelectionBoxes",
            "filePath": MAIN_FILE,
            "startOffset": selection_start,
            "endOffset": selection_end
        }
    }));

    let boxes = rendered["boxes"]
        .as_array()
        .expect("sidecar should return rendered selection boxes");
    assert!(
        boxes.len() >= 2,
        "cross-line source range should produce multiple rendered boxes: {rendered:?}",
    );
    assert!(
        boxes.iter().all(|box_| box_["pageIndex"] == 0
            && box_["width"].as_f64().is_some_and(|width| width > 0.0)
            && box_["height"].as_f64().is_some_and(|height| height > 0.0)),
        "selection boxes should stay on page 0 with visible bounds: {rendered:?}",
    );
}

#[test]
fn sidecar_maps_a_list_item_that_starts_with_markup_without_recursing() {
    let source = "#set page(margin: 20pt)\n- *Document* item\n- `Source` item\n";
    let selection_start = source
        .find("- *Document*")
        .expect("fixture has the first list item");
    let selection_end = selection_start + "- *Document* item".len();

    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "sourceRangeToRenderedSelectionBoxes",
            "filePath": MAIN_FILE,
            "startOffset": selection_start,
            "endOffset": selection_end
        }
    }));

    assert!(
        rendered["boxes"]
            .as_array()
            .is_some_and(|boxes| !boxes.is_empty()),
        "list item should produce rendered selection boxes: {rendered:?}",
    );
}

#[test]
fn sidecar_returns_selection_ladder_ranges_for_mixed_chinese_english_text() {
    let source = "#set page(width: 260pt, height: 180pt, margin: 20pt)\n#set text(size: 14pt)\n中文段落 English mixed words.\n";
    let selection_start = source.find("English").expect("fixture has English text");
    let selection_end = selection_start + "English".len();
    let paragraph_start = source.find("中文段落").expect("fixture has Chinese text");
    let paragraph_end = source
        .find(" words.")
        .expect("fixture has trailing English text")
        + " words.".len();

    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "selectionLadderForSourceRange",
            "filePath": MAIN_FILE,
            "startOffset": selection_start,
            "endOffset": selection_end
        }
    }));

    let ranges = rendered["ranges"]
        .as_array()
        .expect("sidecar should return selection ladder ranges");
    assert!(
        ranges.iter().any(|range| {
            range["filePath"] == MAIN_FILE
                && range["start"]["offset"]
                    .as_u64()
                    .is_some_and(|offset| offset <= paragraph_start as u64)
                && range["end"]["offset"]
                    .as_u64()
                    .is_some_and(|offset| paragraph_end as u64 <= offset)
        }),
        "selection ladder should include the mixed Chinese/English paragraph: {rendered:?}",
    );
}

#[test]
fn sidecar_selection_ladder_omits_content_and_argument_parser_shells() {
    let source = "Before.\n\n#block(\n  width: 100%,\n  inset: 12pt,\n)[\n  First paragraph.\n\n  Second paragraph.\n]\n\nAfter.\n";
    let content_start = source.find(")[\n").expect("fixture has content opening") + 2;
    let content_end = source
        .find("\n]\n\nAfter")
        .expect("fixture has content end")
        + 1;
    let call_start = source.find("#block").expect("fixture has block call");
    let call_end = source.find("\n\nAfter").expect("fixture has call end");

    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "selectionLadderForSourceRange",
            "filePath": MAIN_FILE,
            "startOffset": content_start,
            "endOffset": content_end
        }
    }));

    let offsets = rendered["ranges"]
        .as_array()
        .expect("sidecar should return selection ladder ranges")
        .iter()
        .map(|range| {
            (
                range["start"]["offset"].as_u64().unwrap() as usize,
                range["end"]["offset"].as_u64().unwrap() as usize,
            )
        })
        .collect::<Vec<_>>();

    assert_eq!(offsets, vec![(call_start, call_end), (0, source.len())]);
}

#[test]
fn sidecar_returns_a_complete_copy_candidate_for_an_unbalanced_table_fragment() {
    let source = "Before\n\n#table(columns: 2, [test], [text])\n\nAfter\n";
    let selection_start = source.find("test").expect("fixture has first cell text");
    let selection_end = source.rfind("text").expect("fixture has second cell text") + 4;
    let table_start = source.find("#table").expect("fixture has table call");
    let table_end = source.find("\n\nAfter").expect("fixture has table end");

    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "standaloneCopyCandidateForSourceRange",
            "filePath": MAIN_FILE,
            "startOffset": selection_start,
            "endOffset": selection_end
        }
    }));

    let candidate = &rendered["standaloneCopyCandidate"];
    assert_eq!(candidate["filePath"], MAIN_FILE);
    assert_eq!(candidate["start"]["offset"], table_start);
    assert_eq!(candidate["end"]["offset"], table_end);
}

#[test]
fn sidecar_returns_selection_ladder_ranges_from_caption_text_to_figure_call() {
    let source = "#set page(width: 260pt, height: 180pt, margin: 20pt)\n#figure(\n  rect(width: 40pt, height: 20pt),\n  caption: [图注 English mixed],\n)\nAfter figure.\n";
    let selection_start = source.find("English").expect("fixture has English text");
    let selection_end = selection_start + "English".len();
    let figure_start = source.find("#figure(").expect("fixture has figure call");
    let figure_end = source
        .find("\nAfter figure.")
        .expect("fixture has text after figure");

    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "selectionLadderForSourceRange",
            "filePath": MAIN_FILE,
            "startOffset": selection_start,
            "endOffset": selection_end
        }
    }));

    let ranges = rendered["ranges"]
        .as_array()
        .expect("sidecar should return selection ladder ranges");
    assert!(
        ranges.iter().any(|range| {
            if range["filePath"] != MAIN_FILE {
                return false;
            }
            let Some(start) = range["start"]["offset"]
                .as_u64()
                .map(|offset| offset as usize)
            else {
                return false;
            };
            let Some(end) = range["end"]["offset"]
                .as_u64()
                .map(|offset| offset as usize)
            else {
                return false;
            };
            let candidate = &source[start..end];
            start == figure_start
                && figure_end <= end
                && candidate.contains("rect(width: 40pt, height: 20pt)")
                && candidate.contains("caption: [图注 English mixed]")
                && !candidate.contains("After figure")
        }),
        "selection ladder should include a bounded figure call candidate from mixed caption text: {rendered:?}",
    );
}
