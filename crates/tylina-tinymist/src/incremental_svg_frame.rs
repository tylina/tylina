use base64::{Engine as _, engine::general_purpose::STANDARD};

use crate::sidecar_protocol::{IncrementalSvgFrame, IncrementalSvgFrameKind};

const DIFF_V1_PREFIX: &[u8] = b"diff-v1,";
const NEW_PREFIX: &[u8] = b"new,";

pub(crate) fn create_full_current_frame_from_delta(delta_frame: Vec<u8>) -> Vec<u8> {
    delta_frame
        .strip_prefix(DIFF_V1_PREFIX)
        .map(|payload| [NEW_PREFIX, payload].concat())
        .unwrap_or(delta_frame)
}

pub(crate) fn create_incremental_svg_frame(
    source_revision: usize,
    page_count: usize,
    frame: Vec<u8>,
) -> IncrementalSvgFrame {
    let frame_kind = if frame.starts_with(NEW_PREFIX) {
        IncrementalSvgFrameKind::New
    } else {
        IncrementalSvgFrameKind::DiffV1
    };
    let byte_length = frame.len();

    IncrementalSvgFrame {
        source_revision,
        page_count,
        frame_kind,
        byte_length,
        frame_base64: STANDARD.encode(frame),
        probed_document_target: None,
    }
}
