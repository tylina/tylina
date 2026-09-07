use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct MemoryWorkspace {
    pub(crate) environment: Option<crate::CompilerEnvironment>,
    pub(crate) missing_files: Option<crate::world::WorkspaceFileRequests>,
    pub(crate) root_path: PathBuf,
    pub(crate) main_file: PathBuf,
    pub(crate) allow_workspace_disk: bool,
    pub(crate) files: Vec<MemoryFile>,
    pub(crate) resources: Vec<MemoryResource>,
}

#[derive(Debug, Clone)]
pub(crate) struct MemoryFile {
    pub(crate) path: PathBuf,
    pub(crate) protocol_path: String,
    pub(crate) source: String,
}

#[derive(Debug, Clone)]
pub(crate) struct MemoryResource {
    pub(crate) path: PathBuf,
    pub(crate) bytes: Vec<u8>,
}

impl MemoryWorkspace {
    pub fn new(root_path: impl AsRef<Path>, main_file: impl AsRef<Path>) -> Self {
        Self {
            environment: None,
            missing_files: None,
            root_path: root_path.as_ref().to_path_buf(),
            main_file: main_file.as_ref().to_path_buf(),
            allow_workspace_disk: false,
            files: Vec::new(),
            resources: Vec::new(),
        }
    }

    pub fn with_environment(mut self, environment: crate::CompilerEnvironment) -> Self {
        self.environment = Some(environment);
        self
    }

    pub fn with_workspace_disk_access(mut self) -> Self {
        self.allow_workspace_disk = true;
        self
    }

    pub fn with_file(mut self, path: impl AsRef<Path>, source: impl Into<String>) -> Self {
        let path = path.as_ref();
        self.files.push(MemoryFile {
            path: path.to_path_buf(),
            protocol_path: path.to_string_lossy().into_owned(),
            source: source.into(),
        });
        self
    }

    pub fn with_resource_bytes(mut self, path: impl AsRef<Path>, bytes: Vec<u8>) -> Self {
        self.resources.push(MemoryResource {
            path: path.as_ref().to_path_buf(),
            bytes,
        });
        self
    }
}
