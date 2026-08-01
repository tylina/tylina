use std::{
    collections::{BTreeSet, HashSet},
    path::Path,
};

mod content_import;
mod document;
mod document_context;
mod document_copy;
mod document_input;
mod document_node_semantics;
mod document_nodes;
mod document_reuse;
mod document_setup;
mod error;
mod function_arguments;
mod link_editor;
mod markdown;
mod markdown_math;
mod math;
mod mermaid;
mod package_registry;
mod package_tools;
mod rendered;
mod selection_ladder;
mod session;
mod slides;
mod source;
mod source_command;
mod source_edit;
mod table;
#[cfg(test)]
mod tests;
mod types;
mod typst_string;
mod visual_navigation_query;
mod workspace;
mod world;

pub use content_import::{
    ContentInputFormat, ContentPastePlan, detect_content_input_format, escape_plain_text_to_typst,
    prepare_content_paste, prepare_content_paste_with_mode,
};
pub use document_input::prepare_document_progressive_input;
pub use document_nodes::{
    document_nodes, prepare_document_node_duplicate, prepare_document_node_hierarchy_change,
    prepare_document_node_move,
};
pub use document_reuse::{document_reuse_items, prepare_document_reuse_insertion};
pub use document_setup::{DocumentSetupModel, PagePaper, create_document_setup_source};
pub use error::SourceMappingError;
pub use function_arguments::prepare_function_argument_mutation;
pub use link_editor::{LinkEditorDestinationKind, LinkEditorInspection, LinkEditorModel};
pub use markdown::{
    MarkdownConversion, MarkdownMathBindings, MarkdownMathRequirements, MarkdownPastePlan,
    MathConversionMode, convert_markdown_to_typst, convert_markdown_to_typst_with_mode,
    plan_markdown_paste, prepare_markdown_paste,
};
pub use math::{MathPlacement, create_math_insertion_source};
pub use mermaid::{MermaidEditorInspection, MermaidEditorModel, create_mermaid_source};
#[doc(hidden)]
pub use package_registry::TylinaPackageRegistry;
pub use package_tools::{
    MermanMode, PackagePrefixModel, PackagePrefixPreset, TheorionBlockKind, TheorionVariant,
    ZebrawTheme, create_package_prefix_source, create_theorem_source, create_theorion_block_source,
};
pub use session::{CompiledMappingSnapshot, TinymistSourceMapper, TinymistSourceSession};
pub use slides::{
    SlideDeckInspection, SlideDeckKind, SlideEditAction, SlideInsertionKind,
    SlideLogicalInspection, SlideMovePosition, SlidePageInspection,
};
pub use source_command::{prepare_source_command, prepare_source_command_with_value};
pub use source_edit::prepare_source_edit;
pub use table::{
    TableEditorInspection, TableEditorIssueCode, TableEditorModel, TableEditorSpan, TablePreset,
    create_table_source,
};
pub use types::*;
pub use workspace::MemoryWorkspace;
pub use world::{TylinaCompilerFeat, TylinaPathAccess};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use document::{
    block_equation_target_range_for_node, collapsed_source_range,
    document_deletion_target_for_context, document_inline_markup_navigation_boundary_target,
    document_inline_markup_target_for_context, document_inline_markup_text_entry_target_at_offset,
    document_inline_markups_for_node, document_open_ended_navigation_boundary_target_for_context,
    document_point_target_for_source_offset, document_prefix_range,
    document_selection_target_for_context, document_structure_entry_target_for_context,
    document_target_for_semantic_node, document_target_leaf_at,
    document_target_semantic_node_for_node, document_vertical_navigation_offset,
    label_attach_target_node_before_offset, non_text_document_target_range_for_node,
};
use rendered::{
    collect_font_families_for_source_offset, document_link_target_at_point,
    exact_source_span_offsets, has_exact_rendered_text_caret_for_source_offset,
    has_rendered_block_raw_blank_caret_for_source_offset, nearest_source_span_offsets,
    probe_frame_for_source_offset, rendered_caret_positions_for_source_offset,
    rendered_selection_boxes_for_source_range, tagged_content_fingerprints_at_point,
    tagged_source_span_offset_at_point,
};
use source::*;
use tinymist_std::typst::TypstDocument;
use tinymist_world::debug_loc::SourceSpanOffset;
use typst::{
    World,
    comemo::Track,
    foundations::Repr,
    layout::{Abs, Point},
    model::BibliographyElem,
    syntax::{FileId, LinkedNode, SyntaxKind, is_valid_label_literal_id},
};
use typst_svg::SvgOptions;

