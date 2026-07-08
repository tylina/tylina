use super::*;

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
