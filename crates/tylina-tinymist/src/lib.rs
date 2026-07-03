use std::{
    error::Error,
    fmt,
    path::{Path, PathBuf},
};

use serde::Serialize;
use tinymist_project::CompiledArtifact;
use tinymist_query::{jump_from_click, jump_from_cursor};
use tinymist_std::typst::TypstDocument;
use tinymist_world::{
    WorldComputeGraph,
    debug_loc::SourceSpanOffset,
    mock::{MockCompilerFeat, MockWorkspaceWorldExt},
    vfs::mock::MockWorkspace,
};
use typst::{
    World,
    layout::{Abs, Frame, FrameItem, Point},
    syntax::{FileId, Source},
};
use typst_svg::SvgOptions;

#[derive(Debug, Clone)]
pub struct MemoryWorkspace {
    root_path: PathBuf,
    main_file: PathBuf,
    files: Vec<MemoryFile>,
}

#[derive(Debug, Clone)]
struct MemoryFile {
    path: PathBuf,
    source: String,
}

impl MemoryWorkspace {
    pub fn new(root_path: impl Into<PathBuf>, main_file: impl Into<PathBuf>) -> Self {
        Self {
            root_path: root_path.into(),
            main_file: main_file.into(),
            files: Vec::new(),
        }
    }

    pub fn with_file(mut self, path: impl Into<PathBuf>, source: impl Into<String>) -> Self {
        self.files.push(MemoryFile {
            path: path.into(),
            source: source.into(),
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

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PagePoint {
    pub page_index: usize,
    pub x: f64,
    pub y: f64,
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

pub struct CompiledMappingSnapshot {
    artifact: CompiledArtifact<MockCompilerFeat>,
}

#[derive(Debug)]
struct SpanResolution {
    file_path: String,
    point_offset: usize,
}

impl TinymistSourceMapper {
    pub fn compile(
        workspace: MemoryWorkspace,
    ) -> Result<CompiledMappingSnapshot, SourceMappingError> {
        let mut builder = MockWorkspace::builder(workspace.root_path);
        for file in workspace.files {
            builder = builder.file(file.path, file.source);
        }

        let mock_workspace = builder.build();
        let world = mock_workspace
            .world(workspace.main_file)
            .build_world()
            .map_err(|err| SourceMappingError::new(format!("failed to build world: {err}")))?;
        let graph = WorldComputeGraph::from_world(world);
        let artifact = CompiledArtifact::from_graph(graph, false);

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

        Ok(CompiledMappingSnapshot { artifact })
    }
}

impl CompiledMappingSnapshot {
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

        let positions = jump_from_cursor(&doc, &source, source_offset)
            .into_iter()
            .map(|position| PagePoint {
                page_index: position.page.get() - 1,
                x: position.point.x.to_pt(),
                y: position.point.y.to_pt(),
            })
            .collect();

        Ok(positions)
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
            if let Some((x, y)) = probe_frame_for_source_offset(
                &page.frame,
                source.id(),
                &source,
                source_offset,
                Point::new(Abs::zero(), Abs::zero()),
            ) {
                return Ok(PagePoint { page_index, x, y });
            }
        }

        Err(SourceMappingError::new(format!(
            "source offset has no rendered point: {source_offset}"
        )))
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
        let point_offset = if span_offset.offset <= range.len() {
            range.start + span_offset.offset
        } else {
            range.start
        };
        let file_path = path_for_id(world, file_id)?;

        Ok(SpanResolution {
            file_path,
            point_offset,
        })
    }
}

fn path_for_id(
    world: &tinymist_world::CompilerWorld<MockCompilerFeat>,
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

fn probe_frame_for_source_offset(
    frame: &Frame,
    source_id: FileId,
    source: &Source,
    source_offset: usize,
    origin: Point,
) -> Option<(f64, f64)> {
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
                            let y = (cursor.y - text.size / 2.0).to_pt();
                            return Some((x, y));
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
