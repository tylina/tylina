use serde::Serialize;
use typst::{layout::Frame, visualize::Paint};
use typst_layout::Page;
use typst_svg::SvgOptions;

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PresentationPageBackground {
    Solid { color: String },
    Svg { svg: String },
}

impl PresentationPageBackground {
    pub(super) fn encoded_len(&self) -> usize {
        match self {
            Self::Solid { .. } => 0,
            Self::Svg { svg } => svg.len(),
        }
    }
}

pub(super) fn extract_page_background(
    page: &Page,
    options: &SvgOptions,
) -> Option<PresentationPageBackground> {
    let paint = page.fill_or_white()?;
    if let Paint::Solid(color) = &paint {
        let color = color.to_hex().to_string();
        if color.len() == 7 {
            return Some(PresentationPageBackground::Solid { color });
        }
    }

    let mut background_page = page.clone();
    background_page.frame = Frame::new(page.frame.size(), page.frame.kind());
    Some(PresentationPageBackground::Svg {
        svg: typst_svg::svg(&background_page, options),
    })
}
