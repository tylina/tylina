use std::path::Path;

use crate::{
    MemoryWorkspace, SourceMappingError, world,
    world::{TylinaCompilerFeat, TylinaUniverse},
};
use tinymist_project::CompiledArtifact;
use tinymist_std::typst::TypstDocument;
use tinymist_world::{
    CompileSignal, CompileSnapshot, ProjectInsId, WorldComputeGraph, mock::MockWorldChangeExt,
    vfs::mock::MockWorkspace,
};
use typst::foundations::Bytes;

pub struct TinymistSourceMapper;

pub struct TinymistSourceSession {
    workspace: MockWorkspace,
    universe: TylinaUniverse,
    latest_success_doc: Option<TypstDocument>,
}

pub struct CompiledMappingSnapshot {
    pub(crate) artifact: CompiledArtifact<TylinaCompilerFeat>,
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
            latest_success_doc: None,
        })
    }

    pub fn update_file(
        &mut self,
        path: impl AsRef<Path>,
        source: impl Into<String>,
    ) -> Result<(), SourceMappingError> {
        self.workspace
            .update_source(path, source)
            .apply_to_universe(&mut self.universe);
        Ok(())
    }

    pub fn remove_file(&mut self, path: impl AsRef<Path>) -> Result<(), SourceMappingError> {
        self.workspace
            .remove(path)
            .map_err(|err| SourceMappingError::new(format!("failed to remove source: {err}")))?
            .apply_to_universe(&mut self.universe);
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

        Ok(CompiledMappingSnapshot { artifact })
    }
}
