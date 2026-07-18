use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct MemoryWorkspace {
    pub(crate) root_path: PathBuf,
    pub(crate) main_file: PathBuf,
    pub(crate) allow_workspace_disk: bool,
    pub(crate) files: Vec<MemoryFile>,
    pub(crate) resources: Vec<MemoryResource>,
}

#[derive(Debug, Clone)]
pub(crate) struct MemoryFile {
    pub(crate) path: PathBuf,
    pub(crate) source: String,
}

#[derive(Debug, Clone)]
pub(crate) struct MemoryResource {
    pub(crate) path: PathBuf,
    pub(crate) bytes: Vec<u8>,
}

impl MemoryWorkspace {
    pub fn new(root_path: impl Into<PathBuf>, main_file: impl Into<PathBuf>) -> Self {
        Self {
            root_path: root_path.into(),
            main_file: main_file.into(),
            allow_workspace_disk: false,
            files: Vec::new(),
            resources: Vec::new(),
        }
    }

    pub fn with_workspace_disk_access(mut self) -> Self {
        self.allow_workspace_disk = true;
        self
    }

    pub fn with_file(mut self, path: impl Into<PathBuf>, source: impl Into<String>) -> Self {
        self.files.push(MemoryFile {
            path: path.into(),
            source: source.into(),
        });
        self
    }

    pub fn with_resource_bytes(mut self, path: impl Into<PathBuf>, bytes: Vec<u8>) -> Self {
        self.resources.push(MemoryResource {
            path: path.into(),
            bytes,
        });
        self
    }
}
