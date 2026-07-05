use std::{
    io::{BufRead, BufReader, Write},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::Duration,
};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

const MAIN_FILE: &str = "/workspace/main.typ";
const SIDECAR_RESPONSE_TIMEOUT: Duration = Duration::from_secs(10);
const GREEN_SVG_BASE64: &str = "PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCI+PHJlY3Qgd2lkdGg9IjEwIiBoZWlnaHQ9IjEwIiBmaWxsPSIjMDBmZjAwIi8+PC9zdmc+";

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
fn sidecar_maps_cached_preview_package_output_to_source_positions_and_boxes() {
    let source = "#import \"@preview/showybox:2.0.4\": showybox\n#set page(width: 260pt, height: 160pt, margin: 16pt)\n#showybox(title: [INFO])[\n  中文 package body with English text.\n]\n";
    let body_start = source.find("中文").expect("fixture has Chinese body text");
    let body_offset = source.find("English").expect("fixture has English text");
    let body_end = source
        .find("\n]\n")
        .expect("fixture has package body closing bracket");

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
            "offset": body_offset
        }
    }));
    let rendered_position = positions["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .expect("cached package body source offset should map to a rendered position");

    assert_eq!(rendered_position["pageIndex"], 0);
    assert!(rendered_position["x"].is_number());
    assert!(rendered_position["y"].is_number());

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
            "startOffset": body_start,
            "endOffset": body_end
        }
    }));
    let rendered_boxes = boxes["boxes"]
        .as_array()
        .expect("cached package body source range should map to rendered selection boxes");

    assert!(
        rendered_boxes.iter().any(|box_| {
            box_["pageIndex"] == 0
                && box_["width"].as_f64().is_some_and(|width| width > 0.0)
                && box_["height"].as_f64().is_some_and(|height| height > 0.0)
        }),
        "cached package body range should produce visible selection boxes: {boxes:?}",
    );
}

#[test]
fn sidecar_maps_cached_cetz_output_to_mixed_text_positions_and_boxes() {
    let source = "#import \"@preview/cetz:0.4.2\": canvas, draw\n#set page(width: 260pt, height: 160pt, margin: 16pt)\n#canvas(length: 1cm, {\n  import draw: *\n  rect((-1, -0.6), (5, 0.9), stroke: blue + 1pt)\n  content((0, 0), [中文 CeTZ English label])\n})\n";
    let label_start = source.find("中文").expect("fixture has Chinese label text");
    let label_offset = source.find("English").expect("fixture has English text");
    let label_end = label_start + "中文 CeTZ English label".len();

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
            "offset": label_offset
        }
    }));
    let rendered_position = positions["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .expect("cached CeTZ label source offset should map to a rendered position");

    assert_eq!(rendered_position["pageIndex"], 0);
    assert!(rendered_position["x"].is_number());
    assert!(rendered_position["y"].is_number());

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
            "startOffset": label_start,
            "endOffset": label_end
        }
    }));
    let rendered_boxes = boxes["boxes"]
        .as_array()
        .expect("cached CeTZ label source range should map to rendered selection boxes");

    assert!(
        rendered_boxes.iter().any(|box_| {
            box_["pageIndex"] == 0
                && box_["width"].as_f64().is_some_and(|width| width > 0.0)
                && box_["height"].as_f64().is_some_and(|height| height > 0.0)
        }),
        "cached CeTZ mixed label range should produce visible selection boxes: {boxes:?}",
    );
}

