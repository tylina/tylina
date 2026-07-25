use std::error::Error;

use base64::{Engine as _, engine::general_purpose::STANDARD};

use super::sidecar_protocol::WorkspaceInput;

pub(super) fn decode_resource_bytes(contents_base64: &str) -> Result<Vec<u8>, Box<dyn Error>> {
    STANDARD
        .decode(contents_base64)
        .map_err(|err| format!("failed to decode workspace resource as base64: {err}").into())
}

pub(super) fn workspace_source<'a>(
    workspace: &'a WorkspaceInput,
    file_path: &str,
) -> Result<&'a str, Box<dyn Error>> {
    workspace
        .files
        .iter()
        .find(|file| file.path == file_path)
        .map(|file| file.contents.as_str())
        .ok_or_else(|| format!("source file is not in workspace: {file_path}").into())
}
