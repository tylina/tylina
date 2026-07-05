use std::{
    collections::BTreeMap,
    error::Error,
    io::{self, BufRead, Read, Write},
};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tylina_tinymist::{
    CompiledMappingSnapshot, DocumentTarget, DocumentTargetContext, MemoryWorkspace, PageHit,
    PagePoint, RenderedSelectionBox, RenderedSvgPage, SourceRange, TinymistSourceMapper,
    TinymistSourceSession,
};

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
    #[serde(rename = "compileToSvgPagePatch")]
    CompileToSvgPagePatch {
        #[serde(rename = "baseSourceRevision")]
        base_source_revision: Option<usize>,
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
    RenderedPages { pages: Vec<RenderedSvgPage> },
    RenderedPagePatch { patch: RenderedSvgPagePatch },
    RenderedPositions { positions: Vec<PagePoint> },
    RenderedSelectionBoxes { boxes: Vec<RenderedSelectionBox> },
    SourceRanges { ranges: Vec<SourceRange> },
    SourceRange { range: Option<SourceRange> },
    DocumentTarget { target: Option<DocumentTarget> },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RenderedSvgPagePatch {
    base_source_revision: Option<usize>,
    source_revision: usize,
    full: bool,
    page_order: Vec<usize>,
    changed_pages: Vec<RenderedSvgPage>,
    removed_page_indexes: Vec<usize>,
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
        QueryInput::CompileToSvgPagePatch { .. } => {
            let pages = snapshot.render_svg_pages()?;
            Ok(SidecarResponse::RenderedPagePatch {
                patch: create_full_rendered_svg_page_patch(pages, source_revision),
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

fn create_full_rendered_svg_page_patch(
    pages: Vec<RenderedSvgPage>,
    source_revision: usize,
) -> RenderedSvgPagePatch {
    RenderedSvgPagePatch {
        base_source_revision: None,
        source_revision,
        full: true,
        page_order: pages.iter().map(|page| page.page_index).collect(),
        changed_pages: pages,
        removed_page_indexes: Vec::new(),
    }
}

fn create_incremental_rendered_svg_page_patch(
    previous_pages: &[RenderedSvgPage],
    pages: Vec<RenderedSvgPage>,
    source_revision: usize,
    base_source_revision: usize,
) -> RenderedSvgPagePatch {
    let previous_page_by_index = previous_pages
        .iter()
        .map(|page| (page.page_index, page))
        .collect::<BTreeMap<_, _>>();
    let current_page_indexes = pages
        .iter()
        .map(|page| (page.page_index, ()))
        .collect::<BTreeMap<_, _>>();
    let changed_pages = pages
        .iter()
        .filter(|page| {
            previous_page_by_index
                .get(&page.page_index)
                .is_none_or(|previous_page| !is_same_rendered_svg_page(previous_page, page))
        })
        .cloned()
        .collect::<Vec<_>>();
    let removed_page_indexes = previous_pages
        .iter()
        .filter(|page| !current_page_indexes.contains_key(&page.page_index))
        .map(|page| page.page_index)
        .collect::<Vec<_>>();

    RenderedSvgPagePatch {
        base_source_revision: Some(base_source_revision),
        source_revision,
        full: false,
        page_order: pages.iter().map(|page| page.page_index).collect(),
        changed_pages,
        removed_page_indexes,
    }
}

fn is_same_rendered_svg_page(left: &RenderedSvgPage, right: &RenderedSvgPage) -> bool {
    left.page_index == right.page_index
        && left.page_size.width == right.page_size.width
        && left.page_size.height == right.page_size.height
        && left.svg == right.svg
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
    rendered_pages_cache: Option<RenderedPagesCache>,
    dirty: bool,
}

#[derive(Clone)]
struct RenderedPagesCache {
    source_revision: usize,
    pages: Vec<RenderedSvgPage>,
}

impl ServeSession {
    fn run(
        &mut self,
        workspace: WorkspaceInput,
        query: QueryInput,
    ) -> Result<SidecarResponse, Box<dyn Error>> {
        self.sync_workspace(workspace)?;

        match query {
            QueryInput::CompileToSvgPages => {
                let pages = self.render_current_svg_pages()?;
                Ok(SidecarResponse::RenderedPages { pages })
            }
            QueryInput::CompileToSvgPagePatch {
                base_source_revision,
            } => {
                let patch = self.render_current_svg_page_patch(base_source_revision)?;
                Ok(SidecarResponse::RenderedPagePatch { patch })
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
            self.rendered_pages_cache = None;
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
        let pages = {
            let snapshot = self.current_snapshot()?;
            snapshot.render_svg_pages()?
        };

        self.rendered_pages_cache = Some(RenderedPagesCache {
            source_revision: self.source_revision,
            pages: pages.clone(),
        });

        Ok(pages)
    }

    fn render_current_svg_page_patch(
        &mut self,
        base_source_revision: Option<usize>,
    ) -> Result<RenderedSvgPagePatch, Box<dyn Error>> {
        let pages = {
            let snapshot = self.current_snapshot()?;
            snapshot.render_svg_pages()?
        };
        let previous_cache = self.rendered_pages_cache.clone();
        let patch = match (previous_cache, base_source_revision) {
            (Some(cache), Some(base_source_revision))
                if cache.source_revision == base_source_revision =>
            {
                create_incremental_rendered_svg_page_patch(
                    &cache.pages,
                    pages.clone(),
                    self.source_revision,
                    base_source_revision,
                )
            }
            _ => create_full_rendered_svg_page_patch(pages.clone(), self.source_revision),
        };

        self.rendered_pages_cache = Some(RenderedPagesCache {
            source_revision: self.source_revision,
            pages,
        });

        Ok(patch)
    }
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
enum ServeResponse {
    Success { id: Value, result: SidecarResponse },
    Error { id: Value, error: String },
}
