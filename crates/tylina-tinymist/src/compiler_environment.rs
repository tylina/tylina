use crate::{
    SourceMappingError, TylinaPackageRegistry,
    compiler_fonts::{CompilerFonts, FontAssetMetadata},
    memory_package_registry::MemoryPackageRegistry,
};
use std::{
    collections::BTreeSet,
    path::{Component, Path},
    str::FromStr,
    sync::{Arc, Mutex},
};
use tinymist_world::{
    font::{FontResolverImpl, memory::MemoryFontSearcher},
    vfs::mock::MockWorkspace,
};
use typst::{foundations::Bytes, syntax::package::PackageSpec};

/// Explicit fonts and package bytes for a compiler with no host filesystem access.
#[derive(Clone)]
pub struct CompilerEnvironment {
    pub(crate) fonts: Arc<FontResolverImpl>,
    font_assets: CompilerFonts,
    pub(crate) registry: Arc<TylinaPackageRegistry>,
    pub(crate) packages: MockWorkspace,
    pub(crate) missing_files: Arc<Mutex<BTreeSet<String>>>,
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
            font_assets: CompilerFonts::default(),
            registry: Arc::new(TylinaPackageRegistry::memory()),
            packages: MockWorkspace::new("/tylina-packages"),
            missing_files: Arc::default(),
        }
    }
}

impl CompilerEnvironment {
    pub fn add_font(&mut self, bytes: Vec<u8>) -> Result<(), SourceMappingError> {
        self.font_assets.import(bytes)?;
        self.fonts = self.font_assets.resolver();
        Ok(())
    }

    pub fn register_font_catalog(
        &mut self,
        catalog: Vec<FontAssetMetadata>,
    ) -> Result<(), SourceMappingError> {
        self.font_assets.register(catalog)?;
        self.fonts = self.font_assets.resolver();
        Ok(())
    }

    pub fn install_font(&mut self, id: &str, bytes: Vec<u8>) -> Result<(), SourceMappingError> {
        self.font_assets.install(id, bytes)?;
        self.fonts = self.font_assets.resolver();
        Ok(())
    }

    pub fn take_missing_files(&self) -> Vec<String> {
        std::mem::take(&mut *self.missing_files.lock().unwrap())
            .into_iter()
            .collect()
    }

    pub fn take_missing_fonts(&self) -> Vec<String> {
        self.font_assets.take_missing()
    }

    pub fn take_missing_packages(&self) -> Vec<PackageSpec> {
        self.registry.memory.take_missing()
    }

    /// Forget failed dependency queries while retaining verified fonts and packages.
    /// Fresh font slots allow the next source snapshot to discover its own needs.
    pub fn reset_asset_queries(&mut self) {
        self.take_missing_files();
        self.take_missing_fonts();
        self.take_missing_packages();
        self.fonts = self.font_assets.resolver();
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
        validate_package_files(&files)?;
        for (path, bytes) in files {
            self.packages
                .write_bytes(root.join(path), Bytes::new(bytes));
        }
        self.registry.memory.install(spec);
        Ok(())
    }
}

pub(crate) fn validate_package_files(
    files: &[(String, Vec<u8>)],
) -> Result<(), SourceMappingError> {
    let mut paths = std::collections::HashSet::new();
    for (path, _) in files {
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
    Ok(())
}
