use std::{
    collections::BTreeSet,
    error::Error,
    fmt,
    ops::Range,
    path::{Path, PathBuf},
    sync::{Arc, LazyLock},
};

use serde::{Deserialize, Serialize};
use tinymist_project::CompiledArtifact;
use tinymist_query::jump_from_click;
use tinymist_std::typst::TypstDocument;
use tinymist_world::{
    CompileSignal, CompileSnapshot, ProjectInsId, WorldComputeGraph,
    args::CompileFontArgs,
    debug_loc::SourceSpanOffset,
    font::FontResolverImpl,
    mock::{MockWorkspaceWorldExt, MockWorldChangeExt},
    package::{RegistryPathMapper, registry::HttpRegistry},
    system::SystemUniverseBuilder,
    vfs::{
        Vfs,
        mock::{MockPathAccess, MockWorkspace},
        system::SystemAccessModel,
    },
};
use typst::{
    World,
    diag::FileResult,
    foundations::Bytes,
    layout::{Abs, Frame, FrameItem, Point, Size},
    syntax::{FileId, LinkedNode, Side, Source, Span, SyntaxKind, ast},
    text::TextItem,
    visualize::Geometry,
};
use typst_svg::SvgOptions;

#[derive(Debug, Clone)]
pub struct MemoryWorkspace {
    root_path: PathBuf,
    main_file: PathBuf,
    files: Vec<MemoryFile>,
    resources: Vec<MemoryResource>,
}

#[derive(Debug, Clone)]
struct MemoryFile {
    path: PathBuf,
    source: String,
}

#[derive(Debug, Clone)]
struct MemoryResource {
    path: PathBuf,
    bytes: Vec<u8>,
}

impl MemoryWorkspace {
    pub fn new(root_path: impl Into<PathBuf>, main_file: impl Into<PathBuf>) -> Self {
        Self {
            root_path: root_path.into(),
            main_file: main_file.into(),
            files: Vec::new(),
            resources: Vec::new(),
        }
    }

    pub fn with_file(mut self, path: impl Into<PathBuf>, source: impl Into<String>) -> Self {
        self.files.push(MemoryFile {
            path: path.into(),
            source: source.into(),
        });
        self
    }

    pub fn with_resource_bytes(mut self, path: impl Into<PathBuf>, bytes: Vec<u8>) -> Self {
        self.resources.push(MemoryResource {
            path: path.into(),
            bytes,
        });
        self
    }
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageHit {
    pub page_index: usize,
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RenderedPositionKind {
    Text,
    Element,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PagePoint {
    pub page_index: usize,
    pub x: f64,
    pub y: f64,
    pub height: f64,
    pub kind: RenderedPositionKind,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedSelectionBox {
    pub page_index: usize,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSize {
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedSvgPage {
    pub page_index: usize,
    pub page_size: PageSize,
    pub svg: String,
}

#[derive(Debug, Clone, Copy)]
struct MarkupLineMarker {
    text_start: usize,
    has_text: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourcePosition {
    pub path: String,
    pub line: usize,
    pub column: usize,
    pub offset: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceRange {
    pub file_path: String,
    pub start: SourcePosition,
    pub end: SourcePosition,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentTargetKind {
    Text,
    VisibleStructure,
    InvisibleSource,
    ProviderCoarse,
}

impl DocumentTargetKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Text => "text",
            Self::VisibleStructure => "visibleStructure",
            Self::InvisibleSource => "invisibleSource",
            Self::ProviderCoarse => "providerCoarse",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentTarget {
    pub kind: DocumentTargetKind,
    pub range: SourceRange,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentTargetDirection {
    Left,
    Right,
    Up,
    Down,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentTargetIntent {
    Delete,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentTargetContext {
    pub selected_start_offset: usize,
    pub selected_end_offset: usize,
    pub origin_start_offset: Option<usize>,
    pub origin_end_offset: Option<usize>,
    pub direction: DocumentTargetDirection,
    #[serde(default)]
    pub intent: Option<DocumentTargetIntent>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceMappingError {
    message: String,
}

impl SourceMappingError {
    fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }
}

impl fmt::Display for SourceMappingError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl Error for SourceMappingError {}

pub struct TinymistSourceMapper;

pub struct TinymistSourceSession {
    workspace: MockWorkspace,
    universe: TylinaUniverse,
    latest_success_doc: Option<TypstDocument>,
}

pub struct CompiledMappingSnapshot {
    artifact: CompiledArtifact<TylinaCompilerFeat>,
}

#[derive(Debug)]
struct SpanResolution {
    file_path: String,
    point_offset: usize,
    element_start_offset: usize,
    element_end_offset: usize,
    is_text_like: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct TylinaCompilerFeat;

impl tinymist_world::CompilerFeat for TylinaCompilerFeat {
    type FontResolver = FontResolverImpl;
    type AccessModel = TylinaPathAccess;
    type Registry = HttpRegistry;
}

type TylinaUniverse = tinymist_world::CompilerUniverse<TylinaCompilerFeat>;

#[derive(Debug, Clone)]
pub struct TylinaPathAccess {
    workspace_root: PathBuf,
    memory: MockPathAccess,
    system: SystemAccessModel,
}

impl tinymist_world::vfs::PathAccessModel for TylinaPathAccess {
    fn content(&self, src: &Path) -> FileResult<Bytes> {
        if src.starts_with(&self.workspace_root) {
            return self.memory.content(src);
        }

        self.memory
            .content(src)
            .or_else(|_| self.system.content(src))
    }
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
        let mut builder = MockWorkspace::builder(workspace.root_path);
        for file in workspace.files {
            builder = builder.file(file.path, file.source);
        }
        for resource in workspace.resources {
            builder = builder.bytes(resource.path, Bytes::new(resource.bytes));
        }

        let mock_workspace = builder.build();
        let registry = Arc::new(HttpRegistry::default());
        let resolver = Arc::new(RegistryPathMapper::new(registry.clone()));
        let access_model = TylinaPathAccess {
            workspace_root: mock_workspace.root().to_path_buf(),
            memory: mock_workspace.access_model(),
            system: SystemAccessModel,
        };
        let universe = TylinaUniverse::new_raw(
            mock_workspace
                .entry_state(&main_file)
                .map_err(|err| SourceMappingError::new(format!("failed to build entry: {err}")))?,
            typst::Features::default(),
            None,
            Vfs::new(resolver, access_model),
            registry,
            system_font_resolver()?,
            None,
        );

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

impl CompiledMappingSnapshot {
    pub fn success_document(&self) -> Result<TypstDocument, SourceMappingError> {
        self.artifact
            .success_doc()
            .ok_or_else(|| SourceMappingError::new("compiled artifact has no document"))
    }

    pub fn render_svg_pages(&self) -> Result<Vec<RenderedSvgPage>, SourceMappingError> {
        let doc = self.paged_document()?;
        let options = SvgOptions {
            render_bleed: false,
            pretty: false,
        };

        Ok(doc
            .pages()
            .iter()
            .enumerate()
            .map(|(page_index, page)| RenderedSvgPage {
                page_index,
                page_size: PageSize {
                    width: page.frame.width().to_pt(),
                    height: page.frame.height().to_pt(),
                },
                svg: typst_svg::svg(page, &options),
            })
            .collect())
    }

    pub fn rendered_positions_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<Vec<PagePoint>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };

        let positions = rendered_caret_positions_for_source_offset(&doc, &source, source_offset);

        Ok(positions)
    }

    pub fn rendered_selection_boxes_for_source_range(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<Vec<RenderedSelectionBox>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };

        let boxes =
            rendered_selection_boxes_for_source_range(&doc, &source, start_offset, end_offset);

        Ok(boxes)
    }

    pub fn selection_ladder_for_source_range(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<Vec<SourceRange>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let file_path = path_for_id(world, source.id())?;

        let mut ranges = Vec::new();
        for range in selection_ladder_ranges_for_source_range(&source, start_offset, end_offset) {
            ranges.push(SourceRange {
                file_path: file_path.clone(),
                start: position_for_offset(&source, &file_path, range.start)?,
                end: position_for_offset(&source, &file_path, range.end)?,
            });
        }

        Ok(ranges)
    }

    pub fn document_target_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<Option<DocumentTarget>, SourceMappingError> {
        self.document_target_for_source_offset_with_context(file_path, source_offset, None)
    }

    pub fn document_target_for_source_offset_with_context(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
        context: Option<DocumentTargetContext>,
    ) -> Result<Option<DocumentTarget>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };
        let file_path = path_for_id(world, source.id())?;
        let source_offset = nearest_char_boundary(source.text(), source_offset);
        let root = LinkedNode::new(source.root());
        if let Some(context) = context {
            if context.intent == Some(DocumentTargetIntent::Delete) {
                if let Some(target) =
                    document_deletion_target_for_context(&source, &file_path, &doc, &root, context)?
                {
                    return Ok(Some(target));
                }
            }

            if let Some(target) =
                document_structure_entry_target_for_context(&source, &file_path, &root, context)?
            {
                return Ok(Some(target));
            }
        }

        let Some(leaf) = document_target_leaf_at(&root, source_offset) else {
            return Ok(None);
        };

        if leaf.kind() == SyntaxKind::Text
            && has_exact_rendered_text_caret_for_source_offset(&doc, &source, source_offset)
        {
            return Ok(Some(DocumentTarget {
                kind: DocumentTargetKind::Text,
                range: collapsed_source_range(&source, &file_path, source_offset)?,
            }));
        }

        let Some(target_node) = document_target_semantic_node_for_node(&leaf) else {
            return Ok(None);
        };
        document_target_for_semantic_node(
            &source,
            &file_path,
            &doc,
            &target_node,
            source_offset,
            false,
            true,
        )
    }

    pub fn label_attach_target_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<Option<DocumentTarget>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };
        let file_path = path_for_id(world, source.id())?;
        let source_offset = nearest_char_boundary(source.text(), source_offset);
        let root = LinkedNode::new(source.root());
        let Some(target_node) =
            label_attach_target_node_before_offset(source.text(), &root, source_offset)
        else {
            return Ok(None);
        };
        let Some(target) = document_target_for_semantic_node(
            &source,
            &file_path,
            &doc,
            &target_node,
            source_offset,
            true,
            false,
        )?
        else {
            return Ok(None);
        };

        if target.kind == DocumentTargetKind::InvisibleSource {
            return Ok(None);
        }

        Ok(Some(target))
    }

    pub fn probe_point_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<PagePoint, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let doc = self.paged_document()?;

        for (page_index, page) in doc.pages().iter().enumerate() {
            if let Some((x, y, height)) = probe_frame_for_source_offset(
                &page.frame,
                source.id(),
                &source,
                source_offset,
                Point::new(Abs::zero(), Abs::zero()),
            ) {
                return Ok(PagePoint {
                    page_index,
                    x,
                    y,
                    height,
                    kind: RenderedPositionKind::Text,
                });
            }
        }

        Err(SourceMappingError::new(format!(
            "source offset has no rendered point: {source_offset}"
        )))
    }

    pub fn font_families_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<Vec<String>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let doc = self.paged_document()?;
        let mut families = BTreeSet::new();

        for page in doc.pages().iter() {
            collect_font_families_for_source_offset(
                &page.frame,
                source.id(),
                &source,
                source_offset,
                &mut families,
            );
        }

        Ok(families.into_iter().collect())
    }

    pub fn resolve_source_range_at_point(
        &self,
        hit: PageHit,
    ) -> Result<Option<SourceRange>, SourceMappingError> {
        let world = self.artifact.world();
        let doc = self.paged_document()?;
        let Some(page) = doc.pages().get(hit.page_index) else {
            return Ok(None);
        };

        let click = Point::new(Abs::pt(hit.x), Abs::pt(hit.y));
        let Some((start, end)) = jump_from_click(world, &page.frame, click) else {
            return Ok(None);
        };

        let start = self.resolve_span_offset(start)?;
        let end = self.resolve_span_offset(end)?;
        if start.file_path != end.file_path {
            return Ok(None);
        }

        let mut start_offset = start.point_offset;
        let mut end_offset = end.point_offset;
        if !start.is_text_like
            && !end.is_text_like
            && start.element_start_offset == end.element_start_offset
            && start.element_end_offset == end.element_end_offset
            && start.element_start_offset < start.element_end_offset
        {
            start_offset = start.element_start_offset;
            end_offset = start.element_end_offset;
        }

        if start_offset > end_offset {
            std::mem::swap(&mut start_offset, &mut end_offset);
        }

        let source = self
            .artifact
            .world()
            .source_by_path(Path::new(&start.file_path))
            .map_err(|err| {
                SourceMappingError::new(format!("failed to resolve mapped source: {err}"))
            })?;

        let file_path = start.file_path;
        let start = position_for_offset(&source, &file_path, start_offset)?;
        let end = position_for_offset(&source, &file_path, end_offset)?;

        Ok(Some(SourceRange {
            file_path,
            start,
            end,
        }))
    }

    fn paged_document(
        &self,
    ) -> Result<std::sync::Arc<typst_layout::PagedDocument>, SourceMappingError> {
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };
        match doc {
            TypstDocument::Paged(doc) => Ok(doc),
            TypstDocument::Html(_) => Err(SourceMappingError::new(
                "source mapping requires a paged Typst document",
            )),
        }
    }

    fn resolve_span_offset(
        &self,
        span_offset: SourceSpanOffset,
    ) -> Result<SpanResolution, SourceMappingError> {
        let world = self.artifact.world();
        let span = span_offset.span;
        let Some(file_id) = span.id() else {
            return Err(SourceMappingError::new("span has no source file id"));
        };
        let source = world.source(file_id).map_err(|err| {
            SourceMappingError::new(format!("failed to resolve span source: {err}"))
        })?;
        let node = source
            .find(span)
            .ok_or_else(|| SourceMappingError::new("span is not present in its source"))?;
        let range = node.range();
        let block_equation_target_range = block_equation_target_range_for_node(&node);
        let special_range =
            block_equation_target_range.or_else(|| non_text_document_target_range_for_node(&node));
        let is_text_like = special_range.is_none()
            && matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText);
        let point_offset = if span_offset.offset <= range.len() {
            range.start + span_offset.offset
        } else {
            range.start
        };
        let file_path = path_for_id(world, file_id)?;
        let element_range = special_range
            .unwrap_or_else(|| source_range_with_leading_code_marker(source.text(), range));

        Ok(SpanResolution {
            file_path,
            point_offset,
            element_start_offset: element_range.start,
            element_end_offset: element_range.end,
            is_text_like,
        })
    }
}

fn collapsed_source_range(
    source: &Source,
    file_path: &str,
    offset: usize,
) -> Result<SourceRange, SourceMappingError> {
    let position = position_for_offset(source, file_path, offset)?;
    Ok(SourceRange {
        file_path: file_path.to_owned(),
        start: position.clone(),
        end: position,
    })
}

fn document_deletion_target_for_context(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    root: &LinkedNode,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let caret_offset = nearest_char_boundary(
        source.text(),
        match context.direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
                context.selected_start_offset
            }
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
                context.selected_end_offset
            }
        },
    );