const MIN_PNG_PPI: f64 = 36.0;
const MAX_PNG_PPI: f64 = 288.0;
const MAX_PNG_DIMENSION: u32 = 16_384;
const MAX_PNG_PIXELS: u64 = 16_000_000;
const MAX_PNG_BYTES: usize = 16 * 1024 * 1024;
const MAX_PNG_OVERVIEW_PAGES: usize = 8;
const MAX_PNG_OVERVIEW_PPI: f64 = 72.0;
const MAX_PNG_OVERVIEW_PIXELS: u64 = 4_500_000;
const MAX_PNG_OVERVIEW_BASE64_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug)]
struct SpanResolution {
    file_path: String,
    point_offset: usize,
    element_start_offset: usize,
    element_end_offset: usize,
    is_text_like: bool,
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

    pub fn render_page_summary(&self) -> Result<RenderedPageSummary, SourceMappingError> {
        let doc = self.paged_document()?;
        Ok(RenderedPageSummary {
            pages: doc
                .pages()
                .iter()
                .enumerate()
                .map(|(page_index, page)| RenderedPageSummaryItem {
                    page_index,
                    page_size: PageSize {
                        width: page.frame.width().to_pt(),
                        height: page.frame.height().to_pt(),
                    },
                })
                .collect(),
        })
    }

    pub fn render_png_page(
        &self,
        page_index: usize,
        ppi: f64,
    ) -> Result<RenderedPngPage, SourceMappingError> {
        if !ppi.is_finite() || !(MIN_PNG_PPI..=MAX_PNG_PPI).contains(&ppi) {
            return Err(SourceMappingError::new(format!(
                "PNG render PPI must be between {MIN_PNG_PPI:.0} and {MAX_PNG_PPI:.0}"
            )));
        }

        let doc = self.paged_document()?;
        let page = doc.pages().get(page_index).ok_or_else(|| {
            SourceMappingError::new(format!(
                "page index {page_index} is out of range for {} pages",
                doc.pages().len()
            ))
        })?;
        let page_size = PageSize {
            width: page.frame.width().to_pt(),
            height: page.frame.height().to_pt(),
        };
        let (pixel_width, pixel_height) = png_dimensions(page_size, ppi)?;

        let options = typst_render::RenderOptions {
            pixel_per_pt: (ppi / 72.0).into(),
            ..Default::default()
        };
        let pixmap = typst_render::render(page, &options);
        if pixmap.width() != pixel_width || pixmap.height() != pixel_height {
            return Err(SourceMappingError::new(format!(
                "PNG renderer returned {}x{} pixels instead of {pixel_width}x{pixel_height}",
                pixmap.width(),
                pixmap.height()
            )));
        }
        let png = pixmap
            .encode_png()
            .map_err(|err| SourceMappingError::new(format!("failed to encode PNG: {err}")))?;
        if png.len() > MAX_PNG_BYTES {
            return Err(SourceMappingError::new(format!(
                "encoded PNG size {} exceeds the {MAX_PNG_BYTES} byte limit",
                png.len()
            )));
        }

        Ok(RenderedPngPage {
            page_index,
            page_size,
            pixel_width: pixmap.width(),
            pixel_height: pixmap.height(),
            ppi,
            png_base64: STANDARD.encode(png),
        })
    }

