use crate::{
    SourceMappingError, TylinaPackageRegistry, memory_package_registry::MemoryPackageRegistry,
};
use std::{
    path::{Component, Path},
    str::FromStr,
    sync::Arc,
};
use tinymist_world::{
    font::{FontResolverImpl, FontSlot, memory::MemoryFontSearcher},
    vfs::mock::MockWorkspace,
};
use typst::{foundations::Bytes, syntax::package::PackageSpec};

/// Explicit fonts and package bytes for a compiler with no host filesystem access.
#[derive(Clone)]
pub struct CompilerEnvironment {
    pub(crate) fonts: Arc<FontResolverImpl>,
    font_faces: Vec<(typst::text::FontInfo, FontSlot)>,
    pub(crate) registry: Arc<TylinaPackageRegistry>,
    pub(crate) packages: MockWorkspace,
}

impl std::fmt::Debug for CompilerEnvironment {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CompilerEnvironment")
            .finish_non_exhaustive()
    }
}

impl Default for CompilerEnvironment {
    fn default() -> Self {
        Self {
            fonts: Arc::new(MemoryFontSearcher::new().build()),
            font_faces: Vec::new(),
            registry: Arc::new(TylinaPackageRegistry::memory()),
            packages: MockWorkspace::new("/tylina-packages"),
        }
    }
}

impl CompilerEnvironment {
    pub fn add_font(&mut self, bytes: Vec<u8>) -> Result<(), SourceMappingError> {
        let mut searcher = MemoryFontSearcher::new();
        searcher.add_memory_font(Bytes::new(bytes));
        if searcher.fonts.is_empty() {
            return Err(SourceMappingError::new(
                "font contains no supported font faces",
            ));
        }
        self.font_faces.extend(searcher.fonts);
        let mut fonts = MemoryFontSearcher::new();
        fonts.extend(self.font_faces.clone());
        self.fonts = Arc::new(fonts.build());
        Ok(())
    }

    pub fn take_missing_packages(&self) -> Vec<PackageSpec> {
        self.registry.memory.take_missing()
    }

    /// Publish a package only after all its files have been validated and received.
    pub fn install_package(
        &self,
        spec: &str,
        files: Vec<(String, Vec<u8>)>,
    ) -> Result<(), SourceMappingError> {
        let spec =
            PackageSpec::from_str(spec).map_err(|err| SourceMappingError::new(err.to_string()))?;
        let root = MemoryPackageRegistry::root(&spec);
        let mut paths = std::collections::HashSet::new();
        for (path, _) in &files {
            if path.is_empty()
                || Path::new(path)
                    .components()
                    .any(|part| !matches!(part, Component::Normal(_)))
            {
                return Err(SourceMappingError::new(
                    "package file path must be relative and contained",
                ));
            }
            if !paths.insert(Path::new(path).to_path_buf()) {
                return Err(SourceMappingError::new("duplicate package file path"));
            }
        }
        if !paths.contains(Path::new("typst.toml")) {
            return Err(SourceMappingError::new("package is missing typst.toml"));
        }
        for (path, bytes) in files {
            self.packages
                .write_bytes(root.join(path), Bytes::new(bytes));
        }
        self.registry.memory.install(spec);
        Ok(())
    }
}