#[test]
fn sidecar_maps_cached_fletcher_output_to_mixed_text_positions_and_boxes() {
    let source = "#import \"@preview/fletcher:0.5.8\" as fletcher: diagram, node, edge\n#set page(width: 260pt, height: 160pt, margin: 16pt)\n#diagram(\n  node-stroke: 1pt,\n  spacing: (2cm, 1.2cm),\n  node((0, 0), [中文 Fletcher English node], shape: rect, fill: rgb(\"#E3F2FD\")),\n  node((1, 0), [Target], shape: rect, fill: rgb(\"#C8E6C9\")),\n  edge((0, 0), (1, 0), \"->\", label: [flow]),\n)\n";
    let label_start = source
        .find("中文")
        .expect("fixture has Chinese Fletcher node text");
    let label_offset = source.find("English").expect("fixture has English text");
    let label_end = label_start + "中文 Fletcher English node".len();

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
            "offset": label_offset
        }
    }));
    let rendered_position = positions["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .expect("cached Fletcher node source offset should map to a rendered position");

    assert_eq!(rendered_position["pageIndex"], 0);
    assert!(rendered_position["x"].is_number());
    assert!(rendered_position["y"].is_number());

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
            "startOffset": label_start,
            "endOffset": label_end
        }
    }));
    let rendered_boxes = boxes["boxes"]
        .as_array()
        .expect("cached Fletcher node source range should map to rendered selection boxes");

    assert!(
        rendered_boxes.iter().any(|box_| {
            box_["pageIndex"] == 0
                && box_["width"].as_f64().is_some_and(|width| width > 0.0)
                && box_["height"].as_f64().is_some_and(|height| height > 0.0)
        }),
        "cached Fletcher mixed node range should produce visible selection boxes: {boxes:?}",
    );
}

#[test]
fn sidecar_maps_cached_theorion_body_to_mixed_text_positions_boxes_and_ladder() {
    let source = "#import \"@preview/theorion:0.4.0\": *\n#show: show-theorion\n#set page(width: 280pt, height: 180pt, margin: 16pt)\n#theorem(title: \"中文 English theorem title\")[\n  中文 theorem body with English text.\n]\nAfter theorem.\n";
    let body_start = source
        .find("中文 theorem body")
        .expect("fixture has Chinese theorem body text");
    let body_offset = source
        .find("English text")
        .expect("fixture has English body text");
    let body_end = body_start + "中文 theorem body with English text.".len();
    let theorem_start = source.find("theorem(").expect("fixture has theorem call");
    let theorem_end = source
        .find("\nAfter theorem.")
        .expect("fixture has text after theorem");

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
            "offset": body_offset
        }
    }));
    let rendered_position = positions["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .expect("cached Theorion body source offset should map to a rendered position");

    assert_eq!(rendered_position["pageIndex"], 0);
    assert!(rendered_position["x"].is_number());
    assert!(rendered_position["y"].is_number());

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
            "startOffset": body_start,
            "endOffset": body_end
        }
    }));
    let rendered_boxes = boxes["boxes"]
        .as_array()
        .expect("cached Theorion body source range should map to rendered selection boxes");

    assert!(
        rendered_boxes.iter().any(|box_| {
            box_["pageIndex"] == 0
                && box_["width"].as_f64().is_some_and(|width| width > 0.0)
                && box_["height"].as_f64().is_some_and(|height| height > 0.0)
        }),
        "cached Theorion body range should produce visible selection boxes: {boxes:?}",
    );

    let ladder = run_sidecar(json!({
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
            "startOffset": body_offset,
            "endOffset": body_offset + "English".len()
        }
    }));
    let ranges = ladder["ranges"]
        .as_array()
        .expect("cached Theorion body selection ladder should return ranges");

    assert!(
        ranges.iter().any(|range| {
            range["filePath"] == MAIN_FILE
                && range["start"]["offset"]
                    .as_u64()
                    .is_some_and(|offset| offset as usize <= theorem_start)
                && range["end"]["offset"]
                    .as_u64()
                    .is_some_and(|offset| theorem_end <= offset as usize)
        }),
        "cached Theorion body selection ladder should include the theorem call/block: {ladder:?}",
    );
}

