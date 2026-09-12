use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
};

use crate::{
    MemoryWorkspace, SourceMappingError, WorkspaceDiagnostic, WorkspaceDiagnosticPosition,
    WorkspaceDiagnosticRange, WorkspaceDiagnosticSeverity, WorkspaceValidation,
    rendered::{
        RenderedSourceCoverage, SemanticContentFingerprint, SemanticSourceIndex,
        TaggedDocumentIndex, traced_content_fingerprints_for_source_range,
    },
    source::normalize_source_range,
    world,
    world::{MemoryWorldChange, TylinaCompilerFeat, TylinaUniverse},
};
use tinymist_project::CompiledArtifact;
use tinymist_std::typst::TypstDocument;
use tinymist_world::{
    CompileSignal, CompileSnapshot, ProjectInsId, WorldComputeGraph, vfs::mock::MockWorkspace,
};
use typst::{
    Features, World, WorldExt,
    diag::Severity,
    foundations::Bytes,
    syntax::{DiagSpan, FileId, Source},
};

const MAX_WORKSPACE_DIAGNOSTICS: usize = 512;
const MAX_DIAGNOSTIC_MESSAGE_BYTES: usize = 16 * 1024;
const MAX_DIAGNOSTIC_HINT_BYTES: usize = 4 * 1024;
const MAX_DIAGNOSTIC_HINTS: usize = 16;
const MAX_COMPILATION_ERROR_BYTES: usize = 32 * 1024;
const MAX_COMPILATION_ERROR_MESSAGES: usize = 32;

pub struct TinymistSourceMapper;

pub struct TinymistSourceSession {
    workspace: MockWorkspace,
    universe: TylinaUniverse,
    workspace_root: PathBuf,
    main_file: PathBuf,
    allow_workspace_disk: bool,
    environment: Option<crate::CompilerEnvironment>,
    missing_files: Option<crate::world::WorkspaceFileRequests>,
    protocol_source_paths: HashMap<std::path::PathBuf, String>,
    latest_success_doc: Option<TypstDocument>,
}

pub struct CompiledMappingSnapshot {
    pub(crate) artifact: CompiledArtifact<TylinaCompilerFeat>,
    pub(crate) protocol_source_paths: HashMap<FileId, String>,
    rendered_source_coverage: Mutex<HashMap<FileId, Arc<OnceLock<Arc<RenderedSourceCoverage>>>>>,
    rendered_page_source_coverage:
        Mutex<HashMap<(FileId, usize), Arc<OnceLock<Arc<RenderedSourceCoverage>>>>>,
    semantic_content_fingerprints:
        Mutex<HashMap<(FileId, usize, usize), Vec<SemanticContentFingerprint>>>,
    pub(crate) semantic_table_fingerprints:
        Mutex<HashMap<(FileId, usize, usize), Vec<SemanticContentFingerprint>>>,
    semantic_source_indexes: Mutex<HashMap<FileId, Arc<OnceLock<Arc<SemanticSourceIndex>>>>>,
    tagged_document_index: OnceLock<Arc<TaggedDocumentIndex>>,
}

impl TinymistSourceMapper {
    pub fn compile(
        workspace: MemoryWorkspace,
    ) -> Result<CompiledMappingSnapshot, SourceMappingError> {
        TinymistSourceSession::new(workspace)?.compile()
    }

    pub fn validate(workspace: MemoryWorkspace) -> Result<WorkspaceValidation, SourceMappingError> {
        let mut session = TinymistSourceSession::new(workspace)?;
        Ok(session.compile_with_validation().0)
    }
}

impl TinymistSourceSession {
    pub fn new(workspace: MemoryWorkspace) -> Result<Self, SourceMappingError> {
        Self::new_with_features(workspace, Features::default())
    }

    pub(crate) fn new_with_features(
        workspace: MemoryWorkspace,
        features: Features,
    ) -> Result<Self, SourceMappingError> {
        let workspace_root = workspace.root_path.clone();
        let main_file = workspace.main_file.clone();
        let allow_workspace_disk = workspace.allow_workspace_disk;
        let environment = workspace.environment.clone();
        let missing_files = workspace.missing_files.clone();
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
        let universe = world::create_universe(
            &mock_workspace,
            &main_file,
            allow_workspace_disk,
            environment.as_ref(),
            missing_files.clone(),
            features,
        )?;

        Ok(Self {
            workspace: mock_workspace,
            universe,
            workspace_root,
            main_file,
            allow_workspace_disk,
            environment,
            missing_files,
            protocol_source_paths,
            latest_success_doc: None,
        })
    }

