use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, Mutex, OnceLock},
};

use crate::{
    MemoryWorkspace, SourceMappingError,
    rendered::RenderedSourceCoverage,
    world,
    world::{TylinaCompilerFeat, TylinaUniverse},
};
use tinymist_project::CompiledArtifact;
use tinymist_std::typst::TypstDocument;
use tinymist_world::{
    CompileSignal, CompileSnapshot, ProjectInsId, WorldComputeGraph, mock::MockWorldChangeExt,
    vfs::mock::MockWorkspace,
};
use typst::{
    foundations::Bytes,
    syntax::{FileId, Source},
};

pub struct TinymistSourceMapper;

pub struct TinymistSourceSession {
    workspace: MockWorkspace,
    universe: TylinaUniverse,
    protocol_source_paths: HashMap<std::path::PathBuf, String>,
    latest_success_doc: Option<TypstDocument>,
}

pub struct CompiledMappingSnapshot {
    pub(crate) artifact: CompiledArtifact<TylinaCompilerFeat>,
    pub(crate) protocol_source_paths: HashMap<FileId, String>,
    rendered_source_coverage: Mutex<HashMap<FileId, Arc<OnceLock<Arc<RenderedSourceCoverage>>>>>,
}

impl TinymistSourceMapper {
    pub fn compile(
        workspace: MemoryWorkspace,
    ) -> Result<CompiledMappingSnapshot, SourceMappingError> {
        TinymistSourceSession::new(workspace)?.compile()
    }
}

impl TinymistSourceSession {
    pub fn new(workspace: MemoryWorkspace) -> Result<Self, SourceMappingError> {
        let main_file = workspace.main_file.clone();
        let allow_workspace_disk = workspace.allow_workspace_disk;
        let mut builder = MockWorkspace::builder(workspace.root_path);
        let protocol_source_paths = workspace
            .files
            .iter()
            .map(|file| (file.path.clone(), file.protocol_path.clone()))
            .collect();
        for file in workspace.files {
            builder = builder.file(file.path, file.source);
        }
        for resource in workspace.resources {
            builder = builder.bytes(resource.path, Bytes::new(resource.bytes));
        }

        let mock_workspace = builder.build();
        let universe = world::create_universe(&mock_workspace, &main_file, allow_workspace_disk)?;

        Ok(Self {
            workspace: mock_workspace,
            universe,
            protocol_source_paths,
            latest_success_doc: None,
        })
    }

    pub fn update_file(
        &mut self,
        path: impl AsRef<Path>,
        source: impl Into<String>,
    ) -> Result<(), SourceMappingError> {
        let path = path.as_ref();
        self.workspace
            .update_source(path, source)
            .apply_to_universe(&mut self.universe);
        self.protocol_source_paths
            .insert(path.to_path_buf(), path.to_string_lossy().into_owned());
        Ok(())
    }

    pub fn remove_file(&mut self, path: impl AsRef<Path>) -> Result<(), SourceMappingError> {
        let path = path.as_ref();
        self.workspace
            .remove(path)
            .map_err(|err| SourceMappingError::new(format!("failed to remove source: {err}")))?
            .apply_to_universe(&mut self.universe);
        self.protocol_source_paths.remove(path);
        Ok(())
    }

    pub fn update_resource_bytes(
        &mut self,
        path: impl AsRef<Path>,
        bytes: Vec<u8>,
    ) -> Result<(), SourceMappingError> {
        self.workspace
            .write_bytes(path, Bytes::new(bytes))
            .apply_to_universe(&mut self.universe);
        Ok(())
    }

    pub fn compile(&mut self) -> Result<CompiledMappingSnapshot, SourceMappingError> {
        let graph = WorldComputeGraph::new(CompileSnapshot {
            id: ProjectInsId::PRIMARY,
            signal: CompileSignal {
                by_mem_events: true,
                by_fs_events: false,
                by_entry_update: false,
            },
            world: self.universe.snapshot(),
            success_doc: self.latest_success_doc.clone(),
        });
        let artifact = CompiledArtifact::from_graph(graph.clone(), false);

        if artifact.has_errors() {
            let diagnostics = artifact
                .diagnostics()
                .map(|diag| diag.message.to_string())
                .collect::<Vec<_>>()
                .join("; ");
            return Err(SourceMappingError::new(format!(
                "failed to compile Typst source: {diagnostics}"
            )));
        }

        self.latest_success_doc = artifact.doc.clone();
        let protocol_source_paths = self
            .protocol_source_paths
            .iter()
            .filter_map(|(path, protocol_path)| {
                artifact
                    .world()
                    .source_by_path(path)
                    .ok()
                    .map(|source| (source.id(), protocol_path.clone()))
            })
            .collect();

        Ok(CompiledMappingSnapshot {
            artifact,
            protocol_source_paths,
            rendered_source_coverage: Mutex::new(HashMap::new()),
        })
    }
}

impl CompiledMappingSnapshot {
    pub(crate) fn rendered_source_coverage(
        &self,
        document: &TypstDocument,
        source: &Source,
    ) -> Arc<RenderedSourceCoverage> {
        let source_id = source.id();
        let coverage = self
            .rendered_source_coverage
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .entry(source_id)
            .or_insert_with(|| Arc::new(OnceLock::new()))
            .clone();
        coverage
            .get_or_init(|| Arc::new(RenderedSourceCoverage::new(document, source)))
            .clone()
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;

    const MAIN_FILE: &str = "/workspace/main.typ";

    #[test]
    fn reuses_rendered_source_coverage_within_one_compiled_snapshot() {
        let snapshot = TinymistSourceMapper::compile(
            MemoryWorkspace::new("/workspace", MAIN_FILE)
                .with_file(MAIN_FILE, "= Heading\n\nBody.\n"),
        )
        .expect("fixture should compile");
        let document = snapshot
            .artifact
            .success_doc()
            .expect("fixture should have a document");
        let source = snapshot
            .artifact
            .world()
            .source_by_path(Path::new(MAIN_FILE))
            .expect("fixture source should resolve");

        let first = snapshot.rendered_source_coverage(&document, &source);
        let second = snapshot.rendered_source_coverage(&document, &source);

        assert!(Arc::ptr_eq(&first, &second));
    }

    #[test]
    fn starts_a_fresh_rendered_source_coverage_cache_after_compile() {
        let mut session = TinymistSourceSession::new(
            MemoryWorkspace::new("/workspace", MAIN_FILE)
                .with_file(MAIN_FILE, "= First\n\nBody.\n"),
        )
        .expect("fixture session should initialize");
        let first_snapshot = session.compile().expect("first fixture should compile");
        let first_document = first_snapshot
            .artifact
            .success_doc()
            .expect("first fixture should have a document");
        let first_source = first_snapshot
            .artifact
            .world()
            .source_by_path(Path::new(MAIN_FILE))
            .expect("first fixture source should resolve");
        let first = first_snapshot.rendered_source_coverage(&first_document, &first_source);

        session
            .update_file(MAIN_FILE, "= Second\n\nChanged body.\n")
            .expect("fixture should update");
        let second_snapshot = session.compile().expect("second fixture should compile");
        let second_document = second_snapshot
            .artifact
            .success_doc()
            .expect("second fixture should have a document");
        let second_source = second_snapshot
            .artifact
            .world()
            .source_by_path(Path::new(MAIN_FILE))
            .expect("second fixture source should resolve");
        let second = second_snapshot.rendered_source_coverage(&second_document, &second_source);

        assert!(!Arc::ptr_eq(&first, &second));
    }
}