#[test]
fn sidecar_maps_cached_touying_slide_content_to_distinct_pages_and_boxes() {
    let source = "#import \"@preview/touying:0.7.3\": *\n#import themes.simple: *\n#show: simple-theme.with(\n  aspect-ratio: \"16-9\",\n  config-page(width: 320pt, height: 180pt),\n)\n#set text(size: 12pt)\n= 中文 Touying English Deck\n== 中文 First English Slide\n中文 Touying English first slide body.\n== Second Slide\nSecond Touying English slide body.\n";
    let first_body_start = source
        .find("中文 Touying English first")
        .expect("fixture has first slide body");
    let first_body_offset = source
        .find("English first")
        .expect("fixture has first slide English text");
    let first_body_end = first_body_start + "中文 Touying English first slide body.".len();
    let second_body_offset = source
        .find("English slide body")
        .expect("fixture has second slide English text");

    let pages = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "compileToSvgPages"
        }
    }));
    assert!(
        pages["pages"]
            .as_array()
            .is_some_and(|pages| pages.len() >= 2),
        "cached Touying fixture should render multiple slide pages: {pages:?}",
    );

    let first_positions = run_sidecar(json!({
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
            "offset": first_body_offset
        }
    }));
    let first_position = first_positions["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .expect("cached Touying first slide source offset should map to a rendered position");

    let second_positions = run_sidecar(json!({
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
            "offset": second_body_offset
        }
    }));
    let second_position = second_positions["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .expect("cached Touying second slide source offset should map to a rendered position");

    let first_page = first_position["pageIndex"]
        .as_u64()
        .expect("first Touying position should have a page index");
    let second_page = second_position["pageIndex"]
        .as_u64()
        .expect("second Touying position should have a page index");
    assert!(
        first_page < second_page,
        "different Touying slide bodies should map to increasing page indexes: first={first_positions:?}, second={second_positions:?}",
    );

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
            "startOffset": first_body_start,
            "endOffset": first_body_end
        }
    }));
    let rendered_boxes = boxes["boxes"]
        .as_array()
        .expect("cached Touying first slide source range should map to rendered selection boxes");

    assert!(
        rendered_boxes.iter().any(|box_| {
            box_["pageIndex"].as_u64() == Some(first_page)
                && box_["width"].as_f64().is_some_and(|width| width > 0.0)
                && box_["height"].as_f64().is_some_and(|height| height > 0.0)
        }),
        "cached Touying first slide range should produce visible selection boxes on its page: {boxes:?}",
    );
    assert!(
        rendered_boxes
            .iter()
            .all(|box_| box_["pageIndex"].as_u64() == Some(first_page)),
        "cached Touying first slide body range should not include title or other slide pages: {boxes:?}",
    );
}

