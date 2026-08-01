use crate::{PageSize, SourceMappingError};

const MAX_PNG_DIMENSION: u32 = 16_384;
const MAX_PNG_PIXELS: u64 = 16_000_000;

pub(super) fn png_dimensions(
    page_size: PageSize,
    ppi: f64,
) -> Result<(u32, u32), SourceMappingError> {
    let pixel_per_pt = (ppi / 72.0) as f32;
    let pixel_width = (pixel_per_pt * page_size.width as f32).round().max(1.0) as u32;
    let pixel_height = (pixel_per_pt * page_size.height as f32).round().max(1.0) as u32;
    if pixel_width > MAX_PNG_DIMENSION || pixel_height > MAX_PNG_DIMENSION {
        return Err(SourceMappingError::new(format!(
            "PNG render size {pixel_width}x{pixel_height} exceeds the {MAX_PNG_DIMENSION} pixel dimension limit"
        )));
    }
    let pixel_count = u64::from(pixel_width) * u64::from(pixel_height);
    if pixel_count > MAX_PNG_PIXELS {
        return Err(SourceMappingError::new(format!(
            "PNG render size {pixel_width}x{pixel_height} exceeds the {MAX_PNG_PIXELS} pixel limit"
        )));
    }
    Ok((pixel_width, pixel_height))
}