    if let Some(target_node) =
        document_target_boundary_node_for_deletion(root, caret_offset, context.direction)
    {
        return document_target_for_semantic_node(
            source,
            file_path,
            doc,
            &target_node,
            caret_offset,
            true,
            true,
        );
    }

    let probe_offset = match context.direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
            previous_char_boundary(source.text(), caret_offset)
        }
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
            next_char_boundary(source.text(), caret_offset)
        }
    };
    if probe_offset == caret_offset {
        return Ok(None);
    }

    let Some(leaf) = document_target_leaf_at(root, probe_offset) else {
        return Ok(None);
    };

    if leaf.kind() == SyntaxKind::Text {
        return Ok(Some(DocumentTarget {
            kind: DocumentTargetKind::Text,
            range: collapsed_source_range(source, file_path, probe_offset)?,
        }));
    }

    let Some(target_node) = document_target_semantic_node_for_node(&leaf) else {
        return Ok(None);
    };

    document_target_for_semantic_node(
        source,
        file_path,
        doc,
        &target_node,
        probe_offset,
        false,
        true,
    )
}

fn document_target_for_semantic_node(
    source: &Source,
    file_path: &str,
    doc: &TypstDocument,
    target_node: &LinkedNode,
    source_offset: usize,
    allow_visible_boundary: bool,
    allow_text_slot_placeholder: bool,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let mut range = document_target_source_range(target_node);
    if range.start == range.end {
        return Ok(None);
    }

    let is_intrinsically_invisible = is_intrinsically_invisible_document_target_node(target_node);
    let kind = document_target_kind_for_node_range(doc, source, target_node, &range);
    if !allow_visible_boundary
        && (source_offset == range.start || source_offset == range.end)
        && !is_intrinsically_invisible
        && !is_line_start_visible_structure_boundary(source.text(), source_offset, &range, kind)
    {
        return Ok(None);
    }

    if allow_text_slot_placeholder
        && kind == DocumentTargetKind::VisibleStructure
        && is_visible_text_slot_without_rendered_caret(source.text(), target_node, source_offset)
    {
        return Ok(None);
    }

    if kind == DocumentTargetKind::InvisibleSource {
        range = expand_contiguous_invisible_document_target_range(doc, source, target_node, range);
    }

    Ok(Some(DocumentTarget {
        kind,
        range: SourceRange {
            file_path: file_path.to_owned(),
            start: position_for_offset(source, file_path, range.start)?,
            end: position_for_offset(source, file_path, range.end)?,
        },
    }))
}