#[test]
fn sidecar_maps_cached_cetz_plot_output_to_mixed_label_positions_and_boxes() {
    let source = "#import \"@preview/cetz:0.4.2\": canvas\n#import \"@preview/cetz-plot:0.1.3\": plot\n#set page(width: 280pt, height: 200pt, margin: 14pt)\n#canvas({\n  plot.plot(\n    size: (4.5, 2.6),\n    x-min: 0,\n    x-max: 3,\n    y-min: 0,\n    y-max: 9,\n    x-tick-step: 1,\n    y-tick-step: 3,\n    x-label: [中文 X English axis],\n    y-label: [English Y 中文 axis],\n    legend: \"north-west\",\n    {\n      plot.add(\n        ((0, 0), (1, 1), (2, 4), (3, 9)),\n        style: (stroke: blue + 1pt),\n        mark: \"o\",\n        label: [中文 Plot English curve],\n      )\n    },\n  )\n})\n";
    let label_start = source
        .find("中文 Plot English curve")
        .expect("fixture has mixed cetz-plot legend label");
    let label_offset = source
        .find("English curve")
        .expect("fixture has English text after Chinese in cetz-plot label");
    let label_end = label_start + "中文 Plot English curve".len();

    let pages = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "compileToSvgPages"
        }
    }));
    assert!(
        pages["pages"]
            .as_array()
            .is_some_and(|pages| !pages.is_empty()),
        "cached cetz-plot fixture should render SVG pages: {pages:?}",
    );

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
            "offset": label_offset
        }
    }));
    let position = positions["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .expect("cached cetz-plot mixed label source offset should map to a rendered position");
    let page = position["pageIndex"]
        .as_u64()
        .expect("cetz-plot position should have a page index");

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
            "startOffset": label_start,
            "endOffset": label_end
        }
    }));
    let rendered_boxes = boxes["boxes"]
        .as_array()
        .expect("cached cetz-plot mixed label source range should map to rendered selection boxes");
    let rendered_box = rendered_boxes
        .iter()
        .find(|box_| {
            box_["pageIndex"].as_u64() == Some(page)
                && box_["width"].as_f64().is_some_and(|width| width > 0.0)
                && box_["height"].as_f64().is_some_and(|height| height > 0.0)
        })
        .expect("cached cetz-plot mixed label range should produce a visible hit box on its page");

    assert!(
        rendered_boxes.iter().any(|box_| {
            box_["pageIndex"].as_u64() == Some(page)
                && box_["width"].as_f64().is_some_and(|width| width > 0.0)
                && box_["height"].as_f64().is_some_and(|height| height > 0.0)
        }),
        "cached cetz-plot mixed label range should produce visible selection boxes: {boxes:?}",
    );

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
                "pageIndex": position["pageIndex"],
                "pagePoint": {
                    "x": rendered_box["x"].as_f64().unwrap()
                        + rendered_box["width"].as_f64().unwrap() / 2.0,
                    "y": rendered_box["y"].as_f64().unwrap()
                        - rendered_box["height"].as_f64().unwrap() / 2.0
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
    let start_offset = range["start"]["offset"]
        .as_u64()
        .expect("cetz-plot resolved start offset should be numeric")
        as usize;
    let end_offset = range["end"]["offset"]
        .as_u64()
        .expect("cetz-plot resolved end offset should be numeric") as usize;
    assert!(
        label_start <= start_offset
            && start_offset <= label_end
            && label_start <= end_offset
            && end_offset <= label_end,
        "cached cetz-plot output source range should stay inside the mixed legend label: {resolved:?}",
    );
}

