use std::{
    collections::BTreeMap,
    error::Error,
    io::{self, BufRead, Read, Write},
};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use reflexo_vec2svg::IncrSvgDocServer;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tylina_tinymist::{
    BibliographyEntry, CompiledMappingSnapshot, ContentPastePlan, DocumentProgressiveInput,
    DocumentSetupModel, DocumentTarget, DocumentTargetContext, MarkdownMathBindings,
    MarkdownPastePlan, MathConversionMode, MathPlacement, MemoryWorkspace, PageHit, PagePoint,
    RenderedSelectionBox, RenderedSvgPage, SourceCommandKind, SourceCommandPlan, SourceEditPlan,
    SourceRange, TableEditorInspection, TableEditorModel, TinymistSourceMapper,
    TinymistSourceSession, convert_markdown_to_typst_with_mode, plan_markdown_paste,
    prepare_content_paste_with_mode, prepare_source_command, prepare_source_edit,
};

const DIFF_V1_PREFIX: &[u8] = b"diff-v1,";
const NEW_PREFIX: &[u8] = b"new,";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SidecarRequest {
    workspace: WorkspaceInput,
    query: QueryInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServeRequest {
    id: Value,
    workspace: WorkspaceInput,
    query: QueryInput,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceInput {
    root_path: String,
    main_file_path: String,
    #[serde(default)]
    source_revision: usize,
    files: Vec<WorkspaceFileInput>,
    #[serde(default)]
    resources: Vec<WorkspaceResourceInput>,
}

#[derive(Debug, Clone, Deserialize)]
struct WorkspaceFileInput {
    path: String,
    contents: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceResourceInput {
    path: String,
    contents_base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind")]
enum QueryInput {
    #[serde(rename = "compileToSvgPages")]
    CompileToSvgPages,
    #[serde(rename = "bibliographyEntries")]
    BibliographyEntries,
    #[serde(rename = "compileToIncrementalSvgFrame")]
    CompileToIncrementalSvgFrame { full: bool },
    #[serde(rename = "prepareSourceEdit")]
    PrepareSourceEdit {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        replacement: String,
        #[serde(rename = "documentInput", default)]
        document_input: Option<DocumentProgressiveInput>,
    },
    #[serde(rename = "prepareSourceCommand")]
    PrepareSourceCommand {
        source: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        command: SourceCommandKind,
    },
    #[serde(rename = "prepareMarkdownPaste")]
    PrepareMarkdownPaste {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        markdown: String,
        #[serde(rename = "mathConversionMode", default)]
        math_conversion_mode: MathConversionMode,
    },
    #[serde(rename = "prepareContentPaste")]
    PrepareContentPaste {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        text: String,
        #[serde(rename = "mathConversionMode", default)]
        math_conversion_mode: MathConversionMode,
    },
    #[serde(rename = "prepareMathInsertion")]
    PrepareMathInsertion {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        latex: String,
        placement: MathPlacement,
        #[serde(rename = "mathConversionMode", default)]
        math_conversion_mode: MathConversionMode,
    },
    #[serde(rename = "inspectTable")]
    InspectTable {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
    },
    #[serde(rename = "prepareTableEdit")]
    PrepareTableEdit {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        model: TableEditorModel,
    },
    #[serde(rename = "prepareDocumentSetup")]
    PrepareDocumentSetup {
        #[serde(rename = "filePath")]
        file_path: String,
        model: DocumentSetupModel,
    },
    #[serde(rename = "sourceOffsetToRenderedPositions")]
    SourceOffsetToRenderedPositions {
        #[serde(rename = "filePath")]
        file_path: String,
        offset: usize,
    },
    #[serde(rename = "sourceRangeToRenderedSelectionBoxes")]
    SourceRangeToRenderedSelectionBoxes {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
    },
    #[serde(rename = "selectionLadderForSourceRange")]
    SelectionLadderForSourceRange {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
    },
    #[serde(rename = "documentTargetForSourceOffset")]
    DocumentTargetForSourceOffset {
        #[serde(rename = "filePath")]
        file_path: String,
        offset: usize,
        #[serde(default)]
        context: Option<DocumentTargetContext>,
    },
    #[serde(rename = "documentPrefixRange")]
    DocumentPrefixRange {
        #[serde(rename = "filePath")]
        file_path: String,
    },
    #[serde(rename = "labelAttachTargetForSourceOffset")]
    LabelAttachTargetForSourceOffset {
        #[serde(rename = "filePath")]
        file_path: String,
        offset: usize,
    },
    #[serde(rename = "resolveSourceRangeForHit")]
    ResolveSourceRangeForHit { hit: RenderedHitInput },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RenderedHitInput {
    page_index: usize,
    page_point: PagePointInput,
}

#[derive(Debug, Deserialize)]
struct PagePointInput {
    x: f64,
    y: f64,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
enum SidecarResponse {
    RenderedPages {
        pages: Vec<RenderedSvgPage>,
    },
    BibliographyEntries {
        #[serde(rename = "bibliographyEntries")]
        bibliography_entries: Vec<BibliographyEntry>,
    },
    IncrementalSvgFrame {
        #[serde(rename = "incrementalSvgFrame")]
        incremental_svg_frame: IncrementalSvgFrame,
    },
    SourceEditPlan {
        #[serde(rename = "sourceEditPlan")]
        source_edit_plan: SourceEditPlan,
    },
    SourceCommandPlan {
        #[serde(rename = "sourceCommandPlan")]
        source_command_plan: Option<SourceCommandPlan>,
    },
    MarkdownPastePlan {
        #[serde(rename = "markdownPastePlan")]
        markdown_paste_plan: MarkdownPastePlan,
    },
    ContentPastePlan {
        #[serde(rename = "contentPastePlan")]
        content_paste_plan: ContentPastePlan,
    },
    TableEditorInspection {
        #[serde(rename = "tableEditorInspection")]
        table_editor_inspection: TableEditorInspection,
    },
    RenderedPositions {
        positions: Vec<PagePoint>,
    },
    RenderedSelectionBoxes {
        boxes: Vec<RenderedSelectionBox>,
    },
    SourceRanges {
        ranges: Vec<SourceRange>,
    },
    SourceRange {
        range: Option<SourceRange>,
    },
    DocumentTarget {
        target: Option<DocumentTarget>,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct IncrementalSvgFrame {
    source_revision: usize,
    frame_kind: IncrementalSvgFrameKind,
    byte_length: usize,
    frame_base64: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
enum IncrementalSvgFrameKind {
    New,
    DiffV1,
}

fn main() {
    if let Err(err) = run_main() {
        eprintln!("{err}");
        std::process::exit(1);
    }
}

fn run_main() -> Result<(), Box<dyn Error>> {
    if std::env::args().any(|arg| arg == "--serve") {
        return run_server();
    }

    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;
    let request: SidecarRequest = serde_json::from_str(&input)?;
    let response = run_request(request)?;

    serde_json::to_writer(io::stdout(), &response)?;
    Ok(())
}

fn run_server() -> Result<(), Box<dyn Error>> {
    let stdin = io::stdin();
    let mut stdout = io::stdout();
    let mut session = ServeSession::default();

    for line in stdin.lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }

        let response = match serde_json::from_str::<ServeRequest>(&line) {
            Ok(request) => run_serve_request(&mut session, request),
            Err(err) => ServeResponse::Error {
                id: Value::Null,
                error: format!("failed to parse sidecar request: {err}"),
            },
        };
        serde_json::to_writer(&mut stdout, &response)?;
        writeln!(stdout)?;
        stdout.flush()?;
    }

    Ok(())
}

fn run_request(request: SidecarRequest) -> Result<SidecarResponse, Box<dyn Error>> {
    let source_revision = request.workspace.source_revision;
    if let QueryInput::PrepareSourceEdit {
        file_path,
        start_offset,
        end_offset,
        replacement,
        document_input,
    } = &request.query
    {
        return prepare_source_edit_response(
            workspace_source(&request.workspace, file_path)?,
            *start_offset,
            *end_offset,
            replacement,
            document_input.as_ref(),
        );
    }
    if let QueryInput::PrepareSourceCommand {
        source,
        start_offset,
        end_offset,
        command,
    } = &request.query
    {
        return prepare_source_command_response(source, *start_offset, *end_offset, *command);
    }
    if let QueryInput::PrepareMarkdownPaste {
        file_path,
        start_offset,
        end_offset,
        markdown,
        math_conversion_mode,
    } = &request.query
    {
        return prepare_markdown_paste_response(
            &request.workspace,
            file_path,
            *start_offset,
            *end_offset,
            markdown,
            *math_conversion_mode,
        );
    }
    if let QueryInput::PrepareContentPaste {
        file_path,
        start_offset,
        end_offset,
        text,
        math_conversion_mode,
    } = &request.query
    {
        return prepare_content_paste_response(
            &request.workspace,
            file_path,
            *start_offset,
            *end_offset,
            text,
            *math_conversion_mode,
        );
    }
    if let QueryInput::PrepareMathInsertion {
        file_path,
        start_offset,
        end_offset,
        latex,
        placement,
        math_conversion_mode,
    } = &request.query
    {
        return prepare_math_insertion_response(
            &request.workspace,
            file_path,
            *start_offset,
            *end_offset,
            latex,
            *placement,
            *math_conversion_mode,
        );
    }
    let workspace = create_memory_workspace(request.workspace)?;
    let snapshot = TinymistSourceMapper::compile(workspace)?;
    run_query(&snapshot, request.query, source_revision)
}

fn run_serve_request(session: &mut ServeSession, request: ServeRequest) -> ServeResponse {
    let id = request.id;
    match session.run(request.workspace, request.query) {
        Ok(result) => ServeResponse::Success { id, result },
        Err(err) => ServeResponse::Error {
            id,
            error: err.to_string(),
        },
    }
}

fn run_query(
    snapshot: &CompiledMappingSnapshot,
    query: QueryInput,
    source_revision: usize,
) -> Result<SidecarResponse, Box<dyn Error>> {
    match query {
        QueryInput::CompileToSvgPages => {
            let pages = snapshot.render_svg_pages()?;
            Ok(SidecarResponse::RenderedPages { pages })
        }
        QueryInput::BibliographyEntries => {
            let bibliography_entries = snapshot.bibliography_entries()?;
            Ok(SidecarResponse::BibliographyEntries {
                bibliography_entries,
            })
        }
        QueryInput::CompileToIncrementalSvgFrame { .. } => {
            let mut renderer = IncrSvgDocServer::default();
            let document = snapshot.success_document()?;
            let frame = create_full_current_frame_from_delta(renderer.pack_delta(&document));
            Ok(SidecarResponse::IncrementalSvgFrame {
                incremental_svg_frame: create_incremental_svg_frame(source_revision, frame),
            })
        }
        QueryInput::PrepareSourceEdit { .. } => {
            Err("prepareSourceEdit must be resolved before compiling the workspace".into())
        }
        QueryInput::PrepareSourceCommand { .. } => {
            Err("prepareSourceCommand must be resolved before compiling the workspace".into())
        }
        QueryInput::PrepareMarkdownPaste { .. } => {
            Err("prepareMarkdownPaste must be resolved before compiling the workspace".into())
        }
        QueryInput::PrepareContentPaste { .. } => {
            Err("prepareContentPaste must be resolved before compiling the workspace".into())
        }
        QueryInput::PrepareMathInsertion { .. } => {
            Err("prepareMathInsertion must be resolved before compiling the workspace".into())
        }
        QueryInput::InspectTable {
            file_path,
            start_offset,
            end_offset,
        } => Ok(SidecarResponse::TableEditorInspection {
            table_editor_inspection: snapshot.inspect_table_for_source_range(
                file_path,
                start_offset,
                end_offset,
            )?,
        }),
        QueryInput::PrepareTableEdit {
            file_path,
            start_offset,
            end_offset,
            model,
        } => Ok(SidecarResponse::SourceEditPlan {
            source_edit_plan: snapshot.prepare_table_edit(
                file_path,
                start_offset,
                end_offset,
                &model,
            )?,
        }),
        QueryInput::PrepareDocumentSetup { file_path, model } => {
            Ok(SidecarResponse::SourceEditPlan {
                source_edit_plan: snapshot.prepare_document_setup(file_path, &model)?,
            })
        }
        QueryInput::SourceOffsetToRenderedPositions { file_path, offset } => {
            let positions = snapshot.rendered_positions_for_source_offset(file_path, offset)?;
            Ok(SidecarResponse::RenderedPositions { positions })
        }
        QueryInput::SourceRangeToRenderedSelectionBoxes {
            file_path,
            start_offset,
            end_offset,
        } => {
            let boxes = snapshot.rendered_selection_boxes_for_source_range(
                file_path,
                start_offset,
                end_offset,
            )?;
            Ok(SidecarResponse::RenderedSelectionBoxes { boxes })
        }
        QueryInput::SelectionLadderForSourceRange {
            file_path,
            start_offset,
            end_offset,
        } => {
            let ranges =
                snapshot.selection_ladder_for_source_range(file_path, start_offset, end_offset)?;
            Ok(SidecarResponse::SourceRanges { ranges })
        }
        QueryInput::DocumentTargetForSourceOffset {
            file_path,
            offset,
            context,
        } => {
            let target = snapshot
                .document_target_for_source_offset_with_context(file_path, offset, context)?;
            Ok(SidecarResponse::DocumentTarget { target })
        }
        QueryInput::DocumentPrefixRange { file_path } => {
            let range = snapshot.document_prefix_range(file_path)?;
            Ok(SidecarResponse::SourceRange { range: Some(range) })
        }
        QueryInput::LabelAttachTargetForSourceOffset { file_path, offset } => {
            let target = snapshot.label_attach_target_for_source_offset(file_path, offset)?;
            Ok(SidecarResponse::DocumentTarget { target })
        }
        QueryInput::ResolveSourceRangeForHit { hit } => {
            let range = snapshot.resolve_source_range_at_point(PageHit {
                page_index: hit.page_index,
                x: hit.page_point.x,
                y: hit.page_point.y,
            })?;
            Ok(SidecarResponse::SourceRange { range })
        }
    }
}

fn create_memory_workspace(workspace: WorkspaceInput) -> Result<MemoryWorkspace, Box<dyn Error>> {
    let mut memory_workspace = MemoryWorkspace::new(workspace.root_path, workspace.main_file_path);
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

fn decode_resource_bytes(contents_base64: &str) -> Result<Vec<u8>, Box<dyn Error>> {
    STANDARD
        .decode(contents_base64)
        .map_err(|err| format!("failed to decode workspace resource as base64: {err}").into())
}

fn create_full_current_frame_from_delta(delta_frame: Vec<u8>) -> Vec<u8> {
    delta_frame
        .strip_prefix(DIFF_V1_PREFIX)
        .map(|payload| [NEW_PREFIX, payload].concat())
        .unwrap_or(delta_frame)
}

fn create_incremental_svg_frame(source_revision: usize, frame: Vec<u8>) -> IncrementalSvgFrame {
    let frame_kind = if frame.starts_with(NEW_PREFIX) {
        IncrementalSvgFrameKind::New
    } else {
        IncrementalSvgFrameKind::DiffV1
    };
    let byte_length = frame.len();

    IncrementalSvgFrame {
        source_revision,
        frame_kind,
        byte_length,
        frame_base64: STANDARD.encode(frame),
    }
}

#[derive(Default)]
struct ServeSession {
    root_path: Option<String>,
    main_file_path: Option<String>,
    source_revision: usize,
    files: BTreeMap<String, String>,
    resources: BTreeMap<String, String>,
    session: Option<TinymistSourceSession>,
    snapshot: Option<CompiledMappingSnapshot>,
    incremental_svg_renderer: Option<IncrSvgDocServer>,
    dirty: bool,
}

impl ServeSession {
    fn run(
        &mut self,
        workspace: WorkspaceInput,
        query: QueryInput,
    ) -> Result<SidecarResponse, Box<dyn Error>> {
        if let QueryInput::PrepareSourceEdit {
            file_path,
            start_offset,
            end_offset,
            replacement,
            document_input,
        } = &query
        {
            return prepare_source_edit_response(
                workspace_source(&workspace, file_path)?,
                *start_offset,
                *end_offset,
                replacement,
                document_input.as_ref(),
            );
        }
        if let QueryInput::PrepareSourceCommand {
            source,
            start_offset,
            end_offset,
            command,
        } = &query
        {
            return prepare_source_command_response(source, *start_offset, *end_offset, *command);
        }
        if let QueryInput::PrepareMarkdownPaste {
            file_path,
            start_offset,
            end_offset,
            markdown,
            math_conversion_mode,
        } = &query
        {
            return prepare_markdown_paste_response(
                &workspace,
                file_path,
                *start_offset,
                *end_offset,
                markdown,
                *math_conversion_mode,
            );
        }
        if let QueryInput::PrepareContentPaste {
            file_path,
            start_offset,
            end_offset,
            text,
            math_conversion_mode,
        } = &query
        {
            return prepare_content_paste_response(
                &workspace,
                file_path,
                *start_offset,
                *end_offset,
                text,
                *math_conversion_mode,
            );
        }
        if let QueryInput::PrepareMathInsertion {
            file_path,
            start_offset,
            end_offset,
            latex,
            placement,
            math_conversion_mode,
        } = &query
        {
            return prepare_math_insertion_response(
                &workspace,
                file_path,
                *start_offset,
                *end_offset,
                latex,
                *placement,
                *math_conversion_mode,
            );
        }
        self.sync_workspace(workspace)?;

        match query {
            QueryInput::CompileToSvgPages => {
                let pages = self.render_current_svg_pages()?;
                Ok(SidecarResponse::RenderedPages { pages })
            }
            QueryInput::CompileToIncrementalSvgFrame { full } => {
                let incremental_svg_frame = self.render_current_incremental_svg_frame(full)?;
                Ok(SidecarResponse::IncrementalSvgFrame {
                    incremental_svg_frame,
                })
            }
            QueryInput::PrepareSourceEdit { .. } => {
                unreachable!("source edit is resolved before workspace synchronization")
            }
            QueryInput::PrepareSourceCommand { .. } => {
                unreachable!("source command is resolved before workspace synchronization")
            }
            QueryInput::PrepareMarkdownPaste { .. } => {
                unreachable!("markdown paste is resolved before workspace synchronization")
            }
            QueryInput::PrepareContentPaste { .. } => {
                unreachable!("content paste is resolved before workspace synchronization")
            }
            QueryInput::PrepareMathInsertion { .. } => {
                unreachable!("math insertion is resolved before workspace synchronization")
            }
            other_query => {
                let source_revision = self.source_revision;
                let snapshot = self.current_snapshot()?;
                run_query(snapshot, other_query, source_revision)
            }
        }
    }

    fn sync_workspace(&mut self, workspace: WorkspaceInput) -> Result<(), Box<dyn Error>> {
        let source_revision = workspace.source_revision;
        if self.root_path.as_deref() != Some(workspace.root_path.as_str())
            || self.main_file_path.as_deref() != Some(workspace.main_file_path.as_str())
            || self.session.is_none()
        {
            self.root_path = Some(workspace.root_path.clone());
            self.main_file_path = Some(workspace.main_file_path.clone());
            self.source_revision = source_revision;
            self.files = workspace
                .files
                .iter()
                .map(|file| (file.path.clone(), file.contents.clone()))
                .collect();
            self.resources = workspace
                .resources
                .iter()
                .map(|resource| (resource.path.clone(), resource.contents_base64.clone()))
                .collect();
            self.session = Some(TinymistSourceSession::new(create_memory_workspace(
                workspace,
            )?)?);
            self.snapshot = None;
            self.incremental_svg_renderer = None;
            self.dirty = true;
            return Ok(());
        }

        let next_files = workspace
            .files
            .into_iter()
            .map(|file| (file.path, file.contents))
            .collect::<BTreeMap<_, _>>();
        let next_resources = workspace
            .resources
            .into_iter()
            .map(|resource| (resource.path, resource.contents_base64))
            .collect::<BTreeMap<_, _>>();
        let session = self.session.as_mut().expect("session should exist");
        let removed_paths = self
            .files
            .keys()
            .filter(|path| !next_files.contains_key(*path))
            .cloned()
            .collect::<Vec<_>>();

        for path in removed_paths {
            session.remove_file(&path)?;
            self.files.remove(&path);
            self.snapshot = None;
            self.dirty = true;
        }

        let removed_resource_paths = self
            .resources
            .keys()
            .filter(|path| !next_resources.contains_key(*path))
            .cloned()
            .collect::<Vec<_>>();

        for path in removed_resource_paths {
            session.remove_file(&path)?;
            self.resources.remove(&path);
            self.snapshot = None;
            self.dirty = true;
        }

        for (path, contents) in next_files {
            if self.files.get(&path) != Some(&contents) {
                session.update_file(&path, contents.clone())?;
                self.files.insert(path, contents);
                self.snapshot = None;
                self.dirty = true;
            }
        }

        for (path, contents_base64) in next_resources {
            if self.resources.get(&path) != Some(&contents_base64) {
                session.update_resource_bytes(&path, decode_resource_bytes(&contents_base64)?)?;
                self.resources.insert(path, contents_base64);
                self.snapshot = None;
                self.dirty = true;
            }
        }

        self.source_revision = source_revision;
        Ok(())
    }

    fn current_snapshot(&mut self) -> Result<&CompiledMappingSnapshot, Box<dyn Error>> {
        if self.dirty || self.snapshot.is_none() {
            let session = self.session.as_mut().expect("session should exist");
            self.snapshot = Some(session.compile()?);
            self.dirty = false;
        }

        Ok(self.snapshot.as_ref().expect("snapshot should exist"))
    }

    fn render_current_svg_pages(&mut self) -> Result<Vec<RenderedSvgPage>, Box<dyn Error>> {
        let snapshot = self.current_snapshot()?;
        Ok(snapshot.render_svg_pages()?)
    }

    fn render_current_incremental_svg_frame(
        &mut self,
        full: bool,
    ) -> Result<IncrementalSvgFrame, Box<dyn Error>> {
        let source_revision = self.source_revision;
        let document = {
            let snapshot = self.current_snapshot()?;
            snapshot.success_document()?
        };

        let frame = if full || self.incremental_svg_renderer.is_none() {
            let mut renderer = IncrSvgDocServer::default();
            let delta = renderer.pack_delta(&document);
            self.incremental_svg_renderer = Some(renderer);
            create_full_current_frame_from_delta(delta)
        } else {
            self.incremental_svg_renderer
                .as_mut()
                .expect("incremental SVG renderer should exist")
                .pack_delta(&document)
        };

        Ok(create_incremental_svg_frame(source_revision, frame))
    }
}

fn workspace_source<'a>(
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

fn prepare_source_edit_response(
    source: &str,
    start_offset: usize,
    end_offset: usize,
    replacement: &str,
    document_input: Option<&DocumentProgressiveInput>,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::SourceEditPlan {
        source_edit_plan: match document_input {
            Some(input) => tylina_tinymist::prepare_document_progressive_input(
                source,
                start_offset,
                end_offset,
                input,
            )?,
            None => prepare_source_edit(source, start_offset, end_offset, replacement)?,
        },
    })
}

fn prepare_source_command_response(
    source: &str,
    start_offset: usize,
    end_offset: usize,
    command: SourceCommandKind,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::SourceCommandPlan {
        source_command_plan: prepare_source_command(source, start_offset, end_offset, command)?,
    })
}

fn prepare_markdown_paste_response(
    workspace: &WorkspaceInput,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
    markdown: &str,
    math_conversion_mode: MathConversionMode,
) -> Result<SidecarResponse, Box<dyn Error>> {
    let source = workspace_source(workspace, file_path)?;
    if start_offset > end_offset
        || end_offset > source.len()
        || !source.is_char_boundary(start_offset)
        || !source.is_char_boundary(end_offset)
    {
        return Err("markdown paste range is not a valid UTF-8 source range".into());
    }

    let conversion = convert_markdown_to_typst_with_mode(markdown, math_conversion_mode)?;
    let inline = !conversion.math.inline
        || source_binding_is_available(workspace, file_path, start_offset, end_offset, "mi");
    let display = !conversion.math.display
        || source_binding_is_available(workspace, file_path, start_offset, end_offset, "mitex");
    let markdown_paste_plan =
        plan_markdown_paste(conversion, MarkdownMathBindings { inline, display });

    Ok(SidecarResponse::MarkdownPastePlan {
        markdown_paste_plan,
    })
}

fn prepare_content_paste_response(
    workspace: &WorkspaceInput,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
    text: &str,
    math_conversion_mode: MathConversionMode,
) -> Result<SidecarResponse, Box<dyn Error>> {
    let source = workspace_source(workspace, file_path)?;
    validate_paste_range(source, start_offset, end_offset)?;
    let bindings = markdown_math_bindings(
        workspace,
        file_path,
        start_offset,
        end_offset,
        text,
        math_conversion_mode,
    )?;
    Ok(SidecarResponse::ContentPastePlan {
        content_paste_plan: prepare_content_paste_with_mode(text, bindings, math_conversion_mode)?,
    })
}

fn prepare_math_insertion_response(
    workspace: &WorkspaceInput,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
    latex: &str,
    placement: MathPlacement,
    math_conversion_mode: MathConversionMode,
) -> Result<SidecarResponse, Box<dyn Error>> {
    let source = workspace_source(workspace, file_path)?;
    validate_paste_range(source, start_offset, end_offset)?;
    let binding = match placement {
        MathPlacement::Inline => "mi",
        MathPlacement::Display => "mitex",
    };
    let binding_available = math_conversion_mode == MathConversionMode::Mitex
        && source_binding_is_available(workspace, file_path, start_offset, end_offset, binding);
    let replacement = tylina_tinymist::create_math_insertion_source(
        latex,
        placement,
        math_conversion_mode,
        binding_available,
    )?;
    prepare_source_edit_response(source, start_offset, end_offset, &replacement, None)
}

fn validate_paste_range(
    source: &str,
    start_offset: usize,
    end_offset: usize,
) -> Result<(), Box<dyn Error>> {
    if start_offset > end_offset
        || end_offset > source.len()
        || !source.is_char_boundary(start_offset)
        || !source.is_char_boundary(end_offset)
    {
        return Err("paste range is not a valid UTF-8 source range".into());
    }
    Ok(())
}

fn markdown_math_bindings(
    workspace: &WorkspaceInput,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
    markdown: &str,
    math_conversion_mode: MathConversionMode,
) -> Result<MarkdownMathBindings, Box<dyn Error>> {
    let conversion = convert_markdown_to_typst_with_mode(markdown, math_conversion_mode)?;
    Ok(MarkdownMathBindings {
        inline: !conversion.math.inline
            || source_binding_is_available(workspace, file_path, start_offset, end_offset, "mi"),
        display: !conversion.math.display
            || source_binding_is_available(workspace, file_path, start_offset, end_offset, "mitex"),
    })
}

fn source_binding_is_available(
    workspace: &WorkspaceInput,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
    binding: &str,
) -> bool {
    let mut probe_workspace = workspace.clone();
    let Some(file) = probe_workspace
        .files
        .iter_mut()
        .find(|file| file.path == file_path)
    else {
        return false;
    };
    let probe = format!("#{{ let _ = {binding} }}");
    file.contents
        .replace_range(start_offset..end_offset, &probe);

    create_memory_workspace(probe_workspace)
        .and_then(|workspace| TinymistSourceMapper::compile(workspace).map_err(Into::into))
        .and_then(|snapshot| snapshot.success_document().map_err(Into::into))
        .is_ok()
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
enum ServeResponse {
    Success { id: Value, result: SidecarResponse },
    Error { id: Value, error: String },
}