    pub(crate) fn set_features(&mut self, features: Features) -> Result<(), SourceMappingError> {
        self.universe = world::create_universe(
            &self.workspace,
            &self.main_file,
            self.allow_workspace_disk,
            self.environment.as_ref(),
            self.missing_files.clone(),
            features,
        )?;
        Ok(())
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
        let (validation, snapshot) = self.compile_with_validation();
        snapshot.ok_or_else(|| {
            SourceMappingError::new(
                validation
                    .error
                    .unwrap_or_else(|| "failed to compile Typst source".to_owned()),
            )
        })
    }

    pub fn compile_with_validation(
        &mut self,
    ) -> (WorkspaceValidation, Option<CompiledMappingSnapshot>) {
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
        let validation =
            workspace_validation(&artifact, &protocol_source_paths, &self.workspace_root);

        if !validation.valid {
            return (validation, None);
        }

        self.latest_success_doc = artifact.doc.clone();

        (
            validation,
            Some(CompiledMappingSnapshot {
                artifact,
                protocol_source_paths,
                rendered_source_coverage: Mutex::new(HashMap::new()),
                rendered_page_source_coverage: Mutex::new(HashMap::new()),
                semantic_content_fingerprints: Mutex::new(HashMap::new()),
                semantic_table_fingerprints: Mutex::new(HashMap::new()),
                semantic_source_indexes: Mutex::new(HashMap::new()),
                tagged_document_index: OnceLock::new(),
            }),
        )
    }
}

fn workspace_validation(
    artifact: &CompiledArtifact<TylinaCompilerFeat>,
    protocol_source_paths: &HashMap<FileId, String>,
    workspace_root: &Path,
) -> WorkspaceValidation {
    let diagnostic_count = artifact.diagnostics().count();
    let diagnostics = artifact
        .diagnostics()
        .take(MAX_WORKSPACE_DIAGNOSTICS)
        .map(|diagnostic| WorkspaceDiagnostic {
            severity: match diagnostic.severity {
                Severity::Error => WorkspaceDiagnosticSeverity::Error,
                Severity::Warning => WorkspaceDiagnosticSeverity::Warning,
            },
            message: bounded_text(&diagnostic.message, MAX_DIAGNOSTIC_MESSAGE_BYTES),
            hints: diagnostic
                .hints
                .iter()
                .take(MAX_DIAGNOSTIC_HINTS)
                .map(|hint| bounded_text(&hint.v, MAX_DIAGNOSTIC_HINT_BYTES))
                .collect(),
            range: std::iter::once(diagnostic.span)
                .chain(
                    diagnostic
                        .trace
                        .iter()
                        .map(|trace| DiagSpan::from(trace.span)),
                )
                .find_map(|span| {
                    diagnostic_range(artifact, protocol_source_paths, workspace_root, span)
                }),
        })
        .collect();
    let valid = !artifact.has_errors();
    let diagnostics_truncated = diagnostic_count > MAX_WORKSPACE_DIAGNOSTICS
        || artifact
            .diagnostics()
            .take(MAX_WORKSPACE_DIAGNOSTICS)
            .any(|diagnostic| {
                diagnostic.message.len() > MAX_DIAGNOSTIC_MESSAGE_BYTES
                    || diagnostic.hints.len() > MAX_DIAGNOSTIC_HINTS
                    || diagnostic
                        .hints
                        .iter()
                        .any(|hint| hint.v.len() > MAX_DIAGNOSTIC_HINT_BYTES)
            });

    WorkspaceValidation {
        valid,
        error: (!valid).then(|| compilation_error(artifact)),
        diagnostics,
        diagnostic_count: (diagnostic_count > 0).then_some(diagnostic_count),
        diagnostics_truncated: diagnostics_truncated.then_some(true),
    }
}