#[test]
fn sidecar_maps_cached_lilaq_output_to_mixed_label_positions_and_boxes() {
    let source = "#import \"@preview/lilaq:0.6.0\" as lq\n#set page(width: 300pt, height: 220pt, margin: 14pt)\n#lq.diagram(\n  width: 7cm,\n  height: 4.2cm,\n  title: [中文 Lilaq English Chart],\n  xlabel: [English X 中文 axis],\n  ylabel: [中文 Y English axis],\n  legend: (position: top),\n  xlim: (0, 3),\n  ylim: (0, 9),\n  lq.plot(\n    (0, 1, 2, 3),\n    (0, 1, 4, 9),\n    mark: \"o\",\n    color: blue,\n    label: [中文 Lilaq English series],\n  ),\n)\n";
    let label_start = source
        .find("中文 Lilaq English series")
        .expect("fixture has mixed Lilaq legend label");
    let label_offset = source
        .find("English series")
        .expect("fixture has English text after Chinese in Lilaq label");
    let label_end = label_start + "中文 Lilaq English series".len();

    let pages = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": source }
            ]
        },
        "query": {
            "kind": "compileToSvgPages"
        }
    }));
    assert!(
        pages["pages"]
            .as_array()
            .is_some_and(|pages| !pages.is_empty()),
        "cached Lilaq fixture should render SVG pages: {pages:?}",
    );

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
            "offset": label_offset
        }
    }));
    let position = positions["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .expect("cached Lilaq mixed label source offset should map to a rendered position");
    let page = position["pageIndex"]
        .as_u64()
        .expect("Lilaq position should have a page index");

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
            "startOffset": label_start,
            "endOffset": label_end
        }
    }));
    let rendered_boxes = boxes["boxes"]
        .as_array()
        .expect("cached Lilaq mixed label source range should map to rendered selection boxes");
    let rendered_box = rendered_boxes
        .iter()
        .find(|box_| {
            box_["pageIndex"].as_u64() == Some(page)
                && box_["width"].as_f64().is_some_and(|width| width > 0.0)
                && box_["height"].as_f64().is_some_and(|height| height > 0.0)
        })
        .expect("cached Lilaq mixed label range should produce a visible hit box on its page");

    assert!(
        rendered_boxes.iter().any(|box_| {
            box_["pageIndex"].as_u64() == Some(page)
                && box_["width"].as_f64().is_some_and(|width| width > 0.0)
                && box_["height"].as_f64().is_some_and(|height| height > 0.0)
        }),
        "cached Lilaq mixed label range should produce visible selection boxes: {boxes:?}",
    );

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
                "pageIndex": position["pageIndex"],
                "pagePoint": {
                    "x": rendered_box["x"].as_f64().unwrap()
                        + rendered_box["width"].as_f64().unwrap() / 2.0,
                    "y": rendered_box["y"].as_f64().unwrap()
                        - rendered_box["height"].as_f64().unwrap() / 2.0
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
    let start_offset = range["start"]["offset"]
        .as_u64()
        .expect("Lilaq resolved start offset should be numeric") as usize;
    let end_offset = range["end"]["offset"]
        .as_u64()
        .expect("Lilaq resolved end offset should be numeric") as usize;
    assert!(
        label_start <= start_offset
            && start_offset <= label_end
            && label_start <= end_offset
            && end_offset <= label_end,
        "cached Lilaq output source range should stay inside the mixed legend label: {resolved:?}",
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

#[test]
fn sidecar_renders_real_svg_pages_with_page_metadata() {
    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                { "path": MAIN_FILE, "contents": "#set page(margin: 20pt)\n= Tylina\n\nHello real Typst render.\n" }
            ]
        },
        "query": {
            "kind": "compileToSvgPages"
        }
    }));

    let first_page = rendered["pages"]
        .as_array()
        .and_then(|pages| pages.first())
        .expect("sidecar should return at least one rendered SVG page");

    assert_eq!(first_page["pageIndex"], 0);
    assert!(
        first_page["pageSize"]["width"]
            .as_f64()
            .expect("page width should be numeric")
            > 0.0
    );
    assert!(
        first_page["pageSize"]["height"]
            .as_f64()
            .expect("page height should be numeric")
            > 0.0
    );
    assert!(
        first_page["svg"]
            .as_str()
            .expect("page SVG should be a string")
            .contains("<svg"),
        "sidecar should return real SVG markup: {rendered:?}"
    );
}

#[test]
fn sidecar_compiles_workspace_svg_resources_used_by_image() {
    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                {
                    "path": MAIN_FILE,
                    "contents": "#set page(width: 80pt, height: 80pt, margin: 8pt)\n#image(\"asset.svg\", width: 20pt)\n"
                }
            ],
            "resources": [
                {
                    "path": "/workspace/asset.svg",
                    "contentsBase64": GREEN_SVG_BASE64
                }
            ]
        },
        "query": {
            "kind": "compileToSvgPages"
        }
    }));

    let page_svg = rendered["pages"]
        .as_array()
        .and_then(|pages| pages.first())
        .and_then(|page| page["svg"].as_str())
        .expect("sidecar should compile an SVG resource into a rendered page");

    assert!(
        page_svg.contains("image") || page_svg.contains("data:image/svg"),
        "rendered page should contain the embedded SVG image resource: {rendered:?}",
    );
}

