use std::{collections::BTreeMap, error::Error};

use biblatex::{Bibliography, ChunksExt};
use typst::{foundations::Repr, syntax::is_valid_label_literal_id};

use crate::{
    BibliographyFileEntry, BibliographyFileInspection, CompiledMappingSnapshot,
    DocumentFunctionArgumentMutation, DocumentProgressiveInput, MarkdownMathBindings,
    MathConversionMode, MathPlacement, PageHit, RenderedHitResolutionMode,
    SlideConstructorCandidate, SourceCommandKind, TheorionBlockKind, TinymistSourceMapper,
    WorkspaceValidation, convert_markdown_to_typst_with_mode, discover_slide_constructors,
    document_nodes, document_reuse_items, plan_markdown_paste, prepare_content_paste_with_mode,
    prepare_document_node_duplicate, prepare_document_node_hierarchy_change,
    prepare_document_node_move, prepare_document_reuse_insertion,
    prepare_function_argument_mutation, prepare_source_command_with_value, prepare_source_edit,
};

use super::{
    sidecar_protocol::{
        QueryInput, RenderedHitInput, SidecarResponse, TheoremInsertionInspection, WorkspaceInput,
    },
    workspace_input::{create_memory_workspace, workspace_source},
};

pub(super) fn workspace_validation_response(
    workspace_validation: WorkspaceValidation,
) -> SidecarResponse {
    SidecarResponse::WorkspaceValidation {
        workspace_validation,
    }
}

pub(super) fn source_only_query_response(
    workspace: &WorkspaceInput,
    query: &QueryInput,
) -> Option<Result<SidecarResponse, Box<dyn Error>>> {
    if let Some(response) = document_reuse_query_response(workspace, query) {
        return Some(response);
    }
    let response = match query {
        QueryInput::PrepareSourceEdit {
            file_path,
            start_offset,
            end_offset,
            replacement,
            document_input,
        } => with_workspace_source(workspace, file_path, |source| {
            prepare_source_edit_response(
                source,
                *start_offset,
                *end_offset,
                replacement,
                document_input.as_ref(),
            )
        }),
        QueryInput::InspectBibliographyFile { source } => {
            inspect_bibliography_file_response(source)
        }
        QueryInput::PrepareSourceCommand {
            source,
            start_offset,
            end_offset,
            command,
            value,
        } => prepare_source_command_response(
            source,
            *start_offset,
            *end_offset,
            *command,
            value.as_deref(),
        ),
        QueryInput::PrepareDocumentNodeMove {
            file_path,
            node_id,
            target_id,
            position,
        } => with_workspace_source(workspace, file_path, |source| {
            prepare_document_node_move_response(
                source,
                file_path,
                workspace.source_revision,
                node_id,
                target_id,
                *position,
            )
        }),
        QueryInput::PrepareDocumentNodeHierarchyChange {
            file_path,
            node_id,
            direction,
        } => with_workspace_source(workspace, file_path, |source| {
            prepare_document_node_hierarchy_change_response(
                source,
                file_path,
                workspace.source_revision,
                node_id,
                *direction,
            )
        }),
        QueryInput::PrepareDocumentNodeDuplicate { file_path, node_id } => {
            with_workspace_source(workspace, file_path, |source| {
                prepare_document_node_duplicate_response(
                    source,
                    file_path,
                    workspace.source_revision,
                    node_id,
                )
            })
        }
        QueryInput::PrepareFunctionArgumentMutation {
            file_path,
            call_start_offset,
            call_end_offset,
            mutation,
        } => with_workspace_source(workspace, file_path, |source| {
            prepare_function_argument_mutation_response(
                source,
                *call_start_offset,
                *call_end_offset,
                mutation,
            )
        }),
        QueryInput::PrepareMarkdownPaste {
            file_path,
            start_offset,
            end_offset,
            markdown,
            math_conversion_mode,
        } => prepare_markdown_paste_response(
            workspace,
            file_path,
            *start_offset,
            *end_offset,
            markdown,
            *math_conversion_mode,
        ),
        QueryInput::PrepareContentPaste {
            file_path,
            start_offset,
            end_offset,
            text,
            math_conversion_mode,
        } => prepare_content_paste_response(
            workspace,
            file_path,
            *start_offset,
            *end_offset,
            text,
            *math_conversion_mode,
        ),
        QueryInput::PrepareMathInsertion {
            file_path,
            start_offset,
            end_offset,
            latex,
            placement,
            math_conversion_mode,
        } => prepare_math_insertion_response(
            workspace,
            file_path,
            *start_offset,
            *end_offset,
            latex,
            *placement,
            *math_conversion_mode,
        ),
        QueryInput::InspectTheoremInsertion {
            file_path,
            start_offset,
            end_offset,
            block_kind,
            numbered,
        } => inspect_theorem_insertion_response(
            workspace,
            file_path,
            *start_offset,
            *end_offset,
            *block_kind,
            *numbered,
        ),
        QueryInput::PrepareTheoremInsertion {
            file_path,
            start_offset,
            end_offset,
            block_kind,
            numbered,
            variant,
        } => prepare_theorem_insertion_response(
            workspace,
            file_path,
            *start_offset,
            *end_offset,
            *block_kind,
            *numbered,
            *variant,
        ),
        QueryInput::DiscoverSlideConstructors {
            file_path,
            candidates,
            after_logical_slide_index,
        } => discover_slide_constructors_response(
            workspace,
            file_path,
            candidates,
            *after_logical_slide_index,
        ),
        _ => return None,
    };
    Some(response)
}