fn diagnostic_range(
    artifact: &CompiledArtifact<TylinaCompilerFeat>,
    protocol_source_paths: &HashMap<FileId, String>,
    workspace_root: &Path,
    span: DiagSpan,
) -> Option<WorkspaceDiagnosticRange> {
    let file_id = span.id()?;
    let source = artifact.world().source(file_id).ok()?;
    let range = artifact.world().range(span)?;
    let file_path = match protocol_source_paths.get(&file_id) {
        Some(path) => path.clone(),
        None => {
            let path = artifact.world().path_for_id(file_id).ok()?.to_err().ok()?;
            if !path.starts_with(workspace_root) {
                return None;
            }
            path.to_string_lossy().into_owned()
        }
    };

    Some(WorkspaceDiagnosticRange {
        file_path,
        start: diagnostic_position(&source, range.start)?,
        end: diagnostic_position(&source, range.end)?,
    })
}

fn diagnostic_position(source: &Source, byte_offset: usize) -> Option<WorkspaceDiagnosticPosition> {
    let lines = source.lines();
    let line = lines.byte_to_line(byte_offset)?;
    let line_start = lines.line_to_byte(line)?;
    let line_utf16_offset = lines.byte_to_utf16(line_start)?;
    let offset = lines.byte_to_utf16(byte_offset)?;
    Some(WorkspaceDiagnosticPosition {
        offset,
        line,
        column: offset.saturating_sub(line_utf16_offset),
    })
}

fn compilation_error(artifact: &CompiledArtifact<TylinaCompilerFeat>) -> String {
    let messages = artifact
        .diagnostics()
        .filter(|diagnostic| diagnostic.severity == Severity::Error)
        .take(MAX_COMPILATION_ERROR_MESSAGES)
        .map(|diagnostic| bounded_text(&diagnostic.message, MAX_DIAGNOSTIC_MESSAGE_BYTES))
        .collect::<Vec<_>>()
        .join("; ");
    bounded_text(
        &format!("failed to compile Typst source: {messages}"),
        MAX_COMPILATION_ERROR_BYTES,
    )
}

fn bounded_text(value: &str, max_bytes: usize) -> String {
    if value.len() <= max_bytes {
        return value.to_owned();
    }
    let suffix = "…";
    let mut end = max_bytes.saturating_sub(suffix.len());
    while end > 0 && !value.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}{suffix}", &value[..end])
}

impl CompiledMappingSnapshot {
    pub(crate) fn tagged_document_index(
        &self,
        document: &TypstDocument,
    ) -> Arc<TaggedDocumentIndex> {
        self.tagged_document_index
            .get_or_init(|| Arc::new(TaggedDocumentIndex::new(document)))
            .clone()
    }

    pub(crate) fn tagged_paged_document_index(
        &self,
        document: &typst_layout::PagedDocument,
    ) -> Arc<TaggedDocumentIndex> {
        self.tagged_document_index
            .get_or_init(|| Arc::new(TaggedDocumentIndex::new_paged(document)))
            .clone()
    }

    pub(crate) fn source_matches_for_semantic_content_fingerprint(
        &self,
        source: &Source,
        fingerprint: &SemanticContentFingerprint,
    ) -> Vec<(usize, std::ops::Range<usize>)> {
        self.semantic_source_index(source)
            .source_range_matches_for(fingerprint)
    }

    fn semantic_source_index(&self, source: &Source) -> Arc<SemanticSourceIndex> {
        let index = self
            .semantic_source_indexes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .entry(source.id())
            .or_insert_with(|| Arc::new(OnceLock::new()))
            .clone();
        index
            .get_or_init(|| Arc::new(SemanticSourceIndex::new(self.artifact.world(), source)))
            .clone()
    }

    pub(crate) fn semantic_content_fingerprints_for_source_range(
        &self,
        source: &Source,
        start_offset: usize,
        end_offset: usize,
    ) -> Vec<SemanticContentFingerprint> {
        self.semantic_content_fingerprints_for_source_range_if(
            source,
            start_offset,
            end_offset,
            |_| true,
        )
    }