#[test]
fn sidecar_compiles_workspace_data_resources_used_by_read_and_csv() {
    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [
                {
                    "path": MAIN_FILE,
                    "contents": "#set page(width: 240pt, height: 120pt, margin: 10pt)\n#let note = read(\"data.txt\")\n#let rows = csv(\"items.csv\", row-type: dictionary)\n#note\n#rows.at(0).Name: #rows.at(0).Value\n#if rows.len() > 1 [#pagebreak() #rows.at(1).Name: #rows.at(1).Value]\n"
                }
            ],
            "resources": [
                {
                    "path": "/workspace/data.txt",
                    "contentsBase64": encode_resource("数据文件 English note.")
                },
                {
                    "path": "/workspace/items.csv",
                    "contentsBase64": encode_resource("Name,Value\n中文键,English value\n")
                }
            ]
        },
        "query": {
            "kind": "compileToSvgPages"
        }
    }));

    assert_eq!(
        rendered["pages"]
            .as_array()
            .expect("sidecar should compile data resources into pages")
            .len(),
        1,
        "single-row CSV data resource should compile into one page: {rendered:?}",
    );
}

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
fn sidecar_serve_returns_svg_page_patches_against_matching_source_revision() {
    let source = "#set page(width: 220pt, height: 120pt, margin: 10pt)\nFirst page unchanged.\n#pagebreak()\nSecond page before.\n";
    let edited_source = "#set page(width: 220pt, height: 120pt, margin: 10pt)\nFirst page unchanged.\n#pagebreak()\nSecond page after.\n";
    let first = serve_request_with_revision(
        1,
        source,
        0,
        json!({
            "kind": "compileToSvgPagePatch",
            "baseSourceRevision": null
        }),
    );
    let second = serve_request_with_revision(
        2,
        source,
        0,
        json!({
            "kind": "compileToSvgPagePatch",
            "baseSourceRevision": 0
        }),
    );
    let third = serve_request_with_revision(
        3,
        edited_source,
        1,
        json!({
            "kind": "compileToSvgPagePatch",
            "baseSourceRevision": 0
        }),
    );
    let responses = run_sidecar_server(vec![first, second, third]);

    let first_patch = &responses[0]["result"]["patch"];
    assert_eq!(first_patch["full"], true);
    assert_eq!(first_patch["baseSourceRevision"], Value::Null);
    let first_page_count = first_patch["pageOrder"]
        .as_array()
        .expect("first patch should include page order")
        .len();
    assert_eq!(
        first_patch["changedPages"]
            .as_array()
            .expect("first patch should include changed pages")
            .len(),
        first_page_count,
        "initial patch must be self-contained",
    );

    let second_patch = &responses[1]["result"]["patch"];
    assert_eq!(second_patch["full"], false);
    assert_eq!(second_patch["baseSourceRevision"], 0);
    assert_eq!(second_patch["sourceRevision"], 0);
    assert_eq!(
        second_patch["changedPages"]
            .as_array()
            .expect("second patch should include changed pages")
            .len(),
        0,
        "unchanged source should not resend page SVG strings",
    );

    let third_patch = &responses[2]["result"]["patch"];
    let third_changed_count = third_patch["changedPages"]
        .as_array()
        .expect("third patch should include changed pages")
        .len();
    let third_page_count = third_patch["pageOrder"]
        .as_array()
        .expect("third patch should include page order")
        .len();
    assert_eq!(third_patch["full"], false);
    assert_eq!(third_patch["baseSourceRevision"], 0);
    assert_eq!(third_patch["sourceRevision"], 1);
    assert!(
        third_changed_count > 0 && third_changed_count < third_page_count,
        "single-page edit should send only changed page SVG, changed={third_changed_count}, total={third_page_count}",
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

fn assert_caret_height(response: &Value, expected: f64) {
    let height = response["positions"]
        .as_array()
        .and_then(|positions| positions.first())
        .and_then(|position| position["height"].as_f64())
        .expect("sidecar should return a numeric caret height");

    assert!(
        (height - expected).abs() < 0.01,
        "expected sidecar caret height {height}pt to match text size {expected}pt",
    );
}

fn serve_request(id: u64, source: &str, query: Value) -> Value {
    serve_workspace_request(id, vec![(MAIN_FILE, source)], query)
}

fn serve_request_with_revision(
    id: u64,
    source: &str,
    source_revision: usize,
    query: Value,
) -> Value {
    serve_workspace_request_with_revision(id, vec![(MAIN_FILE, source)], source_revision, query)
}

fn serve_workspace_request(id: u64, files: Vec<(&str, &str)>, query: Value) -> Value {
    serve_workspace_request_with_resources(id, files, Vec::new(), query)
}

fn serve_workspace_request_with_revision(
    id: u64,
    files: Vec<(&str, &str)>,
    source_revision: usize,
    query: Value,
) -> Value {
    json!({
        "id": id,
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "sourceRevision": source_revision,
            "files": files
                .into_iter()
                .map(|(path, contents)| json!({ "path": path, "contents": contents }))
                .collect::<Vec<_>>(),
            "resources": []
        },
        "query": query
    })
}

fn serve_workspace_request_with_resources(
    id: u64,
    files: Vec<(&str, &str)>,
    resources: Vec<(&str, &str)>,
    query: Value,
) -> Value {
    json!({
        "id": id,
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": files
                .into_iter()
                .map(|(path, contents)| json!({ "path": path, "contents": contents }))
                .collect::<Vec<_>>(),
            "resources": resources
                .into_iter()
                .map(|(path, contents)| json!({
                    "path": path,
                    "contentsBase64": encode_resource(contents)
                }))
                .collect::<Vec<_>>()
        },
        "query": query
    })
}