fn inspect_bibliography_file_response(source: &str) -> Result<SidecarResponse, Box<dyn Error>> {
    const MAX_BIBLIOGRAPHY_BYTES: usize = 4 * 1024 * 1024;
    if source.len() > MAX_BIBLIOGRAPHY_BYTES {
        return Err("bibliography file exceeds the 4 MB inspection limit".into());
    }
    let bibliography = Bibliography::parse(source)?;
    let mut entries = Vec::with_capacity(bibliography.len());
    for entry in bibliography {
        let key = entry.key;
        let fields = entry
            .fields
            .into_iter()
            .map(|(name, chunks)| (name, chunks.format_verbatim()))
            .collect::<BTreeMap<_, _>>();
        let citation_source = if is_valid_label_literal_id(&key) {
            format!("@{key}")
        } else {
            format!("#cite(label({}))", key.as_str().repr())
        };
        entries.push(BibliographyFileEntry {
            key,
            kind: entry.entry_type.to_string(),
            citation_source,
            fields,
        });
    }
    Ok(SidecarResponse::BibliographyFileInspection {
        bibliography_file_inspection: BibliographyFileInspection { entries },
    })
}

fn with_workspace_source(
    workspace: &WorkspaceInput,
    file_path: &str,
    operation: impl FnOnce(&str) -> Result<SidecarResponse, Box<dyn Error>>,
) -> Result<SidecarResponse, Box<dyn Error>> {
    operation(workspace_source(workspace, file_path)?)
}

pub(super) fn rendered_svg_pages_response(
    snapshot: &CompiledMappingSnapshot,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::RenderedPages {
        pages: snapshot.render_svg_pages()?,
    })
}

pub(super) fn rendered_page_summary_response(
    snapshot: &CompiledMappingSnapshot,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::RenderedPageSummary {
        page_summary: snapshot.render_page_summary()?,
    })
}

pub(super) fn rendered_png_page_response(
    snapshot: &CompiledMappingSnapshot,
    page_index: usize,
    ppi: f64,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::RenderedPngPage {
        png_page: snapshot.render_png_page(page_index, ppi)?,
    })
}

pub(super) fn rendered_png_overview_response(
    snapshot: &CompiledMappingSnapshot,
    start_page_index: usize,
    page_count: usize,
    ppi: f64,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::RenderedPngOverview {
        png_overview: snapshot.render_png_overview(start_page_index, page_count, ppi)?,
    })
}