fn document_target_kind_for_node_range(
    doc: &TypstDocument,
    source: &Source,
    target_node: &LinkedNode,
    range: &Range<usize>,
) -> DocumentTargetKind {
    if is_intrinsically_invisible_document_target_node(target_node) {
        return DocumentTargetKind::InvisibleSource;
    }

    let rendered_boxes =
        rendered_exact_selection_boxes_for_source_range(doc, source, range.start, range.end);
    if !rendered_boxes.is_empty() {
        return DocumentTargetKind::VisibleStructure;
    }

    if target_node.kind() == SyntaxKind::Raw {
        return DocumentTargetKind::ProviderCoarse;
    }

    if rendered_containing_selection_boxes_for_source_range(doc, source, range.start, range.end)
        .is_empty()
    {
        DocumentTargetKind::InvisibleSource
    } else {
        DocumentTargetKind::ProviderCoarse
    }
}

fn is_line_start_visible_structure_boundary(
    source_text: &str,
    source_offset: usize,
    range: &Range<usize>,
    kind: DocumentTargetKind,
) -> bool {
    if kind != DocumentTargetKind::VisibleStructure {
        return false;
    }

    if source_offset != range.start {
        return false;
    }

    let (line_start, _) = source_line_bounds(source_text, source_offset);
    source_text[line_start..source_offset]
        .chars()
        .all(char::is_whitespace)
}

fn is_visible_text_slot_without_rendered_caret(
    source_text: &str,
    target_node: &LinkedNode,
    source_offset: usize,
) -> bool {
    let target_range = document_target_source_range(target_node);
    if !source_range_contains_cursor_or_end(&target_range, source_offset) {
        return false;
    }

    let Some(before_leaf) = target_node.leaf_at(source_offset, Side::Before) else {
        return false;
    };

    if is_plain_text_leaf_inside_range(&before_leaf, &target_range)
        && source_range_contains_cursor_or_end(&before_leaf.range(), source_offset)
    {
        return true;
    }

    if is_same_line_text_slot_space(source_text, &before_leaf, &target_range, source_offset) {
        return true;
    }

    target_node
        .leaf_at(source_offset, Side::After)
        .is_some_and(|after_leaf| {
            is_same_line_text_slot_space(source_text, &after_leaf, &target_range, source_offset)
        })
}

fn is_same_line_text_slot_space(
    source_text: &str,
    leaf: &LinkedNode,
    target_range: &Range<usize>,
    source_offset: usize,
) -> bool {
    if leaf.kind() != SyntaxKind::Space
        || !source_range_contains_cursor_or_end(&leaf.range(), source_offset)
    {
        return false;
    }

    let space_range = leaf.range();
    if source_text
        .get(space_range.start..space_range.end)
        .is_none_or(|text| text.contains('\n'))
    {
        return false;
    }

    leaf.prev_leaf()
        .is_some_and(|previous_leaf| is_plain_text_leaf_inside_range(&previous_leaf, target_range))
        || leaf
            .next_leaf()
            .is_some_and(|next_leaf| is_plain_text_leaf_inside_range(&next_leaf, target_range))
}

fn is_plain_text_leaf_inside_range(leaf: &LinkedNode, range: &Range<usize>) -> bool {
    leaf.kind() == SyntaxKind::Text
        && range.start <= leaf.range().start
        && leaf.range().end <= range.end
}

fn expand_contiguous_invisible_document_target_range(
    doc: &TypstDocument,
    source: &Source,
    target_node: &LinkedNode,
    range: Range<usize>,
) -> Range<usize> {
    let mut expanded_range = range;
    let mut left_node = target_node.clone();
    while let Some(previous_node) =
        adjacent_invisible_document_target_node(doc, source, &left_node, Side::Before)
    {
        let previous_range = document_target_source_range(&previous_node);
        if has_blank_line_between(source.text(), previous_range.end, expanded_range.start) {
            break;
        }

        expanded_range.start = previous_range.start;
        left_node = previous_node;
    }

    let mut right_node = target_node.clone();
    while let Some(next_node) =
        adjacent_invisible_document_target_node(doc, source, &right_node, Side::After)
    {
        let next_range = document_target_source_range(&next_node);
        if has_blank_line_between(source.text(), expanded_range.end, next_range.start) {
            break;
        }

        expanded_range.end = next_range.end;
        right_node = next_node;
    }

    expanded_range
}

fn adjacent_invisible_document_target_node<'a>(
    doc: &TypstDocument,
    source: &Source,
    anchor_node: &LinkedNode<'a>,
    side: Side,
) -> Option<LinkedNode<'a>> {
    let anchor_range = document_target_source_range(anchor_node);
    let mut current = match side {
        Side::Before => anchor_node.leftmost_leaf()?.prev_leaf()?,
        Side::After => anchor_node.rightmost_leaf()?.next_leaf()?,
    };

    loop {
        if current.kind().is_trivia() || current.kind() == SyntaxKind::Hash {
            current = match side {
                Side::Before => current.prev_leaf()?,
                Side::After => current.next_leaf()?,
            };
            continue;
        }

        let semantic_node =
            document_target_semantic_node_for_node(&current).unwrap_or_else(|| current.clone());
        if !should_use_document_target_node(semantic_node.kind()) {
            return None;
        }

        let range = document_target_source_range(&semantic_node);
        if range == anchor_range {
            current = match side {
                Side::Before => current.prev_leaf()?,
                Side::After => current.next_leaf()?,
            };
            continue;
        }

        if range.start == range.end {
            return None;
        }

        if document_target_kind_for_node_range(doc, source, &semantic_node, &range)
            == DocumentTargetKind::InvisibleSource
        {
            return Some(semantic_node);
        }

        return None;
    }
}

fn has_blank_line_between(source: &str, left_end: usize, right_start: usize) -> bool {
    let separator = source.get(left_end..right_start).unwrap_or_default();
    let mut newline_count = 0;

    for character in separator.chars() {
        if character == '\n' {
            newline_count += 1;
            if newline_count >= 2 {
                return true;
            }
        }
    }

    false
}

fn document_structure_entry_target_for_context(
    source: &Source,
    file_path: &str,
    root: &LinkedNode,
    context: DocumentTargetContext,
) -> Result<Option<DocumentTarget>, SourceMappingError> {
    let selected_range = nearest_char_boundary(source.text(), context.selected_start_offset)
        ..nearest_char_boundary(source.text(), context.selected_end_offset);
    if selected_range.start >= selected_range.end {
        return Ok(None);
    }

    let Some(target_node) = document_target_node_for_source_range(root, &selected_range) else {
        return Ok(None);
    };
    let origin_range = document_target_context_origin_range(source.text(), context);
    let Some(entry_offset) =
        document_text_entry_offset_for_node(&target_node, context.direction, origin_range)
    else {
        return Ok(None);
    };

    Ok(Some(DocumentTarget {
        kind: DocumentTargetKind::Text,
        range: collapsed_source_range(source, file_path, entry_offset)?,
    }))
}

fn document_target_node_for_source_range<'a>(
    node: &LinkedNode<'a>,
    selected_range: &Range<usize>,
) -> Option<LinkedNode<'a>> {
    if should_use_document_target_node(node.kind()) {
        let range = document_target_source_range(node);
        if range.start == selected_range.start && range.end == selected_range.end {
            return Some(node.clone());
        }
    }

    for child in node.children() {
        if let Some(found) = document_target_node_for_source_range(&child, selected_range) {
            return Some(found);
        }
    }

    None
}

fn document_text_entry_offset_for_node(
    node: &LinkedNode,
    direction: DocumentTargetDirection,
    origin_range: Option<Range<usize>>,
) -> Option<usize> {
    if !should_enter_document_structure_text(node.kind()) {
        return None;
    }

    let text_leaves = document_text_leaf_ranges_in_node(node);
    if let Some(origin_range) = origin_range {
        return match direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => text_leaves
                .iter()
                .rev()
                .find(|leaf_range| {
                    leaf_range.end <= origin_range.start
                        && !source_ranges_touch(leaf_range, &origin_range)
                })
                .map(|leaf_range| leaf_range.end),
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => text_leaves
                .iter()
                .find(|leaf_range| {
                    leaf_range.start >= origin_range.end
                        && !source_ranges_touch(leaf_range, &origin_range)
                })
                .map(|leaf_range| leaf_range.start),
        };
    }

    match direction {
        DocumentTargetDirection::Left | DocumentTargetDirection::Up => {
            text_leaves.last().map(|leaf_range| leaf_range.end)
        }
        DocumentTargetDirection::Right | DocumentTargetDirection::Down => {
            text_leaves.first().map(|leaf_range| leaf_range.start)
        }
    }
}

fn document_target_context_origin_range(
    source: &str,
    context: DocumentTargetContext,
) -> Option<Range<usize>> {
    let start = nearest_char_boundary(source, context.origin_start_offset?);
    let end = nearest_char_boundary(source, context.origin_end_offset?);
    Some(start.min(end)..start.max(end))
}

