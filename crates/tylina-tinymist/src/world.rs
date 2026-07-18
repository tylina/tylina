use std::{
    path::{Path, PathBuf},
    sync::{Arc, LazyLock},
};

use crate::{SourceMappingError, package_registry::TylinaPackageRegistry};
use tinymist_world::{
    args::CompileFontArgs,
    font::FontResolverImpl,
    mock::MockWorkspaceWorldExt,
    package::RegistryPathMapper,
    system::SystemUniverseBuilder,
    vfs::{
        Vfs,
        mock::{MockPathAccess, MockWorkspace},
        system::SystemAccessModel,
    },
};
use typst::{diag::FileResult, foundations::Bytes};

#[derive(Debug, Clone, Copy)]
pub struct TylinaCompilerFeat;

impl tinymist_world::CompilerFeat for TylinaCompilerFeat {
    type FontResolver = FontResolverImpl;
    type AccessModel = TylinaPathAccess;
    type Registry = TylinaPackageRegistry;
}

pub(crate) type TylinaUniverse = tinymist_world::CompilerUniverse<TylinaCompilerFeat>;

#[derive(Debug, Clone)]
pub struct TylinaPathAccess {
    pub(crate) workspace_root: PathBuf,
    pub(crate) allow_workspace_disk: bool,
    pub(crate) memory: MockPathAccess,
    pub(crate) system: SystemAccessModel,
}

impl tinymist_world::vfs::PathAccessModel for TylinaPathAccess {
    fn content(&self, src: &Path) -> FileResult<Bytes> {
        if src.starts_with(&self.workspace_root) {
            return self.memory.content(src).or_else(|err| {
                if self.allow_workspace_disk {
                    self.system.content(src)
                } else {
                    Err(err)
                }
            });
        }

        self.memory
            .content(src)
            .or_else(|_| self.system.content(src))
    }
}

pub(crate) fn create_universe(
    workspace: &MockWorkspace,
    main_file: &Path,
    allow_workspace_disk: bool,
) -> Result<TylinaUniverse, SourceMappingError> {
    let registry = package_registry();
    let resolver = Arc::new(RegistryPathMapper::new(registry.clone()));
    let access_model = TylinaPathAccess {
        workspace_root: workspace.root().to_path_buf(),
        allow_workspace_disk,
        memory: workspace.access_model(),
        system: SystemAccessModel,
    };

    Ok(TylinaUniverse::new_raw(
        workspace
            .entry_state(main_file)
            .map_err(|err| SourceMappingError::new(format!("failed to build entry: {err}")))?,
        typst::Features::default(),
        None,
        Vfs::new(resolver, access_model),
        registry,
        system_font_resolver()?,
        None,
    ))
}

fn package_registry() -> Arc<TylinaPackageRegistry> {
    static PACKAGE_REGISTRY: LazyLock<Arc<TylinaPackageRegistry>> =
        LazyLock::new(|| Arc::new(TylinaPackageRegistry::default()));

    Arc::clone(&PACKAGE_REGISTRY)
}

pub(crate) fn system_font_resolver() -> Result<Arc<FontResolverImpl>, SourceMappingError> {
    static FONT_RESOLVER: LazyLock<Result<Arc<FontResolverImpl>, String>> = LazyLock::new(|| {
        SystemUniverseBuilder::resolve_fonts(CompileFontArgs::default())
            .map(Arc::new)
            .map_err(|err| err.to_string())
    });

    FONT_RESOLVER
        .as_ref()
        .map(Arc::clone)
        .map_err(|err| SourceMappingError::new(format!("failed to resolve system fonts: {err}")))
}