pub(super) fn discover_slide_constructors_response(
    workspace: &WorkspaceInput,
    file_path: &str,
    candidates: &[SlideConstructorCandidate],
    after_logical_slide_index: Option<usize>,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::SlideConstructors {
        slide_constructors: discover_slide_constructors(
            create_memory_workspace(workspace.clone())?,
            file_path,
            candidates,
            after_logical_slide_index,
        )?,
    })
}

pub(super) fn document_visual_target_response(
    snapshot: &CompiledMappingSnapshot,
    query: QueryInput,
) -> Result<SidecarResponse, Box<dyn Error>> {
    let QueryInput::DocumentTargetForVisualNavigation {
        file_path,
        offset,
        direction,
        granularity,
        origin,
        preferred_x,
        allowed_file_paths,
        context,
    } = query
    else {
        unreachable!("visual target response requires a visual target query")
    };
    Ok(SidecarResponse::DocumentVisualTarget {
        document_visual_target: snapshot.document_target_for_visual_navigation(
            file_path,
            offset,
            direction,
            granularity,
            origin,
            preferred_x,
            allowed_file_paths.as_deref(),
            context,
        )?,
    })
}

pub(super) fn source_range_for_rendered_hit_response(
    snapshot: &CompiledMappingSnapshot,
    hit: RenderedHitInput,
    mode: RenderedHitResolutionMode,
    allowed_file_paths: Option<Vec<String>>,
) -> Result<SidecarResponse, Box<dyn Error>> {
    let hit = PageHit {
        page_index: hit.page_index,
        x: hit.page_point.x,
        y: hit.page_point.y,
    };
    let range = match mode {
        RenderedHitResolutionMode::Exact => {
            snapshot.resolve_source_range_at_point_in_files(hit, allowed_file_paths.as_deref())
        }
        RenderedHitResolutionMode::Nearest => snapshot
            .resolve_nearest_source_range_at_point_in_files(hit, allowed_file_paths.as_deref()),
    }?;
    Ok(SidecarResponse::SourceRange { range })
}

pub(super) fn document_target_for_rendered_hit_response(
    snapshot: &CompiledMappingSnapshot,
    hit: RenderedHitInput,
    mode: RenderedHitResolutionMode,
    allowed_file_paths: Option<Vec<String>>,
) -> Result<SidecarResponse, Box<dyn Error>> {
    let document_hit_target = snapshot.document_target_for_hit(
        PageHit {
            page_index: hit.page_index,
            x: hit.page_point.x,
            y: hit.page_point.y,
        },
        mode,
        allowed_file_paths.as_deref(),
    )?;
    Ok(SidecarResponse::DocumentHitTarget {
        document_hit_target,
    })
}

pub(super) fn prepare_source_edit_response(
    source: &str,
    start_offset: usize,
    end_offset: usize,
    replacement: &str,
    document_input: Option<&DocumentProgressiveInput>,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::SourceEditPlan {
        source_edit_plan: match document_input {
            Some(input) => {
                crate::prepare_document_progressive_input(source, start_offset, end_offset, input)?
            }
            None => prepare_source_edit(source, start_offset, end_offset, replacement)?,
        },
    })
}

pub(super) fn prepare_source_command_response(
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

pub(super) fn document_nodes_response(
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

pub(super) fn document_reuse_items_response(
    source: &str,
    file_path: &str,
    source_revision: usize,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::DocumentReuseItems {
        document_reuse_items: document_reuse_items(source, file_path, source_revision)?,
    })
}

pub(super) fn document_reuse_query_response(
    workspace: &WorkspaceInput,
    query: &QueryInput,
) -> Option<Result<SidecarResponse, Box<dyn Error>>> {
    Some(match query {
        QueryInput::DocumentReuseItems { file_path } => workspace_source(workspace, file_path)
            .and_then(|source| {
                document_reuse_items_response(source, file_path, workspace.source_revision)
            }),
        QueryInput::PrepareDocumentReuseInsertion {
            file_path,
            item_id,
            target_source,
            start_offset,
            end_offset,
        } => workspace_source(workspace, file_path).and_then(|source| {
            prepare_document_reuse_insertion_response(
                source,
                file_path,
                workspace.source_revision,
                item_id,
                target_source,
                *start_offset,
                *end_offset,
            )
        }),
        _ => return None,
    })
}

pub(super) fn prepare_document_reuse_insertion_response(
    source: &str,
    file_path: &str,
    source_revision: usize,
    item_id: &str,
    target_source: &str,
    start_offset: usize,
    end_offset: usize,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::SourceCommandPlan {
        source_command_plan: prepare_document_reuse_insertion(
            source,
            file_path,
            source_revision,
            item_id,
            target_source,
            start_offset,
            end_offset,
        )?,
    })
}