fn label_attach_target_node_before_offset<'a>(
    source: &str,
    root: &'a LinkedNode<'a>,
    offset: usize,
) -> Option<LinkedNode<'a>> {
    let mut leaf = root.leaf_at(offset, Side::Before)?;
    while leaf.kind().is_trivia() || leaf.range().end > offset {
        leaf = leaf.prev_leaf()?;
    }

    let target_node = document_target_semantic_node_for_node(&leaf)?;
    let target_range = document_target_source_range(&target_node);
    if target_range.end > offset {
        return None;
    }

    if !source[target_range.end..offset]
        .chars()
        .all(char::is_whitespace)
    {
        return None;
    }

    Some(target_node)
}

fn source_ranges_touch(left: &Range<usize>, right: &Range<usize>) -> bool {
    left.start <= right.end && right.start <= left.end
}

fn document_text_leaf_ranges_in_node(node: &LinkedNode) -> Vec<Range<usize>> {
    let mut ranges = Vec::new();
    collect_document_text_leaf_ranges(node, &mut ranges);
    ranges
}

fn collect_document_text_leaf_ranges(node: &LinkedNode, ranges: &mut Vec<Range<usize>>) {
    if is_document_text_leaf(node) {
        ranges.push(node.range());
        return;
    }

    for child in node.children() {
        collect_document_text_leaf_ranges(&child, ranges);
    }
}

fn should_enter_document_structure_text(kind: SyntaxKind) -> bool {
    !matches!(kind, SyntaxKind::Equation | SyntaxKind::MathCall)
}

fn is_document_text_leaf(node: &LinkedNode) -> bool {
    matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText)
}

fn document_target_leaf_at<'a>(root: &'a LinkedNode<'a>, cursor: usize) -> Option<LinkedNode<'a>> {
    if let Some(text_leaf) = root.leaf_at(cursor, Side::Before).filter(|node| {
        node.range().end == cursor && matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText)
    }) {
        return Some(text_leaf);
    }

    let leaf = root
        .leaf_at(cursor, Side::After)
        .filter(|node| source_range_contains_cursor(&node.range(), cursor))
        .or_else(|| {
            root.leaf_at(cursor, Side::Before)
                .filter(|node| source_range_contains_cursor_or_end(&node.range(), cursor))
        })?;
    let leaf = if leaf.kind().is_trivia() && leaf.range().start == cursor {
        leaf.prev_leaf().unwrap_or(leaf)
    } else {
        leaf
    };

    if leaf.kind() == SyntaxKind::Hash {
        return leaf.next_leaf();
    }

    Some(leaf)
}

fn document_target_boundary_node_for_deletion<'a>(
    root: &'a LinkedNode<'a>,
    cursor: usize,
    direction: DocumentTargetDirection,
) -> Option<LinkedNode<'a>> {
    let mut best = None;
    collect_document_target_boundary_node(root.clone(), cursor, direction, &mut best);
    best.map(|(_, node)| node)
}

fn collect_document_target_boundary_node<'a>(
    node: LinkedNode<'a>,
    cursor: usize,
    direction: DocumentTargetDirection,
    best: &mut Option<(Range<usize>, LinkedNode<'a>)>,
) {
    if should_use_document_target_node(node.kind()) {
        let semantic_node =
            document_target_semantic_node_for_node(&node).unwrap_or_else(|| node.clone());
        let range = document_target_source_range(&semantic_node);
        let is_boundary = match direction {
            DocumentTargetDirection::Left | DocumentTargetDirection::Up => range.end == cursor,
            DocumentTargetDirection::Right | DocumentTargetDirection::Down => range.start == cursor,
        };

        if is_boundary && range.start < range.end {
            let should_replace = best
                .as_ref()
                .map(|(best_range, _)| range.len() < best_range.len())
                .unwrap_or(true);
            if should_replace {
                *best = Some((range, semantic_node));
            }
        }
    }

    for child in node.children() {
        collect_document_target_boundary_node(child, cursor, direction, best);
    }
}

fn previous_char_boundary(source: &str, offset: usize) -> usize {
    let offset = nearest_char_boundary(source, offset);
    source[..offset]
        .char_indices()
        .last()
        .map(|(index, _)| index)
        .unwrap_or(offset)
}

fn next_char_boundary(source: &str, offset: usize) -> usize {
    let offset = nearest_char_boundary(source, offset);
    source[offset..]
        .chars()
        .next()
        .map(|character| offset + character.len_utf8())
        .unwrap_or(offset)
}

fn source_range_contains_cursor(range: &Range<usize>, cursor: usize) -> bool {
    range.start <= cursor && cursor < range.end
}

fn source_range_contains_cursor_or_end(range: &Range<usize>, cursor: usize) -> bool {
    range.start <= cursor && cursor <= range.end
}

fn document_target_semantic_node_for_node<'a>(node: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    let mut current = Some(node.clone());
    let mut target = None;
    let mut crossed_content_block_with_inner_target = false;

    while let Some(current_node) = current {
        if current_node.kind() == SyntaxKind::Label {
            if let Some(labeled_node) = labeled_document_target_node_for_label(&current_node) {
                target = Some(labeled_node);
            }
        } else if current_node.kind() == SyntaxKind::ContentBlock {
            if target.is_some() {
                crossed_content_block_with_inner_target = true;
            } else {
                if let Some(attached_node) =
                    attached_content_document_target_node_for_content_block(&current_node)
                {
                    target = Some(attached_node);
                } else if should_use_document_target_node(current_node.kind()) {
                    target = Some(current_node.clone());
                }
            }
        } else if !crossed_content_block_with_inner_target
            && should_use_document_target_node(current_node.kind())
        {
            target = Some(current_node.clone());
        }

        current = current_node.parent().cloned();
    }

    target
}

fn labeled_document_target_node_for_label<'a>(label: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    let candidate = attached_document_target_head_before(label)?;
    if should_use_document_target_node(candidate.kind()) {
        return Some(candidate);
    }

    document_target_semantic_node_for_node(&candidate)
}

fn attached_content_document_target_node_for_content_block<'a>(
    content_block: &LinkedNode<'a>,
) -> Option<LinkedNode<'a>> {
    let candidate = attached_document_target_head_before(content_block)?;
    if should_use_document_target_node(candidate.kind()) {
        return Some(candidate);
    }

    document_target_semantic_node_for_node(&candidate)
}

fn attached_document_target_head_before<'a>(node: &LinkedNode<'a>) -> Option<LinkedNode<'a>> {
    let mut candidate = node.prev_sibling()?;
    while candidate.kind() == SyntaxKind::ContentBlock {
        candidate = candidate.prev_sibling()?;
    }

    Some(candidate)
}

fn should_use_document_target_node(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        SyntaxKind::Heading
            | SyntaxKind::Equation
            | SyntaxKind::Raw
            | SyntaxKind::Ref
            | SyntaxKind::Label
            | SyntaxKind::FuncCall
            | SyntaxKind::MathCall
            | SyntaxKind::CodeBlock
            | SyntaxKind::ContentBlock
            | SyntaxKind::LetBinding
            | SyntaxKind::SetRule
            | SyntaxKind::ShowRule
            | SyntaxKind::ModuleImport
            | SyntaxKind::ModuleInclude
            | SyntaxKind::LineComment
            | SyntaxKind::BlockComment
    )
}

fn is_intrinsically_invisible_document_target_node(node: &LinkedNode) -> bool {
    matches!(
        node.kind(),
        SyntaxKind::LetBinding
            | SyntaxKind::SetRule
            | SyntaxKind::ShowRule
            | SyntaxKind::ModuleImport
            | SyntaxKind::ModuleInclude
            | SyntaxKind::LineComment
            | SyntaxKind::BlockComment
    )
}

fn source_range_with_preceding_hash_leaf(node: &LinkedNode) -> Range<usize> {
    let range = node.range();
    let Some(left_leaf) = node.leftmost_leaf() else {
        return range;
    };
    let Some(previous_leaf) = left_leaf.prev_leaf() else {
        return range;
    };
    if previous_leaf.kind() == SyntaxKind::Hash && previous_leaf.range().end == range.start {
        previous_leaf.range().start..range.end
    } else {
        range
    }
}

fn document_target_source_range(node: &LinkedNode) -> Range<usize> {
    let mut range = source_range_with_preceding_hash_leaf(node);
    extend_document_target_suffix_range(node, &mut range);
    range
}

fn extend_document_target_suffix_range(node: &LinkedNode, range: &mut Range<usize>) {
    let mut current = node.clone();

    while let Some(next) = current.next_sibling() {
        if next.kind().is_trivia() {
            current = next;
            continue;
        }

        if next.kind() == SyntaxKind::ContentBlock {
            range.end = next.range().end;
            current = next;
            continue;
        }

        if next.kind() == SyntaxKind::Label {
            range.end = next.range().end;
        }

        break;
    }
}

fn block_equation_target_range_for_node(node: &LinkedNode) -> Option<Range<usize>> {
    let mut current = Some(node.clone());
    while let Some(current_node) = current {
        if current_node.kind() == SyntaxKind::Equation
            && current_node
                .cast::<ast::Equation>()
                .is_some_and(ast::Equation::block)
        {
            return Some(document_target_source_range(&current_node));
        }

        current = current_node.parent().cloned();
    }

    None
}

