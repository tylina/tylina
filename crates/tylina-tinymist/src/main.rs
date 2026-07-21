use std::{
    collections::BTreeMap,
    error::Error,
    io::{self, BufRead, Read, Write},
};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use reflexo_vec2svg::IncrSvgDocServer;
use serde_json::Value;
use tylina_tinymist::{
    CompiledMappingSnapshot, DocumentProgressiveInput, MarkdownMathBindings, MathConversionMode,
    MathPlacement, MemoryWorkspace, PageHit, RenderedSvgPage, SourceCommandKind,
    TinymistSourceMapper, TinymistSourceSession, convert_markdown_to_typst_with_mode,
    document_nodes, plan_markdown_paste, prepare_content_paste_with_mode,
    prepare_document_node_duplicate, prepare_document_node_hierarchy_change,
    prepare_document_node_move, prepare_source_command_with_value, prepare_source_edit,
};

mod sidecar_protocol;

use sidecar_protocol::{
    IncrementalSvgFrame, IncrementalSvgFrameKind, QueryInput, RenderedHitResolutionMode,
    ServeRequest, ServeResponse, SidecarRequest, SidecarResponse, WorkspaceInput,
    WorkspaceValidation,
};

const DIFF_V1_PREFIX: &[u8] = b"diff-v1,";
const NEW_PREFIX: &[u8] = b"new,";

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
        value,
    } = &request.query
    {
        return prepare_source_command_response(
            source,
            *start_offset,
            *end_offset,
            *command,
            value.as_deref(),
        );
    }
    if let QueryInput::DocumentNodes { file_path } = &request.query {
        let source = workspace_source(&request.workspace, file_path)?.to_owned();
        let snapshot = create_memory_workspace(request.workspace.clone())
            .ok()
            .and_then(|workspace| TinymistSourceMapper::compile(workspace).ok());
        return document_nodes_response(
            &source,
            file_path,
            request.workspace.source_revision,
            snapshot.as_ref(),
        );
    }
    if let QueryInput::PrepareDocumentNodeMove {
        file_path,
        node_id,
        target_id,
        position,
    } = &request.query
    {
        return prepare_document_node_move_response(
            workspace_source(&request.workspace, file_path)?,
            file_path,
            request.workspace.source_revision,
            node_id,
            target_id,
            *position,
        );
    }
    if let QueryInput::PrepareDocumentNodeHierarchyChange {
        file_path,
        node_id,
        direction,
    } = &request.query
    {
        return prepare_document_node_hierarchy_change_response(
            workspace_source(&request.workspace, file_path)?,
            file_path,
            request.workspace.source_revision,
            node_id,
            *direction,
        );
    }
    if let QueryInput::PrepareDocumentNodeDuplicate { file_path, node_id } = &request.query {
        return prepare_document_node_duplicate_response(
            workspace_source(&request.workspace, file_path)?,
            file_path,
            request.workspace.source_revision,
            node_id,
        );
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
    let snapshot = TinymistSourceMapper::compile(workspace);
    if matches!(&request.query, QueryInput::ValidateWorkspace) {
        return Ok(workspace_validation_response(snapshot.as_ref().map(|_| ())));
    }
    let snapshot = snapshot?;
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
        QueryInput::ValidateWorkspace => Ok(SidecarResponse::WorkspaceValidation {
            workspace_validation: WorkspaceValidation {
                valid: true,
                error: None,
            },
        }),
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
        QueryInput::DocumentNodes { .. } => {
            Err("documentNodes must be resolved before compiling the workspace".into())
        }
        QueryInput::PrepareDocumentNodeMove { .. } => {
            Err("prepareDocumentNodeMove must be resolved before compiling the workspace".into())
        }
        QueryInput::PrepareDocumentNodeHierarchyChange { .. } => Err(
            "prepareDocumentNodeHierarchyChange must be resolved before compiling the workspace"
                .into(),
        ),
        QueryInput::PrepareDocumentNodeDuplicate { .. } => Err(
            "prepareDocumentNodeDuplicate must be resolved before compiling the workspace".into(),
        ),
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
        QueryInput::InspectMermaid {
            file_path,
            start_offset,
            end_offset,
        } => Ok(SidecarResponse::MermaidEditorInspection {
            mermaid_editor_inspection: snapshot.inspect_mermaid_for_source_range(
                file_path,
                start_offset,
                end_offset,
            )?,
        }),
        QueryInput::PrepareMermaidEdit {
            file_path,
            start_offset,
            end_offset,
            model,
        } => Ok(SidecarResponse::SourceEditPlan {
            source_edit_plan: snapshot.prepare_mermaid_edit(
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
        QueryInput::SourceRangesToRenderedSelectionBoxGroups { ranges } => {
            let box_groups = ranges
                .into_iter()
                .map(|range| {
                    snapshot.rendered_selection_boxes_for_source_range(
                        range.file_path,
                        range.start_offset,
                        range.end_offset,
                    )
                })
                .collect::<Result<Vec<_>, _>>()?;
            Ok(SidecarResponse::RenderedSelectionBoxGroups { box_groups })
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
        QueryInput::InspectDocumentContext {
            file_path,
            start_offset,
            end_offset,
        } => Ok(SidecarResponse::DocumentContext {
            document_context: snapshot.inspect_document_context(
                file_path,
                start_offset,
                end_offset,
            )?,
        }),
        QueryInput::DocumentPrefixRange { file_path } => {
            let range = snapshot.document_prefix_range(file_path)?;
            Ok(SidecarResponse::SourceRange { range: Some(range) })
        }
        QueryInput::LabelAttachTargetForSourceOffset { file_path, offset } => {
            let target = snapshot.label_attach_target_for_source_offset(file_path, offset)?;
            Ok(SidecarResponse::DocumentTarget { target })
        }
        QueryInput::ResolveSourceRangeForHit {
            hit,
            mode,
            allowed_file_paths,
        } => {
            let hit = PageHit {
                page_index: hit.page_index,
                x: hit.page_point.x,
                y: hit.page_point.y,
            };
            let range = match mode {
                RenderedHitResolutionMode::Exact => snapshot.resolve_source_range_at_point(hit),
                RenderedHitResolutionMode::Nearest => snapshot
                    .resolve_nearest_source_range_at_point_in_files(
                        hit,
                        allowed_file_paths.as_deref(),
                    ),
            }?;
            Ok(SidecarResponse::SourceRange { range })
        }
        QueryInput::DocumentLinkTargetForHit { hit } => {
            let document_link_target = snapshot.document_link_target_at_point(PageHit {
                page_index: hit.page_index,
                x: hit.page_point.x,
                y: hit.page_point.y,
            })?;
            Ok(SidecarResponse::DocumentLinkTarget {
                document_link_target,
            })
        }
        QueryInput::InspectLink {
            file_path,
            start_offset,
            end_offset,
        } => Ok(SidecarResponse::LinkEditorInspection {
            link_editor_inspection: snapshot.inspect_link_for_source_range(
                file_path,
                start_offset,
                end_offset,
            )?,
        }),
        QueryInput::PrepareLinkEdit {
            file_path,
            start_offset,
            end_offset,
            model,
        } => Ok(SidecarResponse::SourceEditPlan {
            source_edit_plan: snapshot.prepare_link_edit(
                file_path,
                start_offset,
                end_offset,
                &model,
            )?,
        }),
    }
}

fn create_memory_workspace(workspace: WorkspaceInput) -> Result<MemoryWorkspace, Box<dyn Error>> {
    let allow_workspace_disk = workspace.allow_workspace_disk;
    let mut memory_workspace = MemoryWorkspace::new(workspace.root_path, workspace.main_file_path);
    if allow_workspace_disk {
        memory_workspace = memory_workspace.with_workspace_disk_access();
    }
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
    allow_workspace_disk: bool,
    disk_revision: Option<String>,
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
            value,
        } = &query
        {
            return prepare_source_command_response(
                source,
                *start_offset,
                *end_offset,
                *command,
                value.as_deref(),
            );
        }
        if let QueryInput::DocumentNodes { file_path } = &query {
            let source = workspace_source(&workspace, file_path)?.to_owned();
            let source_revision = workspace.source_revision;
            if self.sync_workspace(workspace.clone()).is_ok() {
                if let Ok(snapshot) = self.current_snapshot() {
                    return document_nodes_response(
                        &source,
                        file_path,
                        source_revision,
                        Some(snapshot),
                    );
                }
            }
            return document_nodes_response(&source, file_path, source_revision, None);
        }
        if let QueryInput::PrepareDocumentNodeMove {
            file_path,
            node_id,
            target_id,
            position,
        } = &query
        {
            return prepare_document_node_move_response(
                workspace_source(&workspace, file_path)?,
                file_path,
                workspace.source_revision,
                node_id,
                target_id,
                *position,
            );
        }
        if let QueryInput::PrepareDocumentNodeHierarchyChange {
            file_path,
            node_id,
            direction,
        } = &query
        {
            return prepare_document_node_hierarchy_change_response(
                workspace_source(&workspace, file_path)?,
                file_path,
                workspace.source_revision,
                node_id,
                *direction,
            );
        }
        if let QueryInput::PrepareDocumentNodeDuplicate { file_path, node_id } = &query {
            return prepare_document_node_duplicate_response(
                workspace_source(&workspace, file_path)?,
                file_path,
                workspace.source_revision,
                node_id,
            );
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
        if matches!(&query, QueryInput::ValidateWorkspace) {
            let validation = match self.sync_workspace(workspace) {
                Ok(()) => self.current_snapshot().map(|_| ()),
                Err(err) => Err(err),
            };
            return Ok(workspace_validation_response(validation));
        }

        self.sync_workspace(workspace)?;

        match query {
            QueryInput::ValidateWorkspace => {
                unreachable!("workspace validation is resolved before the query match")
            }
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
            QueryInput::DocumentNodes { .. } => {
                unreachable!("document nodes are resolved before workspace synchronization")
            }
            QueryInput::PrepareDocumentNodeMove { .. } => {
                unreachable!("document node move is resolved before workspace synchronization")
            }
            QueryInput::PrepareDocumentNodeDuplicate { .. } => {
                unreachable!("document node duplicate is resolved before workspace synchronization")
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
            || self.allow_workspace_disk != workspace.allow_workspace_disk
            || self.disk_revision != workspace.disk_revision
            || self.session.is_none()
        {
            self.root_path = Some(workspace.root_path.clone());
            self.main_file_path = Some(workspace.main_file_path.clone());
            self.allow_workspace_disk = workspace.allow_workspace_disk;
            self.disk_revision = workspace.disk_revision.clone();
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

fn workspace_validation_response<E: std::fmt::Display>(result: Result<(), E>) -> SidecarResponse {
    match result {
        Ok(()) => SidecarResponse::WorkspaceValidation {
            workspace_validation: WorkspaceValidation {
                valid: true,
                error: None,
            },
        },
        Err(err) => SidecarResponse::WorkspaceValidation {
            workspace_validation: WorkspaceValidation {
                valid: false,
                error: Some(err.to_string()),
            },
        },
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
    value: Option<&str>,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::SourceCommandPlan {
        source_command_plan: prepare_source_command_with_value(
            source,
            start_offset,
            end_offset,
            command,
            value,
        )?,
    })
}

fn document_nodes_response(
    source: &str,
    file_path: &str,
    source_revision: usize,
    snapshot: Option<&CompiledMappingSnapshot>,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::DocumentNodes {
        document_nodes: match snapshot {
            Some(snapshot) => snapshot.document_nodes_for_file(file_path, source_revision)?,
            None => document_nodes(source, file_path, source_revision)?,
        },
    })
}

fn prepare_document_node_move_response(
    source: &str,
    file_path: &str,
    source_revision: usize,
    node_id: &str,
    target_id: &str,
    position: tylina_tinymist::DocumentNodeMovePosition,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::SourceCommandPlan {
        source_command_plan: prepare_document_node_move(
            source,
            file_path,
            source_revision,
            node_id,
            target_id,
            position,
        )?,
    })
}

fn prepare_document_node_hierarchy_change_response(
    source: &str,
    file_path: &str,
    source_revision: usize,
    node_id: &str,
    direction: tylina_tinymist::DocumentNodeHierarchyDirection,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::SourceCommandPlan {
        source_command_plan: prepare_document_node_hierarchy_change(
            source,
            file_path,
            source_revision,
            node_id,
            direction,
        )?,
    })
}

fn prepare_document_node_duplicate_response(
    source: &str,
    file_path: &str,
    source_revision: usize,
    node_id: &str,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::SourceCommandPlan {
        source_command_plan: prepare_document_node_duplicate(
            source,
            file_path,
            source_revision,
            node_id,
        )?,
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