fn encode_resource(contents: &str) -> String {
    STANDARD.encode(contents.as_bytes())
}

fn run_sidecar_server(requests: Vec<Value>) -> Vec<Value> {
    let binary = option_env!("CARGO_BIN_EXE_tylina-tinymist")
        .expect("cargo should build the tylina-tinymist sidecar binary for integration tests");
    let mut child = Command::new(binary)
        .arg("--serve")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("sidecar server should start");
    let mut stdin = child
        .stdin
        .take()
        .expect("sidecar stdin should be available");
    let stdout = child
        .stdout
        .take()
        .expect("sidecar stdout should be available");
    let (line_sender, line_receiver) = mpsc::channel();
    thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        loop {
            let mut line = String::new();
            match reader.read_line(&mut line) {
                Ok(0) => break,
                Ok(_) => {
                    if line_sender.send(line).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });
    let mut responses = Vec::new();

    for request in requests {
        writeln!(stdin, "{request}").expect("request line should be written");
        stdin.flush().expect("request line should be flushed");

        let line = match line_receiver.recv_timeout(SIDECAR_RESPONSE_TIMEOUT) {
            Ok(line) => line,
            Err(err) => {
                let _ = child.kill();
                panic!("sidecar server did not respond in time: {err}");
            }
        };
        responses.push(serde_json::from_str(&line).expect("response line should be JSON"));
    }

    drop(stdin);
    let output = child
        .wait_with_output()
        .expect("sidecar server should exit");
    assert!(
        output.status.success(),
        "sidecar server failed\nstderr:\n{}",
        String::from_utf8_lossy(&output.stderr),
    );

    responses
}

fn run_sidecar(request: Value) -> Value {
    let binary = option_env!("CARGO_BIN_EXE_tylina-tinymist")
        .expect("cargo should build the tylina-tinymist sidecar binary for integration tests");
    let mut child = Command::new(binary)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("sidecar should start");

    child
        .stdin
        .as_mut()
        .expect("sidecar stdin should be available")
        .write_all(request.to_string().as_bytes())
        .expect("request should be written");

    let output = child.wait_with_output().expect("sidecar should exit");
    assert!(
        output.status.success(),
        "sidecar failed\nstdout:\n{}\nstderr:\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr),
    );

    serde_json::from_slice(&output.stdout).expect("sidecar stdout should be JSON")
}