fn non_text_document_target_range_for_node(node: &LinkedNode) -> Option<Range<usize>> {
    if is_document_text_leaf(node) {
        return None;
    }

    document_target_semantic_node_for_node(node).map(|node| document_target_source_range(&node))
}

fn path_for_id<F: tinymist_world::CompilerFeat>(
    world: &tinymist_world::CompilerWorld<F>,
    file_id: FileId,
) -> Result<String, SourceMappingError> {
    let path = world
        .path_for_id(file_id)
        .map_err(|err| SourceMappingError::new(format!("failed to resolve source path: {err}")))?
        .to_err()
        .map_err(|err| SourceMappingError::new(format!("source path is not physical: {err}")))?;
    Ok(path.to_string_lossy().into_owned())
}

fn position_for_offset(
    source: &Source,
    path: &str,
    offset: usize,
) -> Result<SourcePosition, SourceMappingError> {
    let line = source
        .lines()
        .byte_to_line(offset)
        .ok_or_else(|| SourceMappingError::new(format!("invalid source offset: {offset}")))?;
    let column = source
        .lines()
        .byte_to_column(offset)
        .ok_or_else(|| SourceMappingError::new(format!("invalid source offset: {offset}")))?;
    Ok(SourcePosition {
        path: path.to_owned(),
        line,
        column,
        offset,
    })
}

fn system_font_resolver() -> Result<Arc<FontResolverImpl>, SourceMappingError> {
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

fn rendered_caret_positions_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    fn is_jumpable_text(node: &LinkedNode) -> bool {
        matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText)
    }

    let root = LinkedNode::new(source.root());
    let Some(node) = root
        .leaf_at(cursor, Side::Before)
        .filter(is_jumpable_text)
        .or_else(|| root.leaf_at(cursor, Side::After).filter(is_jumpable_text))
    else {
        let positions =
            rendered_markup_marker_positions_for_source_offset(document, source, cursor);
        if !positions.is_empty() {
            return positions;
        }

        return rendered_element_positions_for_source_offset(document, source, cursor);
    };

    let span = node.span();
    let offset = cursor.saturating_sub(node.offset());

    let TypstDocument::Paged(paged_doc) = document else {
        return Vec::new();
    };

    let mut positions = Vec::new();
    let mut closest_page = 0;
    let mut closest_point = Point::default();
    let mut closest_height = Abs::zero();
    let mut closest_distance = u64::MAX;

    for (page_index, page) in paged_doc.pages().iter().enumerate() {
        let mut page_distance = closest_distance;
        let mut page_closest_point = closest_point;
        let mut page_closest_height = closest_height;

        if let Some((point, height)) = find_caret_in_frame(
            &page.frame,
            span,
            offset,
            &mut page_distance,
            &mut page_closest_point,
            &mut page_closest_height,
        ) {
            positions.push(PagePoint {
                page_index,
                x: point.x.to_pt(),
                y: point.y.to_pt(),
                height: height.to_pt(),
                kind: RenderedPositionKind::Text,
            });
        }

        if page_distance != closest_distance {
            closest_page = page_index;
            closest_point = page_closest_point;
            closest_height = page_closest_height;
            closest_distance = page_distance;
        }
    }

    if positions.is_empty() && closest_distance != u64::MAX {
        positions.push(PagePoint {
            page_index: closest_page,
            x: closest_point.x.to_pt(),
            y: closest_point.y.to_pt(),
            height: closest_height.to_pt(),
            kind: RenderedPositionKind::Text,
        });
    }

    if positions.is_empty() {
        return rendered_element_positions_for_source_offset(document, source, cursor);
    }

    positions
}

fn has_exact_rendered_text_caret_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> bool {
    fn is_jumpable_text(node: &LinkedNode) -> bool {
        matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText)
    }

    let root = LinkedNode::new(source.root());
    let Some(node) = root
        .leaf_at(cursor, Side::Before)
        .filter(is_jumpable_text)
        .or_else(|| root.leaf_at(cursor, Side::After).filter(is_jumpable_text))
    else {
        return false;
    };

    let TypstDocument::Paged(paged_doc) = document else {
        return false;
    };

    let span = node.span();
    let offset = cursor.saturating_sub(node.offset());
    paged_doc
        .pages()
        .iter()
        .any(|page| find_exact_caret_in_frame(&page.frame, span, offset).is_some())
}

fn find_exact_caret_in_frame(frame: &Frame, span: Span, offset: usize) -> Option<(Point, Abs)> {
    for &(mut pos, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                if let Some((point, height)) = find_exact_caret_in_frame(&group.frame, span, offset)
                {
                    return Some((point + pos, height));
                }
            }
            FrameItem::Text(text) => {
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    if glyph.span.0 == span {
                        let glyph_start = glyph.span.1 as usize;
                        let glyph_end = glyph_start + glyph.range().len();
                        if (glyph_start..=glyph_end).contains(&offset) {
                            let mut point =
                                cursor_point_for_glyph(pos, width, glyph_start, glyph_end, offset);
                            point.y = text_caret_bottom_y(text, pos.y);
                            return Some((point, text.size));
                        }
                    }

                    pos.x += width;
                }
            }
            _ => {}
        }
    }

    None
}

fn rendered_markup_marker_positions_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    let Some(marker) = markup_line_marker_for_source_offset(source, cursor) else {
        return Vec::new();
    };

    if !marker.has_text {
        return Vec::new();
    }

    rendered_caret_positions_for_source_offset(document, source, marker.text_start)
}

fn markup_line_marker_for_source_offset(
    source: &Source,
    cursor: usize,
) -> Option<MarkupLineMarker> {
    let source_text = source.text();
    let cursor = nearest_char_boundary(source_text, cursor);
    let (line_start, line_end) = source_line_bounds(source_text, cursor);
    let marker = markup_line_marker_at(source, line_start, line_end)?;
    if cursor > marker.text_start {
        return None;
    }

    Some(marker)
}

fn markup_line_marker_at(
    source: &Source,
    line_start: usize,
    line_end: usize,
) -> Option<MarkupLineMarker> {
    let source_text = source.text();
    let line = &source_text[line_start..line_end];
    let (marker_len, marker_kind) = line_marker_len_and_kind(line)?;

    let marker_end = line_start + marker_len;
    let root = LinkedNode::new(source.root());
    if root
        .leaf_at(marker_end, Side::Before)
        .is_none_or(|node| node.kind() != marker_kind || node.offset() != line_start)
    {
        return None;
    }

    let mut text_start = marker_end;
    while text_start < line_end {
        let character = source_text[text_start..line_end].chars().next()?;
        if !character.is_whitespace() {
            break;
        }
        text_start += character.len_utf8();
    }

    Some(MarkupLineMarker {
        text_start,
        has_text: text_start < line_end,
    })
}

fn line_marker_len_and_kind(line: &str) -> Option<(usize, SyntaxKind)> {
    let heading_marker_len = line.bytes().take_while(|byte| *byte == b'=').count();
    if heading_marker_len > 0 {
        return Some((heading_marker_len, SyntaxKind::HeadingMarker));
    }

    if line.starts_with("-") {
        return Some((1, SyntaxKind::ListMarker));
    }

    if line.starts_with("+") {
        return Some((1, SyntaxKind::EnumMarker));
    }

    None
}

fn source_line_bounds(source_text: &str, cursor: usize) -> (usize, usize) {
    let line_start = source_text[..cursor]
        .rfind('\n')
        .map(|offset| offset + 1)
        .unwrap_or(0);
    let line_end = source_text[cursor..]
        .find('\n')
        .map(|offset| cursor + offset)
        .unwrap_or(source_text.len());

    (line_start, line_end)
}

fn rendered_element_positions_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    let TypstDocument::Paged(paged_doc) = document else {
        return Vec::new();
    };

    let mut positions = Vec::new();
    for (page_index, page) in paged_doc.pages().iter().enumerate() {
        if let Some((x, y, height)) = find_element_position_in_frame(
            &page.frame,
            source.id(),
            source,
            cursor,
            Point::new(Abs::zero(), Abs::zero()),
        ) {
            positions.push(PagePoint {
                page_index,
                x,
                y,
                height,
                kind: RenderedPositionKind::Element,
            });
        }
    }

    if positions.is_empty() {
        return rendered_document_target_edge_positions_for_source_offset(document, source, cursor);
    }

    positions
}

fn rendered_document_target_edge_positions_for_source_offset(
    document: &TypstDocument,
    source: &Source,
    cursor: usize,
) -> Vec<PagePoint> {
    let Some(target_range) = document_target_range_for_source_offset(source, cursor) else {
        return Vec::new();
    };

    let TypstDocument::Paged(paged_doc) = document else {
        return Vec::new();
    };

    let use_start_edge =
        cursor.saturating_sub(target_range.start) <= target_range.end.saturating_sub(cursor);
    let mut positions = Vec::new();

    for (page_index, page) in paged_doc.pages().iter().enumerate() {
        if let Some(bounds) = find_source_range_bounds_in_frame(
            &page.frame,
            source.id(),
            source,
            &target_range,
            Point::new(Abs::zero(), Abs::zero()),
        ) {
            positions.push(PagePoint {
                page_index,
                x: if use_start_edge {
                    bounds.min_x
                } else {
                    bounds.max_x
                },
                y: bounds.max_y,
                height: bounds.height(),
                kind: RenderedPositionKind::Element,
            });
        }
    }

    positions
}

