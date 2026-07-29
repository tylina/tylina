use super::*;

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
fn sidecar_renders_a_bounded_png_page_overview() {
    let rendered = run_sidecar(json!({
        "workspace": {
            "rootPath": "/workspace",
            "mainFilePath": MAIN_FILE,
            "files": [{
                "path": MAIN_FILE,
                "contents": "#set page(width: 144pt, height: 72pt, margin: 8pt)\nFirst.\n#pagebreak()\nSecond.\n#pagebreak()\nThird.\n"
            }]
        },
        "query": {
            "kind": "renderPngOverview",
            "startPageIndex": 1,
            "pageCount": 8,
            "ppi": 48
        }
    }));

    let overview = &rendered["pngOverview"];
    assert_eq!(overview["totalPageCount"], 3);
    let pages = overview["pages"]
        .as_array()
        .expect("sidecar should return overview pages");
    assert_eq!(pages.len(), 2);
    assert_eq!(pages[0]["pageIndex"], 1);
    assert_eq!(pages[1]["pageIndex"], 2);
    for page in pages {
        assert_eq!(page["ppi"].as_f64(), Some(48.0));
        let png = STANDARD
            .decode(
                page["pngBase64"]
                    .as_str()
                    .expect("overview page should include base64 PNG"),
            )
            .expect("overview image should be valid base64");
        assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
    }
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
