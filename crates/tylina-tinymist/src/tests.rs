use std::path::Path;

use super::*;
use typst::{
    layout::{Frame, FrameItem, Point},
    syntax::{FileId, Source},
};

const MAIN_FILE: &str = "/workspace/main.typ";

#[test]
fn derives_bibliography_entries_and_citation_source_from_the_compiled_document() {
    let bibliography = br#"
@article{knuth1984,
  title = {Literate Programming},
  author = {Donald E. Knuth},
  year = {1984}
}

@book{DBLP:books/lib/Knuth86a,
  title = {The TeXbook},
  author = {Donald E. Knuth},
  year = {1986}
}
"#;
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE)
        .with_file(MAIN_FILE, "#bibliography(\"refs.bib\")")
        .with_resource_bytes("/workspace/refs.bib", bibliography.to_vec());
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");

    assert_eq!(
        snapshot
            .bibliography_entries()
            .expect("bibliography query should run"),
        vec![
            BibliographyEntry {
                key: "knuth1984".into(),
                title: Some("Literate Programming".into()),
                citation_source: "@knuth1984".into(),
            },
            BibliographyEntry {
                key: "DBLP:books/lib/Knuth86a".into(),
                title: Some("The TeXbook".into()),
                citation_source: "#cite(label(\"DBLP:books/lib/Knuth86a\"))".into(),
            },
        ]
    );
}

#[test]
fn centers_cjk_caret_vertically_on_the_rendered_text_bounds() {
    let source = "#set page(width: 360pt, height: 220pt, margin: 20pt)\n#set text(size: 24pt)\n中文 English.\n";
    let caret_offset = source.find("文").expect("fixture has CJK text");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
    let positions = snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, caret_offset)
        .expect("CJK caret source offset mapping should run");

    assert_eq!(positions.len(), 1);

    let document = snapshot
        .paged_document()
        .expect("fixture should have a paged document");
    let source = snapshot
        .artifact
        .world()
        .source_by_path(Path::new(MAIN_FILE))
        .expect("fixture source should resolve");
    let visual_center = text_visual_center_for_source_offset(
        &document.pages()[0].frame,
        source.id(),
        &source,
        caret_offset,
        Point::zero(),
    )
    .expect("CJK source offset should have visual text bounds");
    let caret_center = positions[0].y - positions[0].height / 2.0;

    assert!(
        (caret_center - visual_center).abs() <= 0.25,
        "CJK caret should be vertically centered on rendered glyph bounds: caret={caret_center}, visual={visual_center}, position={:?}",
        positions[0],
    );
}

fn text_visual_center_for_source_offset(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_offset: usize,
    origin: Point,
) -> Option<f64> {
    for &(pos, ref item) in frame.items() {
        let item_origin = origin + pos;
        match item {
            FrameItem::Group(group) => {
                if let Some(center) = text_visual_center_for_source_offset(
                    &group.frame,
                    source_id,
                    source,
                    source_offset,
                    item_origin,
                ) {
                    return Some(center);
                }
            }
            FrameItem::Text(text) => {
                for glyph in &text.glyphs {
                    let (span, span_offset) = glyph.span;
                    if span.id() == Some(source_id)
                        && let Some(node) = source.find(span)
                    {
                        let glyph_start = node.range().start + usize::from(span_offset);
                        let glyph_end = glyph_start + glyph.range().len();
                        if source_offset >= glyph_start && source_offset <= glyph_end {
                            let bbox = text.bbox();
                            let top = bbox.min.y.min(bbox.max.y);
                            let bottom = bbox.min.y.max(bbox.max.y);
                            return Some((item_origin.y + (top + bottom) / 2.0).to_pt());
                        }
                    }
                }
            }
            _ => {}
        }
    }

    None
}