fn document_target_range_for_source_offset(source: &Source, cursor: usize) -> Option<Range<usize>> {
    let root = LinkedNode::new(source.root());
    document_target_range_at_offset(&root, cursor).or_else(|| {
        if source.text().as_bytes().get(cursor) == Some(&b'#') {
            document_target_range_at_offset(&root, cursor + 1)
        } else {
            None
        }
    })
}

fn document_target_range_at_offset(root: &LinkedNode, cursor: usize) -> Option<Range<usize>> {
    root.leaf_at(cursor, Side::Before)
        .and_then(|node| non_text_document_target_range_for_node(&node))
        .filter(|range| range_contains_offset(range, cursor))
        .or_else(|| {
            root.leaf_at(cursor, Side::After)
                .and_then(|node| non_text_document_target_range_for_node(&node))
                .filter(|range| range_contains_offset(range, cursor))
        })
}

#[derive(Debug, Clone, Copy)]
struct RenderedBounds {
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
}

impl RenderedBounds {
    fn from_rect(origin: Point, size: Size) -> Self {
        let min_x = origin.x.to_pt();
        let min_y = origin.y.to_pt();
        let max_x = (origin.x + size.x).to_pt();
        let max_y = (origin.y + size.y).to_pt();

        Self {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    fn include(&mut self, other: Self) {
        self.min_x = self.min_x.min(other.min_x);
        self.min_y = self.min_y.min(other.min_y);
        self.max_x = self.max_x.max(other.max_x);
        self.max_y = self.max_y.max(other.max_y);
    }

    fn height(self) -> f64 {
        self.max_y - self.min_y
    }

    fn width(self) -> f64 {
        self.max_x - self.min_x
    }
}

fn find_source_range_bounds_in_frame(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
    origin: Point,
) -> Option<RenderedBounds> {
    let mut bounds: Option<RenderedBounds> = None;

    for &(pos, ref item) in frame.items() {
        let item_origin = origin + pos;
        let item_bounds = match item {
            FrameItem::Group(group) => find_source_range_bounds_in_frame(
                &group.frame,
                source_id,
                source,
                source_range,
                item_origin,
            ),
            FrameItem::Shape(shape, span) => {
                let Geometry::Rect(size) = shape.geometry else {
                    continue;
                };
                rendered_bounds_for_span(*span, size, item_origin, source_id, source, source_range)
            }
            FrameItem::Image(_, size, span) => {
                rendered_bounds_for_span(*span, *size, item_origin, source_id, source, source_range)
            }
            FrameItem::Text(text) => {
                let mut text_bounds: Option<RenderedBounds> = None;
                let mut cursor = item_origin;
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let (span, _) = glyph.span;
                    if span.id() == Some(source_id)
                        && let Some(node) = source.find(span)
                        && range_contains_range(source_range, &node.range())
                    {
                        let glyph_bounds = RenderedBounds::from_rect(
                            Point::new(cursor.x, cursor.y - text.size),
                            Size::new(width, text.size),
                        );
                        if let Some(existing_bounds) = &mut text_bounds {
                            existing_bounds.include(glyph_bounds);
                        } else {
                            text_bounds = Some(glyph_bounds);
                        }
                    }
                    cursor.x += width;
                }
                text_bounds
            }
            _ => None,
        };

        if let Some(item_bounds) = item_bounds {
            if let Some(existing_bounds) = &mut bounds {
                existing_bounds.include(item_bounds);
            } else {
                bounds = Some(item_bounds);
            }
        }
    }

    bounds
}

fn rendered_bounds_for_span(
    span: Span,
    size: Size,
    origin: Point,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
) -> Option<RenderedBounds> {
    if span.id() != Some(source_id) {
        return None;
    }

    let node = source.find(span)?;
    if !range_contains_range(source_range, &node.range()) {
        return None;
    }

    Some(RenderedBounds::from_rect(origin, size))
}

fn range_contains_offset(range: &Range<usize>, offset: usize) -> bool {
    range.start <= offset && offset <= range.end
}

fn range_contains_range(outer: &Range<usize>, inner: &Range<usize>) -> bool {
    outer.start <= inner.start && inner.end <= outer.end
}

fn source_range_with_leading_code_marker(source_text: &str, range: Range<usize>) -> Range<usize> {
    if range.start > 0 && source_text.as_bytes().get(range.start - 1) == Some(&b'#') {
        range.start - 1..range.end
    } else {
        range
    }
}

fn selection_ladder_ranges_for_source_range(
    source: &Source,
    start_offset: usize,
    end_offset: usize,
) -> Vec<Range<usize>> {
    let source_len = source.text().len();
    let selection = normalize_source_range(start_offset, end_offset, source_len);
    let root = LinkedNode::new(source.root());
    let probe_offset = selection_probe_offset(source.text(), &selection);
    let Some(node) =
        selection_ladder_leaf_at(&root, probe_offset, selection.start == selection.end)
    else {
        return Vec::new();
    };

    let mut ranges = Vec::new();
    let mut current = Some(node);
    while let Some(current_node) = current {
        let range = source_range_with_leading_code_marker(source.text(), current_node.range());
        if should_include_selection_ladder_range(&range, &selection) {
            ranges.push(range);
        }
        current = current_node.parent().cloned();
    }

    ranges.sort_by(|left, right| {
        left.len()
            .cmp(&right.len())
            .then_with(|| left.start.cmp(&right.start))
            .then_with(|| left.end.cmp(&right.end))
    });
    ranges.dedup_by(|left, right| left.start == right.start && left.end == right.end);
    ranges
}

fn selection_ladder_leaf_at<'a>(
    root: &'a LinkedNode<'a>,
    probe_offset: usize,
    is_collapsed: bool,
) -> Option<LinkedNode<'a>> {
    if is_collapsed {
        return root
            .leaf_at(probe_offset, Side::After)
            .or_else(|| root.leaf_at(probe_offset, Side::Before));
    }

    root.leaf_at(probe_offset, Side::Before)
        .or_else(|| root.leaf_at(probe_offset, Side::After))
}

fn normalize_source_range(
    start_offset: usize,
    end_offset: usize,
    source_len: usize,
) -> Range<usize> {
    let start = start_offset.min(source_len);
    let end = end_offset.min(source_len);
    if start <= end { start..end } else { end..start }
}

fn selection_probe_offset(source_text: &str, selection: &Range<usize>) -> usize {
    if selection.start == selection.end {
        return nearest_char_boundary(source_text, selection.start);
    }

    let mut probe = selection.start.saturating_add(1).min(selection.end);
    while probe < selection.end && !source_text.is_char_boundary(probe) {
        probe += 1;
    }
    nearest_char_boundary(source_text, probe)
}

fn nearest_char_boundary(source_text: &str, offset: usize) -> usize {
    let mut offset = offset.min(source_text.len());
    while offset > 0 && !source_text.is_char_boundary(offset) {
        offset -= 1;
    }
    offset
}

fn should_include_selection_ladder_range(range: &Range<usize>, selection: &Range<usize>) -> bool {
    range.start < range.end
        && range_contains_range(range, selection)
        && (range.start < selection.start || selection.end < range.end)
}

fn rendered_selection_boxes_for_source_range(
    document: &TypstDocument,
    source: &Source,
    start_offset: usize,
    end_offset: usize,
) -> Vec<RenderedSelectionBox> {
    let TypstDocument::Paged(paged_doc) = document else {
        return Vec::new();
    };

    let range = if start_offset <= end_offset {
        start_offset..end_offset
    } else {
        end_offset..start_offset
    };
    if range.start == range.end {
        return Vec::new();
    }
    let fallback_ranges = selection_ladder_ranges_for_source_range(source, range.start, range.end);
    let page_filter = source_range_page_filter(document, source, &range);

    let mut boxes = Vec::new();
    for (page_index, page) in paged_doc.pages().iter().enumerate() {
        let mut item_bounds = source_range_bounds_in_frame(
            &page.frame,
            source.id(),
            source,
            &range,
            SourceRangeBoundsMode::Exact,
        );
        if item_bounds.is_empty() {
            item_bounds = source_range_bounds_in_frame(
                &page.frame,
                source.id(),
                source,
                &range,
                SourceRangeBoundsMode::ContainingSpanFallback,
            );
        }
        if item_bounds.is_empty() {
            for fallback_range in &fallback_ranges {
                item_bounds = source_range_bounds_in_frame(
                    &page.frame,
                    source.id(),
                    source,
                    fallback_range,
                    SourceRangeBoundsMode::Exact,
                );
                if item_bounds.is_empty() {
                    item_bounds = source_range_bounds_in_frame(
                        &page.frame,
                        source.id(),
                        source,
                        fallback_range,
                        SourceRangeBoundsMode::ContainingSpanFallback,
                    );
                }
                if !item_bounds.is_empty() {
                    break;
                }
            }
        }

        boxes.extend(group_bounds_into_selection_boxes(page_index, item_bounds).into_iter());
    }

    if let Some((start_page, end_page)) = page_filter {
        let filtered_boxes = boxes
            .iter()
            .copied()
            .filter(|box_| box_.page_index >= start_page && box_.page_index <= end_page)
            .collect::<Vec<_>>();
        if !filtered_boxes.is_empty() {
            boxes = filtered_boxes;
        }
    }

    boxes.sort_by(|left, right| {
        left.page_index
            .cmp(&right.page_index)
            .then_with(|| left.y.total_cmp(&right.y))
            .then_with(|| left.x.total_cmp(&right.x))
    });
    boxes
}