    pub(crate) fn semantic_content_fingerprints_for_source_range_if(
        &self,
        source: &Source,
        start_offset: usize,
        end_offset: usize,
        needed: impl FnOnce(&[SemanticContentFingerprint]) -> bool,
    ) -> Vec<SemanticContentFingerprint> {
        let key = (source.id(), start_offset, end_offset);
        if let Some(cached) = self
            .semantic_content_fingerprints
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(&key)
            .cloned()
        {
            return if needed(&cached) { cached } else { Vec::new() };
        }

        let Some(mut fingerprints) = traced_content_fingerprints_for_source_range(
            self.artifact.world(),
            source,
            start_offset,
            end_offset,
        ) else {
            return Vec::new();
        };
        if !needed(&fingerprints) {
            return Vec::new();
        }
        let selection = normalize_source_range(start_offset, end_offset, source.text().len());
        fingerprints.retain(|fingerprint| {
            // Retained source atoms identify this call even when a package adds
            // foreign atoms or changes the outer tag span. Content without
            // local provenance still requires global disambiguation.
            fingerprint.is_owned_by_source_range(source, &selection)
                || self.semantic_fingerprint_uniquely_maps_to_range(source, &selection, fingerprint)
        });
        self.semantic_content_fingerprints
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(key, fingerprints.clone());
        fingerprints
    }

    fn semantic_fingerprint_uniquely_maps_to_range(
        &self,
        selected_source: &Source,
        selected_range: &std::ops::Range<usize>,
        fingerprint: &SemanticContentFingerprint,
    ) -> bool {
        let world = self.artifact.world();
        let mut matches = Vec::new();
        for source_id in self.protocol_source_paths.keys() {
            let Ok(source) = world.source(*source_id) else {
                continue;
            };
            for range in self
                .semantic_source_index(&source)
                .exact_source_ranges_for(fingerprint)
            {
                if !matches.contains(&(*source_id, range.clone())) {
                    matches.push((*source_id, range));
                }
            }
        }

        let [(source_id, range)] = matches.as_slice() else {
            return false;
        };
        *source_id == selected_source.id() && *range == *selected_range
    }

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