pub(super) fn prepare_document_node_move_response(
    source: &str,
    file_path: &str,
    source_revision: usize,
    node_id: &str,
    target_id: &str,
    position: crate::DocumentNodeMovePosition,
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

pub(super) fn prepare_document_node_hierarchy_change_response(
    source: &str,
    file_path: &str,
    source_revision: usize,
    node_id: &str,
    direction: crate::DocumentNodeHierarchyDirection,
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

pub(super) fn prepare_document_node_duplicate_response(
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

pub(super) fn prepare_function_argument_mutation_response(
    source: &str,
    call_start_offset: usize,
    call_end_offset: usize,
    mutation: &DocumentFunctionArgumentMutation,
) -> Result<SidecarResponse, Box<dyn Error>> {
    Ok(SidecarResponse::SourceCommandPlan {
        source_command_plan: prepare_function_argument_mutation(
            source,
            call_start_offset,
            call_end_offset,
            mutation,
        )?,
    })
}

pub(super) fn prepare_markdown_paste_response(
    workspace: &WorkspaceInput,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
    markdown: &str,
    math_conversion_mode: MathConversionMode,
) -> Result<SidecarResponse, Box<dyn Error>> {
    let source = workspace_source(workspace, file_path)?;
    validate_paste_range(source, start_offset, end_offset)?;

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

pub(super) fn prepare_content_paste_response(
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

pub(super) fn prepare_math_insertion_response(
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
    let replacement = crate::create_math_insertion_source(
        latex,
        placement,
        math_conversion_mode,
        binding_available,
    )?;
    prepare_source_edit_response(source, start_offset, end_offset, &replacement, None)
}

pub(super) fn inspect_theorem_insertion_response(
    workspace: &WorkspaceInput,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
    block_kind: TheorionBlockKind,
    numbered: bool,
) -> Result<SidecarResponse, Box<dyn Error>> {
    validate_paste_range(
        workspace_source(workspace, file_path)?,
        start_offset,
        end_offset,
    )?;
    Ok(SidecarResponse::TheoremInsertionInspection {
        theorem_insertion_inspection: TheoremInsertionInspection {
            binding_available: source_binding_is_available(
                workspace,
                file_path,
                start_offset,
                end_offset,
                block_kind.binding(numbered),
            ),
        },
    })
}

pub(super) fn prepare_theorem_insertion_response(
    workspace: &WorkspaceInput,
    file_path: &str,
    start_offset: usize,
    end_offset: usize,
    block_kind: TheorionBlockKind,
    numbered: bool,
    variant: Option<crate::TheorionVariant>,
) -> Result<SidecarResponse, Box<dyn Error>> {
    validate_paste_range(
        workspace_source(workspace, file_path)?,
        start_offset,
        end_offset,
    )?;
    let binding_available = source_binding_is_available(
        workspace,
        file_path,
        start_offset,
        end_offset,
        block_kind.binding(numbered),
    );
    let snapshot = TinymistSourceMapper::compile(create_memory_workspace(workspace.clone())?)?;
    Ok(SidecarResponse::SourceEditPlan {
        source_edit_plan: snapshot.prepare_theorem_insertion(
            file_path,
            start_offset,
            end_offset,
            block_kind,
            numbered,
            binding_available,
            variant,
        )?,
    })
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
