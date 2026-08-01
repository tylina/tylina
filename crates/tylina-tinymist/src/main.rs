use std::{
    collections::BTreeMap,
    error::Error,
    io::{self, BufRead, Read, Write},
};

use reflexo_vec2svg::IncrSvgDocServer;
use serde_json::Value;
use tylina_tinymist::{
    CompiledMappingSnapshot, PageHit, TinymistSourceMapper, TinymistSourceSession,
    WorkspaceValidation,
};

mod incremental_svg_frame;
mod query_responses;
mod sidecar_protocol;
mod workspace_input;

use incremental_svg_frame::{create_full_current_frame_from_delta, create_incremental_svg_frame};
use query_responses::*;
use sidecar_protocol::{
    IncrementalSvgFrame, QueryInput, ServeRequest, ServeResponse, SidecarRequest, SidecarResponse,
    WorkspaceInput,
};
use workspace_input::{create_memory_workspace, decode_resource_bytes, workspace_source};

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
    if let Some(response) = document_reuse_query_response(&request.workspace, &request.query) {
        return response;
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
    if let QueryInput::PrepareFunctionArgumentMutation {
        file_path,
        call_start_offset,
        call_end_offset,
        mutation,
    } = &request.query
    {
        return prepare_function_argument_mutation_response(
            workspace_source(&request.workspace, file_path)?,
            *call_start_offset,
            *call_end_offset,
            mutation,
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
    if let QueryInput::InspectTheoremInsertion {
        file_path,
        start_offset,
        end_offset,
        block_kind,
        numbered,
    } = &request.query
    {
        return inspect_theorem_insertion_response(
            &request.workspace,
            file_path,
            *start_offset,
            *end_offset,
            *block_kind,
            *numbered,
        );
    }
    if let QueryInput::PrepareTheoremInsertion {
        file_path,
        start_offset,
        end_offset,
        block_kind,
        numbered,
        variant,
    } = &request.query
    {
        return prepare_theorem_insertion_response(
            &request.workspace,
            file_path,
            *start_offset,
            *end_offset,
            *block_kind,
            *numbered,
            *variant,
        );
    }
    let workspace = create_memory_workspace(request.workspace)?;
    if matches!(&request.query, QueryInput::ValidateWorkspace) {
        let validation = TinymistSourceMapper::validate(workspace)
            .unwrap_or_else(|err| WorkspaceValidation::failed(err.to_string()));
        return Ok(workspace_validation_response(validation));
    }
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
        QueryInput::ValidateWorkspace => Ok(SidecarResponse::WorkspaceValidation {
            workspace_validation: WorkspaceValidation::valid(),
        }),
        QueryInput::CompileToSvgPages => rendered_svg_pages_response(snapshot),
        QueryInput::RenderPageSummary => rendered_page_summary_response(snapshot),
        QueryInput::RenderPngPage { page_index, ppi } => {
            rendered_png_page_response(snapshot, page_index, ppi)
        }
        QueryInput::RenderPngOverview {
            start_page_index,
            page_count,
            ppi,
        } => rendered_png_overview_response(snapshot, start_page_index, page_count, ppi),
        QueryInput::BibliographyEntries => {
            let bibliography_entries = snapshot.bibliography_entries()?;
            Ok(SidecarResponse::BibliographyEntries {
                bibliography_entries,
            })
        }
        QueryInput::CompileToIncrementalSvgFrame {
            document_target_probe,
            ..
        } => {
            let mut renderer = IncrSvgDocServer::default();
            let document = snapshot.success_document()?;
            let frame = create_full_current_frame_from_delta(renderer.pack_delta(&document));
            let probed_document_target = match document_target_probe {
                Some(probe) => Some(
                    snapshot.document_target_for_source_offset(&probe.file_path, probe.offset)?,
                ),
                None => None,
            };
            let mut incremental_svg_frame = create_incremental_svg_frame(source_revision, frame);
            incremental_svg_frame.probed_document_target = probed_document_target;
            Ok(SidecarResponse::IncrementalSvgFrame {
                incremental_svg_frame,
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
        QueryInput::DocumentReuseItems { .. }
        | QueryInput::PrepareDocumentReuseInsertion { .. } => {
            Err("document reuse queries are resolved before workspace compilation".into())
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
        QueryInput::PrepareFunctionArgumentMutation { .. } => Err(
            "prepareFunctionArgumentMutation must be resolved before compiling the workspace"
                .into(),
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
        QueryInput::InspectTheoremInsertion { .. } => {
            Err("inspectTheoremInsertion must be resolved before compiling the workspace".into())
        }
        QueryInput::PrepareTheoremInsertion { .. } => {
            Err("prepareTheoremInsertion must be resolved before compiling the workspace".into())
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
        QueryInput::InspectSlideDeck { file_path } => Ok(SidecarResponse::SlideDeckInspection {
            slide_deck_inspection: snapshot.inspect_slide_deck(file_path)?,
        }),
        QueryInput::PrepareSlideEdit { file_path, action } => {
            Ok(SidecarResponse::SourceCommandPlan {
                source_command_plan: snapshot.prepare_slide_edit(file_path, &action)?,
            })
        }
        QueryInput::PrepareDocumentSetup { file_path, model } => {
            Ok(SidecarResponse::SourceEditPlan {
                source_edit_plan: snapshot.prepare_document_setup(file_path, &model)?,
            })
        }
        QueryInput::PreparePreambleInsertion {
            file_path,
            preamble,
        } => Ok(SidecarResponse::SourceEditPlan {
            source_edit_plan: snapshot.prepare_preamble_insertion(file_path, &preamble)?,
        }),
        QueryInput::PreparePackagePrefix { file_path, model } => {
            Ok(SidecarResponse::SourceEditPlan {
                source_edit_plan: snapshot.prepare_package_prefix(file_path, &model)?,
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
        QueryInput::StandaloneCopyCandidateForSourceRange {
            file_path,
            start_offset,
            end_offset,
        } => Ok(SidecarResponse::StandaloneCopyCandidate {
            standalone_copy_candidate: snapshot.standalone_copy_candidate_for_source_range(
                file_path,
                start_offset,
                end_offset,
            )?,
        }),
        QueryInput::DocumentTargetForSourceOffset {
            file_path,
            offset,
            context,
        } => {
            let target = snapshot
                .document_target_for_source_offset_with_context(file_path, offset, context)?;
            Ok(SidecarResponse::DocumentTarget { target })
        }
        query @ QueryInput::DocumentTargetForVisualNavigation { .. } => {
            document_visual_target_response(snapshot, query)
        }
        QueryInput::InspectDocumentContext {
            file_path,
            start_offset,
            end_offset,
            include_structural_actions,
        } => Ok(SidecarResponse::DocumentContext {
            document_context: snapshot.inspect_document_context_with_structural_actions(
                file_path,
                start_offset,
                end_offset,
                include_structural_actions,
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
        } => source_range_for_rendered_hit_response(snapshot, hit, mode, allowed_file_paths),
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
        if let Some(response) = document_reuse_query_response(&workspace, &query) {
            return response;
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
        if let QueryInput::PrepareFunctionArgumentMutation {
            file_path,
            call_start_offset,
            call_end_offset,
            mutation,
        } = &query
        {
            return prepare_function_argument_mutation_response(
                workspace_source(&workspace, file_path)?,
                *call_start_offset,
                *call_end_offset,
                mutation,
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
        if let QueryInput::InspectTheoremInsertion {
            file_path,
            start_offset,
            end_offset,
            block_kind,
            numbered,
        } = &query
        {
            return inspect_theorem_insertion_response(
                &workspace,
                file_path,
                *start_offset,
                *end_offset,
                *block_kind,
                *numbered,
            );
        }
        if let QueryInput::PrepareTheoremInsertion {
            file_path,
            start_offset,
            end_offset,
            block_kind,
            numbered,
            variant,
        } = &query
        {
            return prepare_theorem_insertion_response(
                &workspace,
                file_path,
                *start_offset,
                *end_offset,
                *block_kind,
                *numbered,
                *variant,
            );
        }
        if matches!(&query, QueryInput::ValidateWorkspace) {
            let validation = match self.sync_workspace(workspace) {
                Ok(()) => {
                    let (validation, snapshot) = self
                        .session
                        .as_mut()
                        .expect("session should exist")
                        .compile_with_validation();
                    self.snapshot = snapshot;
                    self.dirty = false;
                    validation
                }
                Err(err) => WorkspaceValidation::failed(err.to_string()),
            };
            return Ok(workspace_validation_response(validation));
        }
        self.sync_workspace(workspace)?;
        match query {
            QueryInput::ValidateWorkspace => {
                unreachable!("workspace validation is resolved before the query match")
            }
            QueryInput::CompileToSvgPages => rendered_svg_pages_response(self.current_snapshot()?),
            QueryInput::RenderPngPage { page_index, ppi } => {
                rendered_png_page_response(self.current_snapshot()?, page_index, ppi)
            }
            QueryInput::RenderPngOverview {
                start_page_index,
                page_count,
                ppi,
            } => rendered_png_overview_response(
                self.current_snapshot()?,
                start_page_index,
                page_count,
                ppi,
            ),
            QueryInput::CompileToIncrementalSvgFrame {
                full,
                document_target_probe,
            } => {
                let probed_document_target = match document_target_probe {
                    Some(probe) => Some(
                        self.current_snapshot()?
                            .document_target_for_source_offset(&probe.file_path, probe.offset)?,
                    ),
                    None => None,
                };
                let mut incremental_svg_frame = self.render_current_incremental_svg_frame(full)?;
                incremental_svg_frame.probed_document_target = probed_document_target;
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
            QueryInput::DocumentReuseItems { .. }
            | QueryInput::PrepareDocumentReuseInsertion { .. } => {
                unreachable!("document reuse queries are resolved before workspace synchronization")
            }
            QueryInput::PrepareDocumentNodeMove { .. } => {
                unreachable!("document node move is resolved before workspace synchronization")
            }
            QueryInput::PrepareDocumentNodeDuplicate { .. } => {
                unreachable!("document node duplicate is resolved before workspace synchronization")
            }
            QueryInput::PrepareFunctionArgumentMutation { .. } => {
                unreachable!(
                    "function argument mutation is resolved before workspace synchronization"
                )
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
            QueryInput::InspectTheoremInsertion { .. } => {
                unreachable!("theorem inspection is resolved before workspace synchronization")
            }
            QueryInput::PrepareTheoremInsertion { .. } => {
                unreachable!("theorem insertion is resolved before workspace synchronization")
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