    pub(crate) fn rendered_source_coverage_for_page(
        &self,
        document: &TypstDocument,
        source: &Source,
        page_index: usize,
    ) -> Arc<RenderedSourceCoverage> {
        let key = (source.id(), page_index);
        let coverage = self
            .rendered_page_source_coverage
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .entry(key)
            .or_insert_with(|| Arc::new(OnceLock::new()))
            .clone();
        coverage
            .get_or_init(|| {
                Arc::new(RenderedSourceCoverage::new_for_page(
                    document, source, page_index,
                ))
            })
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
    fn reuses_page_local_rendered_source_coverage_within_one_compiled_snapshot() {
        let snapshot = TinymistSourceMapper::compile(
            MemoryWorkspace::new("/workspace", MAIN_FILE)
                .with_file(MAIN_FILE, "First page.\n#pagebreak()\nSecond page.\n"),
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

        let first = snapshot.rendered_source_coverage_for_page(&document, &source, 1);
        let second = snapshot.rendered_source_coverage_for_page(&document, &source, 1);

        assert!(Arc::ptr_eq(&first, &second));
    }

    #[test]
    fn builds_one_semantic_source_index_per_file_and_snapshot() {
        let snapshot = TinymistSourceMapper::compile(
            MemoryWorkspace::new("/workspace", MAIN_FILE)
                .with_file(MAIN_FILE, "#let card(body) = box(body)\n#card[Body]\n"),
        )
        .expect("fixture should compile");
        let source = snapshot
            .artifact
            .world()
            .source_by_path(Path::new(MAIN_FILE))
            .expect("fixture source should resolve");

        let first = snapshot.semantic_source_index(&source);
        let second = snapshot.semantic_source_index(&source);

        assert!(Arc::ptr_eq(&first, &second));
    }

    #[test]
    fn aurora_selection_does_not_build_workspace_semantic_indexes() {
        let original = include_str!(
            "../../../integrations/tylina-skill/skills/_shared/slides/themes/custom-canvas/aurora-borealis/demo.typ"
        );
        let template = include_str!(
            "../../../integrations/tylina-skill/skills/_shared/slides/themes/custom-canvas/aurora-borealis/template.typ"
        );
        let selected = "nates from interactions between\n      the solar wind -- a contin";
        let start = original.find(selected).unwrap();
        let call = format!("#highlight[{selected}]");
        let text = original.replacen(selected, &call, 1);
        let mut session = TinymistSourceSession::new(
            MemoryWorkspace::new("/workspace", MAIN_FILE)
                .with_file(MAIN_FILE, original)
                .with_file("/workspace/template.typ", template),
        )
        .expect("Aurora Borealis should initialize");
        session.compile().expect("Aurora Borealis should compile");
        session.update_file(MAIN_FILE, &text).unwrap();
        let snapshot = session
            .compile()
            .expect("formatted Aurora Borealis should compile");
        assert!(
            !snapshot
                .rendered_selection_boxes_for_source_range(MAIN_FILE, start, start + call.len())
                .unwrap()
                .is_empty()
        );
        assert!(snapshot.semantic_source_indexes.lock().unwrap().is_empty());
        // The same page has a compound call mixing argument content with atoms
        // generated in the template and Touying. It must retain source ownership.
        let compound = "#block(width: 100%)[\n    #frost-stat([SOLAR WIND SPEED], [400-800], description: [km/s typical velocity at Earth's orbit])\n    #frost-stat([PARTICLE ENERGY], [1-10], description: [keV typical electron energy during substorms])\n  ]";
        let compound_start = text.find(compound).unwrap();
        let boxes = snapshot
            .rendered_selection_boxes_for_source_range(
                MAIN_FILE,
                compound_start,
                compound_start + compound.len(),
            )
            .unwrap();
        assert!(!boxes.is_empty());
        assert!(
            boxes.iter().all(|item| item.page_index == 2),
            "shared template atoms must not select other slides: {boxes:?}"
        );
        assert!(snapshot.semantic_source_indexes.lock().unwrap().is_empty());
    }

    #[test]
    fn source_backed_selection_does_not_build_workspace_semantic_indexes() {
        for call in [
            "#highlight[Selected text]",
            "#highlight(fill: red)[Selected text]",
        ] {
            let text = format!("Before.\n\n{call}\n\nAfter.\n");
            let snapshot = TinymistSourceMapper::compile(
                MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, &text),
            )
            .expect("fixture should compile");
            let start = text.find(call).unwrap();
            for (start, end) in [(start, start + call.len()), (start + call.len(), start)] {
                let boxes = snapshot
                    .rendered_selection_boxes_for_source_range(MAIN_FILE, start, end)
                    .expect("source-backed selection should resolve");
                assert!(
                    !boxes.is_empty(),
                    "selection must retain its rendered geometry"
                );
            }
            assert!(
                snapshot.semantic_source_indexes.lock().unwrap().is_empty(),
                "direct compiled source mapping must not trace every workspace function: {call}",
            );
        }
    }

    #[test]
    fn caches_semantic_fingerprints_only_for_exact_function_calls() {
        let text = "#let card(body) = box(body)\nPlain text.\n#card[Body]\n";
        let snapshot = TinymistSourceMapper::compile(
            MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, text),
        )
        .expect("fixture should compile");
        let source = snapshot
            .artifact
            .world()
            .source_by_path(Path::new(MAIN_FILE))
            .expect("fixture source should resolve");
        let plain_start = text.find("Plain").expect("fixture has plain text");

        for offset in plain_start..plain_start + "Plain text.".len() {
            let _ = snapshot.semantic_content_fingerprints_for_source_range(
                &source,
                plain_start,
                offset,
            );
        }
        assert!(
            snapshot
                .semantic_content_fingerprints
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .is_empty(),
            "ordinary selections must not grow the semantic trace cache",
        );

        let call_start = text.rfind("#card").expect("fixture has card call");
        let call_end = text.len() - 1;
        let _ =
            snapshot.semantic_content_fingerprints_for_source_range(&source, call_start, call_end);
        let _ =
            snapshot.semantic_content_fingerprints_for_source_range(&source, call_start, call_end);
        assert_eq!(
            snapshot
                .semantic_content_fingerprints
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .len(),
            1,
        );
    }

    #[test]
    fn builds_one_tagged_document_index_per_snapshot() {
        let snapshot = TinymistSourceMapper::compile(
            MemoryWorkspace::new("/workspace", MAIN_FILE)
                .with_file(MAIN_FILE, "#let card(body) = box(body)\n#card[Body]\n"),
        )
        .expect("fixture should compile");
        let document = snapshot
            .artifact
            .success_doc()
            .expect("fixture should have a document");

        let first = snapshot.tagged_document_index(&document);
        let second = snapshot.tagged_document_index(&document);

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
