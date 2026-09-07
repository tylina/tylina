use std::error::Error;

use crate::MemoryWorkspace;
use base64::{Engine as _, engine::general_purpose::STANDARD};

use super::sidecar_protocol::WorkspaceInput;

pub(super) fn create_memory_workspace(
    workspace: WorkspaceInput,
) -> Result<MemoryWorkspace, Box<dyn Error>> {
    let allow_workspace_disk = workspace.allow_workspace_disk;
    if allow_workspace_disk && workspace.resolve_workspace_files {
        return Err("host file resolution cannot be combined with compiler disk access".into());
    }
    let mut memory_workspace = MemoryWorkspace::new(workspace.root_path, workspace.main_file_path);
    memory_workspace.missing_files = workspace.missing_files;
    if let Some(environment) = workspace.environment {
        memory_workspace = memory_workspace.with_environment(environment);
    }
    if allow_workspace_disk {
        memory_workspace = memory_workspace.with_workspace_disk_access();
    }
    for file in workspace.files {
        memory_workspace = memory_workspace.with_file(file.path, file.contents);
    }
    for resource in workspace.resources {
        memory_workspace = memory_workspace.with_resource_bytes(
            resource.path,
            decode_resource_bytes(&resource.contents_base64)?,
        );
    }

    Ok(memory_workspace)
}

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
