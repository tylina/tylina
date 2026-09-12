use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use crate::{CompilerEnvironment, SourceMappingError, package_registry::TylinaPackageRegistry};
#[cfg(not(target_arch = "wasm32"))]
use std::sync::LazyLock;
#[cfg(not(target_arch = "wasm32"))]
use tinymist_world::{
    args::CompileFontArgs, system::SystemUniverseBuilder, vfs::system::SystemAccessModel,
};
use tinymist_world::{
    font::FontResolverImpl,
    package::RegistryPathMapper,
    vfs::{
        Vfs,
        mock::{MockPathAccess, MockWorkspace},
    },
};
use typst::{Features, diag::FileResult, foundations::Bytes};

#[derive(Debug, Clone, Copy)]
pub struct TylinaCompilerFeat;

impl tinymist_world::CompilerFeat for TylinaCompilerFeat {
    type FontResolver = FontResolverImpl;
    type AccessModel = TylinaPathAccess;
    type Registry = TylinaPackageRegistry;
}

pub(crate) type TylinaUniverse = tinymist_world::CompilerUniverse<TylinaCompilerFeat>;
pub(crate) type WorkspaceFileRequests = Arc<Mutex<BTreeSet<String>>>;

#[derive(Debug, Clone)]
pub struct TylinaPathAccess {
    pub(crate) workspace_root: PathBuf,
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) allow_workspace_disk: bool,
    pub(crate) memory: MockPathAccess,
    pub(crate) packages: Option<MockPathAccess>,
    pub(crate) missing_files: Option<WorkspaceFileRequests>,
}

impl tinymist_world::vfs::PathAccessModel for TylinaPathAccess {
    fn content(&self, src: &Path) -> FileResult<Bytes> {
        let result = self.read_content(src);
        if matches!(&result, Err(typst::diag::FileError::NotFound(_)))
            && src.starts_with(&self.workspace_root)
        {
            if let Some(missing) = &self.missing_files {
                missing
                    .lock()
                    .unwrap()
                    .insert(src.to_string_lossy().into_owned());
            }
        }
        result
    }
}

impl TylinaPathAccess {
    fn read_content(&self, src: &Path) -> FileResult<Bytes> {
        use tinymist_world::vfs::PathAccessModel;
        if let Some(packages) = &self.packages {
            return self.memory.content(src).or_else(|_| packages.content(src));
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            if src.starts_with(&self.workspace_root) {
                return self.memory.content(src).or_else(|err| {
                    if self.allow_workspace_disk {
                        SystemAccessModel.content(src)
                    } else {
                        Err(err)
                    }
                });
            }

            self.memory
                .content(src)
                .or_else(|_| SystemAccessModel.content(src))
        }
        #[cfg(target_arch = "wasm32")]
        self.memory.content(src)
    }
}

pub(crate) fn create_universe(
    workspace: &MockWorkspace,
    main_file: &Path,
    allow_workspace_disk: bool,
    environment: Option<&CompilerEnvironment>,
    missing_files: Option<WorkspaceFileRequests>,
    features: Features,
) -> Result<TylinaUniverse, SourceMappingError> {
    if allow_workspace_disk && (environment.is_some() || cfg!(target_arch = "wasm32")) {
        return Err(SourceMappingError::new(
            "memory compiler cannot access host files",
        ));
    }
    let (registry, fonts) = match environment {
        Some(env) => (env.registry.clone(), env.fonts.clone()),
        None => default_environment()?,
    };
    let resolver = Arc::new(RegistryPathMapper::new(registry.clone()));
    let access_model = TylinaPathAccess {
        workspace_root: workspace.root().to_path_buf(),
        #[cfg(not(target_arch = "wasm32"))]
        allow_workspace_disk,
        memory: workspace.access_model(),
        packages: environment.map(|env| env.packages.access_model()),
        missing_files: missing_files.or_else(|| environment.map(|env| env.missing_files.clone())),
    };

    Ok(TylinaUniverse::new_raw(
        tinymist_world::EntryState::new_rooted(
            workspace.root_path(),
            Some(
                typst::syntax::VirtualPath::virtualize(
                    workspace.root(),
                    &workspace.path(main_file),
                )
                .map_err(|_| SourceMappingError::new("main file is outside the workspace"))?,
            ),
        ),
        features,
        None,
        Vfs::new(resolver, access_model),
        registry,
        fonts,
        None,
    ))
}

pub(crate) trait MemoryWorldChange {
    fn apply_to_universe(&self, universe: &mut TylinaUniverse);
}

impl MemoryWorldChange for tinymist_world::vfs::mock::MockChange {
    fn apply_to_universe(&self, universe: &mut TylinaUniverse) {
        universe.increment_revision(|universe| {
            universe.vfs().notify_fs_changes(self.changeset().clone());
        });
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn default_environment()
-> Result<(Arc<TylinaPackageRegistry>, Arc<FontResolverImpl>), SourceMappingError> {
    static PACKAGE_REGISTRY: LazyLock<Arc<TylinaPackageRegistry>> =
        LazyLock::new(|| Arc::new(TylinaPackageRegistry::default()));

    Ok((Arc::clone(&PACKAGE_REGISTRY), system_font_resolver()?))
}

#[cfg(target_arch = "wasm32")]
fn default_environment()
-> Result<(Arc<TylinaPackageRegistry>, Arc<FontResolverImpl>), SourceMappingError> {
    Err(SourceMappingError::new(
        "WASM compilation requires an explicit font and package environment",
    ))
}

#[cfg(not(target_arch = "wasm32"))]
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