    pub fn render_png_overview(
        &self,
        start_page_index: usize,
        page_count: usize,
        ppi: f64,
    ) -> Result<RenderedPngOverview, SourceMappingError> {
        if !(1..=MAX_PNG_OVERVIEW_PAGES).contains(&page_count) {
            return Err(SourceMappingError::new(format!(
                "PNG overview page count must be between 1 and {MAX_PNG_OVERVIEW_PAGES}"
            )));
        }
        if !ppi.is_finite() || !(MIN_PNG_PPI..=MAX_PNG_OVERVIEW_PPI).contains(&ppi) {
            return Err(SourceMappingError::new(format!(
                "PNG overview PPI must be between {MIN_PNG_PPI:.0} and {MAX_PNG_OVERVIEW_PPI:.0}"
            )));
        }
        let doc = self.paged_document()?;
        let total_page_count = doc.pages().len();
        if start_page_index >= total_page_count {
            return Err(SourceMappingError::new(format!(
                "overview start page index {start_page_index} is out of range for {total_page_count} pages"
            )));
        }
        let end_page_index = start_page_index
            .saturating_add(page_count)
            .min(total_page_count);
        let mut aggregate_pixels = 0_u64;
        for page in &doc.pages()[start_page_index..end_page_index] {
            let page_size = PageSize {
                width: page.frame.width().to_pt(),
                height: page.frame.height().to_pt(),
            };
            let (width, height) = png_dimensions(page_size, ppi)?;
            aggregate_pixels = aggregate_pixels
                .checked_add(u64::from(width) * u64::from(height))
                .ok_or_else(|| SourceMappingError::new("PNG overview pixel budget overflow"))?;
            if aggregate_pixels > MAX_PNG_OVERVIEW_PIXELS {
                return Err(SourceMappingError::new(format!(
                    "PNG overview exceeds the {MAX_PNG_OVERVIEW_PIXELS} aggregate pixel limit"
                )));
            }
        }

        let mut pages = Vec::with_capacity(end_page_index - start_page_index);
        let mut aggregate_base64_bytes = 0_usize;
        for page_index in start_page_index..end_page_index {
            let page = self.render_png_page(page_index, ppi)?;
            aggregate_base64_bytes = aggregate_base64_bytes
                .checked_add(page.png_base64.len())
                .ok_or_else(|| SourceMappingError::new("PNG overview byte budget overflow"))?;
            if aggregate_base64_bytes > MAX_PNG_OVERVIEW_BASE64_BYTES {
                return Err(SourceMappingError::new(format!(
                    "PNG overview exceeds the {MAX_PNG_OVERVIEW_BASE64_BYTES} base64 byte limit"
                )));
            }
            pages.push(page);
        }

        Ok(RenderedPngOverview {
            total_page_count,
            pages,
        })
    }