fn rendered_exact_selection_boxes_for_source_range(
    document: &TypstDocument,
    source: &Source,
    start_offset: usize,
    end_offset: usize,
) -> Vec<RenderedSelectionBox> {
    let TypstDocument::Paged(paged_doc) = document else {
        return Vec::new();
    };

    let range = if start_offset <= end_offset {
        start_offset..end_offset
    } else {
        end_offset..start_offset
    };
    if range.start == range.end {
        return Vec::new();
    }

    let mut boxes = Vec::new();
    for (page_index, page) in paged_doc.pages().iter().enumerate() {
        let item_bounds = source_range_bounds_in_frame(
            &page.frame,
            source.id(),
            source,
            &range,
            SourceRangeBoundsMode::Exact,
        );
        boxes.extend(group_bounds_into_selection_boxes(page_index, item_bounds).into_iter());
    }

    boxes
}

fn rendered_containing_selection_boxes_for_source_range(
    document: &TypstDocument,
    source: &Source,
    start_offset: usize,
    end_offset: usize,
) -> Vec<RenderedSelectionBox> {
    let TypstDocument::Paged(paged_doc) = document else {
        return Vec::new();
    };

    let range = if start_offset <= end_offset {
        start_offset..end_offset
    } else {
        end_offset..start_offset
    };
    if range.start == range.end {
        return Vec::new();
    }

    let mut boxes = Vec::new();
    for (page_index, page) in paged_doc.pages().iter().enumerate() {
        let item_bounds = source_range_bounds_in_frame(
            &page.frame,
            source.id(),
            source,
            &range,
            SourceRangeBoundsMode::ContainingSpanFallback,
        );
        boxes.extend(group_bounds_into_selection_boxes(page_index, item_bounds).into_iter());
    }

    boxes
}

fn source_range_page_filter(
    document: &TypstDocument,
    source: &Source,
    source_range: &Range<usize>,
) -> Option<(usize, usize)> {
    let mut page_indexes =
        rendered_caret_positions_for_source_offset(document, source, source_range.start)
            .into_iter()
            .map(|point| point.page_index)
            .collect::<Vec<_>>();

    let end_offset = source_range.end.saturating_sub(1);
    page_indexes.extend(
        rendered_caret_positions_for_source_offset(document, source, end_offset)
            .into_iter()
            .map(|point| point.page_index),
    );

    let start_page = page_indexes.iter().min().copied()?;
    let end_page = page_indexes.iter().max().copied()?;
    Some((start_page, end_page))
}

fn source_range_bounds_in_frame(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
    mode: SourceRangeBoundsMode,
) -> Vec<RenderedBounds> {
    let mut bounds = Vec::new();
    collect_source_range_bounds_in_frame(
        frame,
        source_id,
        source,
        source_range,
        Point::new(Abs::zero(), Abs::zero()),
        mode,
        &mut bounds,
    );
    bounds
}

fn collect_source_range_bounds_in_frame(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
    origin: Point,
    mode: SourceRangeBoundsMode,
    bounds: &mut Vec<RenderedBounds>,
) {
    for &(pos, ref item) in frame.items() {
        let item_origin = origin + pos;
        match item {
            FrameItem::Group(group) => {
                collect_source_range_bounds_in_frame(
                    &group.frame,
                    source_id,
                    source,
                    source_range,
                    item_origin,
                    mode,
                    bounds,
                );
            }
            FrameItem::Shape(shape, span) => {
                let Geometry::Rect(size) = shape.geometry else {
                    continue;
                };
                collect_box_bounds_for_span(
                    *span,
                    size,
                    item_origin,
                    source_id,
                    source,
                    source_range,
                    mode,
                    bounds,
                );
            }
            FrameItem::Image(_, size, span) => {
                collect_box_bounds_for_span(
                    *span,
                    *size,
                    item_origin,
                    source_id,
                    source,
                    source_range,
                    mode,
                    bounds,
                );
            }
            FrameItem::Text(text) => {
                let mut cursor = item_origin;
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let (span, span_offset) = glyph.span;
                    if span.id() == Some(source_id)
                        && let Some(node) = source.find(span)
                    {
                        let node_range = node.range();
                        let glyph_start = node_range.start + usize::from(span_offset);
                        let glyph_end = glyph_start + glyph.range().len();
                        if range_intersects(source_range, &(glyph_start..glyph_end))
                            || mode.matches_containing_span(&node_range, source_range)
                        {
                            let bottom_y = text_caret_bottom_y(text, cursor.y);
                            bounds.push(RenderedBounds::from_rect(
                                Point::new(cursor.x, bottom_y - text.size),
                                Size::new(width, text.size),
                            ));
                        }
                    }
                    cursor.x += width;
                }
            }
            _ => {}
        }
    }
}

fn collect_box_bounds_for_span(
    span: Span,
    size: Size,
    origin: Point,
    source_id: FileId,
    source: &Source,
    source_range: &Range<usize>,
    mode: SourceRangeBoundsMode,
    bounds: &mut Vec<RenderedBounds>,
) {
    if span.id() != Some(source_id) {
        return;
    }

    let Some(node) = source.find(span) else {
        return;
    };
    let node_range = node.range();
    if range_intersects(source_range, &node_range)
        || mode.matches_containing_span(&node_range, source_range)
    {
        bounds.push(RenderedBounds::from_rect(origin, size));
    }
}

#[derive(Debug, Clone, Copy)]
enum SourceRangeBoundsMode {
    Exact,
    ContainingSpanFallback,
}

impl SourceRangeBoundsMode {
    fn matches_containing_span(
        self,
        node_range: &Range<usize>,
        source_range: &Range<usize>,
    ) -> bool {
        matches!(self, Self::ContainingSpanFallback)
            && range_contains_range(node_range, source_range)
    }
}

fn group_bounds_into_selection_boxes(
    page_index: usize,
    mut bounds: Vec<RenderedBounds>,
) -> Vec<RenderedSelectionBox> {
    bounds.sort_by(|left, right| {
        left.min_y
            .total_cmp(&right.min_y)
            .then_with(|| left.min_x.total_cmp(&right.min_x))
    });

    let mut rows: Vec<RenderedBounds> = Vec::new();
    for bound in bounds {
        if let Some(row) = rows
            .iter_mut()
            .find(|row| bounds_share_visual_row(**row, bound))
        {
            row.include(bound);
        } else {
            rows.push(bound);
        }
    }

    rows.into_iter()
        .filter(|row| row.width() > 0.0 && row.height() > 0.0)
        .map(|row| RenderedSelectionBox {
            page_index,
            x: row.min_x,
            y: row.max_y,
            width: row.width().max(2.0),
            height: row.height(),
        })
        .collect()
}

fn bounds_share_visual_row(left: RenderedBounds, right: RenderedBounds) -> bool {
    left.min_y <= right.max_y + 1.0 && right.min_y <= left.max_y + 1.0
}

fn range_intersects(left: &Range<usize>, right: &Range<usize>) -> bool {
    left.start < right.end && right.start < left.end
}

fn find_element_position_in_frame(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_offset: usize,
    origin: Point,
) -> Option<(f64, f64, f64)> {
    for &(pos, ref item) in frame.items() {
        let item_origin = origin + pos;
        match item {
            FrameItem::Group(group) => {
                if let Some(point) = find_element_position_in_frame(
                    &group.frame,
                    source_id,
                    source,
                    source_offset,
                    item_origin,
                ) {
                    return Some(point);
                }
            }
            FrameItem::Shape(shape, span) => {
                let Geometry::Rect(size) = shape.geometry else {
                    continue;
                };
                if let Some(point) = element_point_for_source_offset(
                    *span,
                    size,
                    item_origin,
                    source_id,
                    source,
                    source_offset,
                ) {
                    return Some(point);
                }
            }
            FrameItem::Image(_, size, span) => {
                if let Some(point) = element_point_for_source_offset(
                    *span,
                    *size,
                    item_origin,
                    source_id,
                    source,
                    source_offset,
                ) {
                    return Some(point);
                }
            }
            _ => {}
        }
    }

    None
}