    pub fn bibliography_entries(&self) -> Result<Vec<BibliographyEntry>, SourceMappingError> {
        let document = self.success_document()?;
        Ok(BibliographyElem::keys(document.introspector().track())
            .into_iter()
            .map(|(label, title)| {
                let key = label.resolve().as_str().to_owned();
                let citation_source = if is_valid_label_literal_id(&key) {
                    format!("@{key}")
                } else {
                    format!("#cite(label({}))", key.as_str().repr())
                };
                BibliographyEntry {
                    key,
                    title: title.map(|value| value.to_string()),
                    citation_source,
                }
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
        let rendered_coverage = self.rendered_source_coverage(&doc, &source);
        let tagged_document = self.tagged_document_index(&doc);
        let semantic_fingerprints =
            self.semantic_content_fingerprints_for_source_range(&source, start_offset, end_offset);

        let boxes = rendered_selection_boxes_for_source_range(
            &doc,
            &source,
            &rendered_coverage,
            &tagged_document,
            &semantic_fingerprints,
            start_offset,
            end_offset,
        );

        Ok(boxes)
    }

    pub fn document_target_for_source_offset(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
    ) -> Result<Option<DocumentTarget>, SourceMappingError> {
        self.document_target_for_source_offset_with_context(file_path, source_offset, None)
    }

    pub fn inspect_document_context(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
    ) -> Result<Option<DocumentContext>, SourceMappingError> {
        self.inspect_document_context_with_structural_actions(
            file_path,
            start_offset,
            end_offset,
            false,
        )
    }

    pub fn inspect_document_context_with_structural_actions(
        &self,
        file_path: impl AsRef<Path>,
        start_offset: usize,
        end_offset: usize,
        include_structural_actions: bool,
    ) -> Result<Option<DocumentContext>, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let file_path = self.path_for_id(source.id())?;
        document_context::inspect_document_context_with_structural_actions(
            &source,
            &file_path,
            start_offset,
            end_offset,
            include_structural_actions,
        )
    }

    pub fn document_prefix_range(
        &self,
        file_path: impl AsRef<Path>,
    ) -> Result<SourceRange, SourceMappingError> {
        let world = self.artifact.world();
        let source = world
            .source_by_path(file_path.as_ref())
            .map_err(|err| SourceMappingError::new(format!("failed to resolve source: {err}")))?;
        let Some(doc) = self.artifact.success_doc() else {
            return Err(SourceMappingError::new("compiled artifact has no document"));
        };
        let file_path = self.path_for_id(source.id())?;
        let rendered_coverage = self.rendered_source_coverage(&doc, &source);

        document_prefix_range(&source, &file_path, &rendered_coverage)
    }

    pub fn document_target_for_source_offset_with_context(
        &self,
        file_path: impl AsRef<Path>,
        source_offset: usize,
        context: Option<DocumentTargetContext>,
    ) -> Result<Option<DocumentTarget>, SourceMappingError> {
        let Some(target) = self.resolve_document_target_for_source_offset_with_context(
            file_path,
            source_offset,
            context,
        )?
        else {
            return Ok(None);
        };

        self.promote_semantically_rendered_document_target(target)
            .map(Some)
    }

    fn resolve_document_target_for_source_offset_with_context(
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
        let file_path = self.path_for_id(source.id())?;
        let source_offset = nearest_char_boundary(source.text(), source_offset);
        let root = LinkedNode::new(source.root());
        if let Some(context) = context {
            if let Some(vertical_offset) =
                document_vertical_navigation_offset(&source, &root, source_offset, context)
            {
                let target = self.resolve_document_target_for_source_offset_with_context(
                    &file_path,
                    vertical_offset,
                    Some(context),
                )?;
                if target.is_some() {
                    return Ok(target);
                }
                return (vertical_offset == source.text().len())
                    .then(|| {
                        Ok(DocumentTarget {
                            kind: DocumentTargetKind::Text,
                            range: collapsed_source_range(&source, &file_path, vertical_offset)?,
                            text_edit_range: None,
                            inline_markups: Vec::new(),
                            open_ended: false,
                            placeholder_anchor: false,
                            text_input_planning:
                                source_edit::source_edit_requires_text_input_planning(
                                    &source,
                                    &root,
                                    vertical_offset,
                                ),
                        })
                    })
                    .transpose();
            }

            let rendered_coverage = self.rendered_source_coverage(&doc, &source);
            if context.intent == Some(DocumentTargetIntent::InspectPair) {
                return document_inline_markup_target_for_context(
                    &source,
                    &file_path,
                    &rendered_coverage,
                    &root,
                    context,
                );
            }

            if context.intent == Some(DocumentTargetIntent::Point) {
                return document_point_target_for_source_offset(
                    &source,
                    &file_path,
                    &doc,
                    &rendered_coverage,
                    &root,
                    source_offset,
                    context.selected_start_offset..context.selected_end_offset,
                );
            }

            if context.intent == Some(DocumentTargetIntent::Delete) {
                if let Some(target) = document_deletion_target_for_context(
                    &source,
                    &file_path,
                    &rendered_coverage,
                    &root,
                    context,
                )? {
                    return Ok(Some(target));
                }
            }

            if context.intent == Some(DocumentTargetIntent::Select) {
                return document_selection_target_for_context(
                    &source,
                    &file_path,
                    &doc,
                    &rendered_coverage,
                    &root,
                    source_offset,
                    context,
                );
            }

            if context.intent.is_none() {
                if let Some(target) = document_inline_markup_navigation_boundary_target(
                    &source,
                    &file_path,
                    &root,
                    source_offset,
                    context,
                )? {
                    return Ok(Some(target));
                }

                if let Some(target) = document_open_ended_navigation_boundary_target_for_context(
                    &source,
                    &file_path,
                    &rendered_coverage,
                    &root,
                    source_offset,
                    context,
                )? {
                    return Ok(Some(target));
                }
            }

            if let Some(target) =
                document_structure_entry_target_for_context(&source, &file_path, &root, context)?
            {
                return Ok(Some(target));
            }
        }

        if context.is_none() {
            if let Some(target) = document_inline_markup_text_entry_target_at_offset(
                &source,
                &file_path,
                &root,
                source_offset,
            )? {
                return Ok(Some(target));
            }
        }

        let Some(leaf) = document_target_leaf_at(&root, source_offset) else {
            return Ok(None);
        };

        let has_text_caret = match leaf.kind() {
            SyntaxKind::Text => {
                has_exact_rendered_text_caret_for_source_offset(&doc, &source, source_offset)
            }
            SyntaxKind::RawTrimmed => {
                has_rendered_block_raw_blank_caret_for_source_offset(&doc, &source, source_offset)
            }
            _ => false,
        };
        if has_text_caret {
            return Ok(Some(DocumentTarget {
                kind: DocumentTargetKind::Text,
                range: collapsed_source_range(&source, &file_path, source_offset)?,
                text_edit_range: None,
                inline_markups: document_inline_markups_for_node(&source, &file_path, &leaf)?,
                open_ended: false,
                placeholder_anchor: false,
                text_input_planning: source_edit::source_edit_requires_text_input_planning(
                    &source,
                    &root,
                    source_offset,
                ),
            }));
        }

        let Some(target_node) = document_target_semantic_node_for_node(&leaf) else {
            return Ok(None);
        };
        let rendered_coverage = self.rendered_source_coverage(&doc, &source);
        document_target_for_semantic_node(
            &source,
            &file_path,
            &rendered_coverage,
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
        let file_path = self.path_for_id(source.id())?;
        let rendered_coverage = self.rendered_source_coverage(&doc, &source);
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
            &rendered_coverage,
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
        self.resolve_source_range_at_point_in_files(hit, None)
    }

    pub fn resolve_source_range_at_point_in_files(
        &self,
        hit: PageHit,
        allowed_file_paths: Option<&[String]>,
    ) -> Result<Option<SourceRange>, SourceMappingError> {
        let world = self.artifact.world();
        let doc = self.paged_document()?;
        let Some(page) = doc.pages().get(hit.page_index) else {
            return Ok(None);
        };

        let click = Point::new(Abs::pt(hit.x), Abs::pt(hit.y));
        let tagged_document = self.tagged_paged_document_index(&doc);
        let interaction_sources = allowed_file_paths.map_or_else(
            || {
                self.protocol_source_paths
                    .keys()
                    .filter_map(|id| world.source(*id).ok())
                    .collect::<Vec<_>>()
            },
            |paths| {
                paths
                    .iter()
                    .filter_map(|path| world.source_by_path(Path::new(path)).ok())
                    .collect::<Vec<_>>()
            },
        );
        let interaction_source_ids = interaction_sources
            .iter()
            .map(|source| source.id())
            .collect::<HashSet<FileId>>();
        let raw_exact = exact_source_span_offsets(world, &page.frame, click, None);
        let interaction_exact = raw_exact.filter(|(start, _)| {
            start
                .span
                .id()
                .is_some_and(|id| interaction_source_ids.contains(&id))
        });
        if let Some((start, end)) = interaction_exact
            && let Ok(Some(range)) = self.source_range_for_span_offsets(start, end)
        {
            return Ok(Some(range));
        }

        for fingerprint in
            tagged_content_fingerprints_at_point(&tagged_document, hit.page_index, click)
        {
            let mut matches = Vec::new();
            for source in &interaction_sources {
                matches.extend(
                    self.source_matches_for_semantic_content_fingerprint(source, &fingerprint)
                        .into_iter()
                        .map(|(distance, range)| (distance, source.id(), range)),
                );
            }
            let Some(best_distance) = matches.iter().map(|(distance, _, _)| *distance).min() else {
                continue;
            };
            matches.retain(|(distance, _, _)| *distance == best_distance);
            let mut unique_matches = Vec::new();
            for candidate in matches {
                if !unique_matches.contains(&candidate) {
                    unique_matches.push(candidate);
                }
            }
            let matches = unique_matches;
            if let [(_, source_id, range)] = matches.as_slice() {
                let source = world.source(*source_id).map_err(|error| {
                    SourceMappingError::new(format!("failed to resolve semantic source: {error}"))
                })?;
                return self
                    .source_range_for_offsets(&source, range.clone())
                    .map(Some);
            }
        }

        if let Some(span) = tagged_source_span_offset_at_point(
            world,
            &tagged_document,
            hit.page_index,
            click,
            Some(&interaction_source_ids),
        ) {
            return self.source_range_for_span_offsets(span, span);
        }

        Ok(None)
    }

    pub fn document_link_target_at_point(
        &self,
        hit: PageHit,
    ) -> Result<Option<DocumentLinkTarget>, SourceMappingError> {
        let document = self.paged_document()?;
        let Some(page) = document.pages().get(hit.page_index) else {
            return Ok(None);
        };
        let click = Point::new(Abs::pt(hit.x), Abs::pt(hit.y));
        Ok(document_link_target_at_point(
            &page.frame,
            click,
            |location| document.introspector().position(location),
        ))
    }

    pub fn resolve_nearest_source_range_at_point(
        &self,
        hit: PageHit,
    ) -> Result<Option<SourceRange>, SourceMappingError> {
        self.resolve_nearest_source_range_at_point_in_files(hit, None)
    }

    pub fn resolve_nearest_source_range_at_point_in_files(
        &self,
        hit: PageHit,
        allowed_file_paths: Option<&[String]>,
    ) -> Result<Option<SourceRange>, SourceMappingError> {
        if let Some(exact_range) =
            self.resolve_source_range_at_point_in_files(hit, allowed_file_paths)?
        {
            return Ok(Some(exact_range));
        }

        let world = self.artifact.world();
        let doc = self.paged_document()?;
        let Some(page) = doc.pages().get(hit.page_index) else {
            return Ok(None);
        };
        let allowed_source_ids = allowed_file_paths.map_or_else(
            || self.protocol_source_paths.keys().copied().collect(),
            |paths| {
                paths
                    .iter()
                    .filter_map(|path| world.source_by_path(Path::new(path)).ok())
                    .map(|source| source.id())
                    .collect::<HashSet<FileId>>()
            },
        );
        let click = Point::new(Abs::pt(hit.x), Abs::pt(hit.y));
        let Some((start, end)) =
            nearest_source_span_offsets(world, &page.frame, click, Some(&allowed_source_ids))
        else {
            return Ok(None);
        };

        self.source_range_for_span_offsets(start, end)
    }

    fn source_range_for_span_offsets(
        &self,
        start: SourceSpanOffset,
        end: SourceSpanOffset,
    ) -> Result<Option<SourceRange>, SourceMappingError> {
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
        let file_path = self.path_for_id(file_id)?;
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

fn png_dimensions(page_size: PageSize, ppi: f64) -> Result<(u32, u32), SourceMappingError> {
    let pixel_per_pt = (ppi / 72.0) as f32;
    let pixel_width = (pixel_per_pt * page_size.width as f32).round().max(1.0) as u32;
    let pixel_height = (pixel_per_pt * page_size.height as f32).round().max(1.0) as u32;
    if pixel_width > MAX_PNG_DIMENSION || pixel_height > MAX_PNG_DIMENSION {
        return Err(SourceMappingError::new(format!(
            "PNG render size {pixel_width}x{pixel_height} exceeds the {MAX_PNG_DIMENSION} pixel dimension limit"
        )));
    }
    let pixel_count = u64::from(pixel_width) * u64::from(pixel_height);
    if pixel_count > MAX_PNG_PIXELS {
        return Err(SourceMappingError::new(format!(
            "PNG render size {pixel_width}x{pixel_height} exceeds the {MAX_PNG_PIXELS} pixel limit"
        )));
    }
    Ok((pixel_width, pixel_height))
}