fn element_point_for_source_offset(
    span: Span,
    size: Size,
    origin: Point,
    source_id: FileId,
    source: &Source,
    source_offset: usize,
) -> Option<(f64, f64, f64)> {
    if span.id() != Some(source_id) {
        return None;
    }

    let node = source.find(span)?;
    let range = source_range_with_leading_code_marker(source.text(), node.range());
    if source_offset < range.start || source_offset > range.end {
        return None;
    }

    let ratio = if range.end > range.start {
        (source_offset - range.start) as f64 / (range.end - range.start) as f64
    } else {
        0.0
    };
    let point = Point::new(origin.x + size.x * ratio, origin.y + size.y);

    Some((point.x.to_pt(), point.y.to_pt(), size.y.to_pt()))
}

fn find_caret_in_frame(
    frame: &Frame,
    span: Span,
    offset: usize,
    min_distance: &mut u64,
    closest_point: &mut Point,
    closest_height: &mut Abs,
) -> Option<(Point, Abs)> {
    for &(mut pos, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                let mut group_distance = *min_distance;
                let mut group_closest_point = Point::default();
                let mut group_closest_height = Abs::zero();
                if let Some((point, height)) = find_caret_in_frame(
                    &group.frame,
                    span,
                    offset,
                    &mut group_distance,
                    &mut group_closest_point,
                    &mut group_closest_height,
                ) {
                    return Some((point + pos, height));
                }

                if group_distance < *min_distance {
                    *min_distance = group_distance;
                    *closest_point = group_closest_point + pos;
                    *closest_height = group_closest_height;
                }
            }
            FrameItem::Text(text) => {
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    if glyph.span.0 == span {
                        let glyph_start = glyph.span.1 as usize;
                        let glyph_end = glyph_start + glyph.range().len();
                        if (glyph_start..=glyph_end).contains(&offset) {
                            let mut point =
                                cursor_point_for_glyph(pos, width, glyph_start, glyph_end, offset);
                            point.y = text_caret_bottom_y(text, pos.y);
                            return Some((point, text.size));
                        }

                        let distance = if offset < glyph_start {
                            glyph_start - offset
                        } else {
                            offset - glyph_end
                        } as u64;
                        if distance < *min_distance {
                            *min_distance = distance;
                            *closest_point =
                                cursor_point_for_glyph(pos, width, glyph_start, glyph_end, offset);
                            closest_point.y = text_caret_bottom_y(text, pos.y);
                            *closest_height = text.size;
                        }
                    }

                    if glyph.span.0.id() == span.id() {
                        let glyph_num = glyph.span.0.into_raw();
                        let span_num = span.into_raw().get();
                        let distance = glyph_num.get().abs_diff(span_num);
                        if distance < *min_distance {
                            *min_distance = distance;
                            *closest_point = pos;
                            closest_point.y = text_caret_bottom_y(text, pos.y);
                            *closest_height = text.size;
                        }
                    }

                    pos.x += width;
                }
            }
            _ => {}
        }
    }

    None
}

fn cursor_point_for_glyph(
    pos: Point,
    width: Abs,
    glyph_start: usize,
    glyph_end: usize,
    offset: usize,
) -> Point {
    if glyph_end <= glyph_start {
        return pos;
    }

    let clamped_offset = offset.clamp(glyph_start, glyph_end);
    let ratio = (clamped_offset - glyph_start) as f64 / (glyph_end - glyph_start) as f64;
    Point::new(pos.x + width * ratio, pos.y)
}

fn text_caret_bottom_y(text: &TextItem, baseline_y: Abs) -> Abs {
    text_visual_center_y(text, baseline_y)
        .map(|center_y| center_y + text.size / 2.0)
        .unwrap_or(baseline_y)
}

fn text_visual_center_y(text: &TextItem, baseline_y: Abs) -> Option<Abs> {
    let bbox = text.bbox();
    let top = bbox.min.y.min(bbox.max.y);
    let bottom = bbox.min.y.max(bbox.max.y);
    if !top.to_pt().is_finite() || !bottom.to_pt().is_finite() || bottom.to_pt() <= top.to_pt() {
        return None;
    }

    Some(baseline_y + (top + bottom) / 2.0)
}

fn probe_frame_for_source_offset(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_offset: usize,
    origin: Point,
) -> Option<(f64, f64, f64)> {
    for &(pos, ref item) in frame.items() {
        let item_origin = origin + pos;
        match item {
            FrameItem::Group(group) => {
                if let Some(point) = probe_frame_for_source_offset(
                    &group.frame,
                    source_id,
                    source,
                    source_offset,
                    item_origin,
                ) {
                    return Some(point);
                }
            }
            FrameItem::Text(text) => {
                let mut cursor = item_origin;
                for glyph in &text.glyphs {
                    let width = glyph.x_advance.at(text.size);
                    let (span, span_offset) = glyph.span;
                    if span.id() == Some(source_id)
                        && let Some(node) = source.find(span)
                    {
                        let glyph_start = node.range().start + usize::from(span_offset);
                        let glyph_end = glyph_start + glyph.range().len();
                        if source_offset >= glyph_start && source_offset < glyph_end {
                            let x = (cursor.x + width / 2.0).to_pt();
                            let y = text_visual_center_y(text, cursor.y)
                                .unwrap_or(cursor.y - text.size / 2.0)
                                .to_pt();
                            return Some((x, y, text.size.to_pt()));
                        }
                    }
                    cursor.x += width;
                }
            }
            _ => {}
        }
    }

    None
}

fn collect_font_families_for_source_offset(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_offset: usize,
    families: &mut BTreeSet<String>,
) {
    for &(_, ref item) in frame.items() {
        match item {
            FrameItem::Group(group) => {
                collect_font_families_for_source_offset(
                    &group.frame,
                    source_id,
                    source,
                    source_offset,
                    families,
                );
            }
            FrameItem::Text(text) => {
                for glyph in &text.glyphs {
                    let (span, span_offset) = glyph.span;
                    if span.id() == Some(source_id)
                        && let Some(node) = source.find(span)
                    {
                        let glyph_start = node.range().start + usize::from(span_offset);
                        let glyph_end = glyph_start + glyph.range().len();
                        if source_offset >= glyph_start && source_offset < glyph_end {
                            families.insert(text.font.font().info().family.to_string());
                        }
                    }
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;

    const MAIN_FILE: &str = "/workspace/main.typ";

    #[test]
    fn centers_cjk_caret_vertically_on_the_rendered_text_bounds() {
        let source = "#set page(width: 360pt, height: 220pt, margin: 20pt)\n#set text(size: 24pt)\n中文 English.\n";
        let caret_offset = source.find("文").expect("fixture has CJK text");
        let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
        let snapshot = TinymistSourceMapper::compile(workspace).expect("fixture should compile");
        let positions = snapshot
            .rendered_positions_for_source_offset(MAIN_FILE, caret_offset)
            .expect("CJK caret source offset mapping should run");

        assert_eq!(positions.len(), 1);

        let document = snapshot
            .paged_document()
            .expect("fixture should have a paged document");
        let source = snapshot
            .artifact
            .world()
            .source_by_path(Path::new(MAIN_FILE))
            .expect("fixture source should resolve");
        let visual_center = text_visual_center_for_source_offset(
            &document.pages()[0].frame,
            source.id(),
            &source,
            caret_offset,
            Point::zero(),
        )
        .expect("CJK source offset should have visual text bounds");
        let caret_center = positions[0].y - positions[0].height / 2.0;

        assert!(
            (caret_center - visual_center).abs() <= 0.25,
            "CJK caret should be vertically centered on rendered glyph bounds: caret={caret_center}, visual={visual_center}, position={:?}",
            positions[0],
        );
    }

    fn text_visual_center_for_source_offset(
        frame: &Frame,
        source_id: FileId,
        source: &Source,
        source_offset: usize,
        origin: Point,
    ) -> Option<f64> {
        for &(pos, ref item) in frame.items() {
            let item_origin = origin + pos;
            match item {
                FrameItem::Group(group) => {
                    if let Some(center) = text_visual_center_for_source_offset(
                        &group.frame,
                        source_id,
                        source,
                        source_offset,
                        item_origin,
                    ) {
                        return Some(center);
                    }
                }
                FrameItem::Text(text) => {
                    for glyph in &text.glyphs {
                        let (span, span_offset) = glyph.span;
                        if span.id() == Some(source_id)
                            && let Some(node) = source.find(span)
                        {
                            let glyph_start = node.range().start + usize::from(span_offset);
                            let glyph_end = glyph_start + glyph.range().len();
                            if source_offset >= glyph_start && source_offset <= glyph_end {
                                let bbox = text.bbox();
                                let top = bbox.min.y.min(bbox.max.y);
                                let bottom = bbox.min.y.max(bbox.max.y);
                                return Some((item_origin.y + (top + bottom) / 2.0).to_pt());
                            }
                        }
                    }
                }
                _ => {}
            }
        }

        None
    }
}
