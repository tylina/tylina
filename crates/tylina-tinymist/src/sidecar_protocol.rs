use crate::{
    BibliographyEntry, BibliographyFileInspection, ContentPastePlan, DocumentContext,
    DocumentEvaluation, DocumentFunctionArgumentMutation, DocumentHitTarget, DocumentLinkTarget,
    DocumentNode, DocumentNodeHierarchyDirection, DocumentNodeMovePosition,
    DocumentProgressiveInput, DocumentReuseItem, DocumentSelectionLadderRange, DocumentSetupModel,
    DocumentStandaloneCopyCandidate, DocumentTarget, DocumentTargetContext,
    DocumentTargetDirection, DocumentVisualNavigationGranularity, DocumentVisualTarget,
    LinkEditorInspection, LinkEditorModel, MarkdownPastePlan, MathConversionMode, MathPlacement,
    MermaidEditorInspection, MermaidEditorModel, PackagePrefixModel, PagePoint,
    PresentationExportModel, RenderedHitResolutionMode, RenderedPageSummary, RenderedPngOverview,
    RenderedPngPage, RenderedSelectionBox, RenderedSvgPage, RenderedVisualNavigationOrigin,
    SlideConstructorCandidate, SlideConstructorInsertion, SlideDeckInspection, SlideEditAction,
    SourceCommandKind, SourceCommandPlan, SourceEditPlan, SourceRange, TableEditorInspection,
    TableEditorModel, TheorionBlockKind, TheorionVariant, WorkspaceValidation,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SidecarRequest {
    pub(crate) workspace: WorkspaceInput,
    pub(crate) query: QueryInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ServeRequest {
    pub(crate) id: Value,
    pub(crate) workspace: WorkspaceInput,
    pub(crate) query: QueryInput,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkspaceInput {
    #[serde(skip)]
    pub(crate) environment: Option<crate::CompilerEnvironment>,
    #[serde(skip)]
    pub(crate) missing_files: Option<crate::world::WorkspaceFileRequests>,
    pub(crate) root_path: String,
    pub(crate) main_file_path: String,
    #[serde(default)]
    pub(crate) allow_workspace_disk: bool,
    #[serde(default)]
    pub(crate) resolve_workspace_files: bool,
    #[serde(default)]
    pub(crate) disk_revision: Option<String>,
    #[serde(default)]
    pub(crate) source_revision: usize,
    #[serde(default)]
    pub(crate) experimental_features: BTreeSet<TypstExperimentalFeature>,
    pub(crate) files: Vec<WorkspaceFileInput>,
    #[serde(default)]
    pub(crate) resources: Vec<WorkspaceResourceInput>,
}

#[derive(Debug, Clone, Copy, Eq, PartialEq, Ord, PartialOrd, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum TypstExperimentalFeature {
    Html,
    A11yExtras,
}

impl TypstExperimentalFeature {
    pub(crate) fn to_typst_feature(self) -> typst::Feature {
        match self {
            Self::Html => typst::Feature::Html,
            Self::A11yExtras => typst::Feature::A11yExtras,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct WorkspaceFileInput {
    pub(crate) path: String,
    pub(crate) contents: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkspaceResourceInput {
    pub(crate) path: String,
    pub(crate) contents_base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SourceRangeInput {
    pub(crate) file_path: String,
    pub(crate) start_offset: usize,
    pub(crate) end_offset: usize,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind")]
pub(crate) enum QueryInput {
    #[serde(rename = "validateWorkspace")]
    ValidateWorkspace,
    #[serde(rename = "compileToSvgPages")]
    CompileToSvgPages,
    #[serde(rename = "renderPageSummary")]
    RenderPageSummary,
    #[serde(rename = "renderPngPage")]
    RenderPngPage {
        #[serde(rename = "pageIndex")]
        page_index: usize,
        ppi: f64,
    },
    #[serde(rename = "renderPngOverview")]
    RenderPngOverview {
        #[serde(rename = "startPageIndex")]
        start_page_index: usize,
        #[serde(rename = "pageCount")]
        page_count: usize,
        ppi: f64,
    },
    #[serde(rename = "bibliographyEntries")]
    BibliographyEntries,
    #[serde(rename = "evaluateExpression")]
    EvaluateExpression { expression: String },
    #[serde(rename = "compilePresentationModel")]
    CompilePresentationModel,
    #[serde(rename = "inspectBibliographyFile")]
    InspectBibliographyFile { source: String },
    #[serde(rename = "documentNodes")]
    DocumentNodes {
        #[serde(rename = "filePath")]
        file_path: String,
    },
    #[serde(rename = "documentReuseItems")]
    DocumentReuseItems {
        #[serde(rename = "filePath")]
        file_path: String,
    },
    #[serde(rename = "prepareDocumentReuseInsertion")]
    PrepareDocumentReuseInsertion {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "itemId")]
        item_id: String,
        #[serde(rename = "targetSource")]
        target_source: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
    },
    #[serde(rename = "prepareDocumentNodeMove")]
    PrepareDocumentNodeMove {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "nodeId")]
        node_id: String,
        #[serde(rename = "targetId")]
        target_id: String,
        position: DocumentNodeMovePosition,
    },
    #[serde(rename = "prepareDocumentNodeHierarchyChange")]
    PrepareDocumentNodeHierarchyChange {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "nodeId")]
        node_id: String,
        direction: DocumentNodeHierarchyDirection,
    },
    #[serde(rename = "prepareDocumentNodeDuplicate")]
    PrepareDocumentNodeDuplicate {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "nodeId")]
        node_id: String,
    },
    #[serde(rename = "prepareFunctionArgumentMutation")]
    PrepareFunctionArgumentMutation {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "callStartOffset")]
        call_start_offset: usize,
        #[serde(rename = "callEndOffset")]
        call_end_offset: usize,
        mutation: DocumentFunctionArgumentMutation,
    },
    #[serde(rename = "compileToIncrementalSvgFrame")]
    CompileToIncrementalSvgFrame {
        full: bool,
        #[serde(rename = "documentTargetProbe", default)]
        document_target_probe: Option<DocumentTargetProbeInput>,
    },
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
        #[serde(default)]
        value: Option<String>,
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
    #[serde(rename = "inspectMermaid")]
    InspectMermaid {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
    },
    #[serde(rename = "inspectSlideDeck")]
    InspectSlideDeck {
        #[serde(rename = "filePath")]
        file_path: String,
    },
    #[serde(rename = "prepareSlideEdit")]
    PrepareSlideEdit {
        #[serde(rename = "filePath")]
        file_path: String,
        action: SlideEditAction,
    },
    #[serde(rename = "discoverSlideConstructors")]
    DiscoverSlideConstructors {
        #[serde(rename = "filePath")]
        file_path: String,
        candidates: Vec<SlideConstructorCandidate>,
        #[serde(rename = "afterLogicalSlideIndex")]
        after_logical_slide_index: Option<usize>,
    },
    #[serde(rename = "prepareMermaidEdit")]
    PrepareMermaidEdit {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        model: MermaidEditorModel,
    },
    #[serde(rename = "prepareDocumentSetup")]
    PrepareDocumentSetup {
        #[serde(rename = "filePath")]
        file_path: String,
        model: DocumentSetupModel,
    },
    #[serde(rename = "preparePreambleInsertion")]
    PreparePreambleInsertion {
        #[serde(rename = "filePath")]
        file_path: String,
        preamble: String,
    },
    #[serde(rename = "preparePackagePrefix")]
    PreparePackagePrefix {
        #[serde(rename = "filePath")]
        file_path: String,
        model: PackagePrefixModel,
    },
    #[serde(rename = "inspectTheoremInsertion")]
    InspectTheoremInsertion {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        #[serde(rename = "blockKind")]
        block_kind: TheorionBlockKind,
        numbered: bool,
    },
    #[serde(rename = "prepareTheoremInsertion")]
    PrepareTheoremInsertion {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        #[serde(rename = "blockKind")]
        block_kind: TheorionBlockKind,
        numbered: bool,
        #[serde(default)]
        variant: Option<TheorionVariant>,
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
    #[serde(rename = "sourceRangesToRenderedSelectionBoxGroups")]
    SourceRangesToRenderedSelectionBoxGroups { ranges: Vec<SourceRangeInput> },
    #[serde(rename = "selectionLadderForSourceRange")]
    SelectionLadderForSourceRange {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
    },
    #[serde(rename = "standaloneCopyCandidateForSourceRange")]
    StandaloneCopyCandidateForSourceRange {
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
    #[serde(rename = "documentTargetForVisualNavigation")]
    DocumentTargetForVisualNavigation {
        #[serde(rename = "filePath")]
        file_path: String,
        offset: usize,
        direction: DocumentTargetDirection,
        granularity: DocumentVisualNavigationGranularity,
        #[serde(default)]
        origin: Option<RenderedVisualNavigationOrigin>,
        #[serde(rename = "preferredX", default)]
        preferred_x: Option<f64>,
        #[serde(rename = "allowedFilePaths", default)]
        allowed_file_paths: Option<Vec<String>>,
        #[serde(default)]
        context: Option<DocumentTargetContext>,
    },
    #[serde(rename = "inspectDocumentContext")]
    InspectDocumentContext {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        #[serde(rename = "includeStructuralActions", default)]
        include_structural_actions: bool,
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
    ResolveSourceRangeForHit {
        hit: RenderedHitInput,
        #[serde(default)]
        mode: RenderedHitResolutionMode,
        #[serde(rename = "allowedFilePaths", default)]
        allowed_file_paths: Option<Vec<String>>,
    },
    #[serde(rename = "documentTargetForHit")]
    DocumentTargetForHit {
        hit: RenderedHitInput,
        #[serde(default)]
        mode: RenderedHitResolutionMode,
        #[serde(rename = "allowedFilePaths", default)]
        allowed_file_paths: Option<Vec<String>>,
    },
    #[serde(rename = "documentLinkTargetForHit")]
    DocumentLinkTargetForHit { hit: RenderedHitInput },
    #[serde(rename = "inspectLink")]
    InspectLink {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
    },
    #[serde(rename = "prepareLinkEdit")]
    PrepareLinkEdit {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "startOffset")]
        start_offset: usize,
        #[serde(rename = "endOffset")]
        end_offset: usize,
        model: LinkEditorModel,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RenderedHitInput {
    pub(crate) page_index: usize,
    pub(crate) page_point: PagePointInput,
}

#[derive(Debug, Deserialize)]
pub(crate) struct PagePointInput {
    pub(crate) x: f64,
    pub(crate) y: f64,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub(crate) enum SidecarResponse {
    WorkspaceValidation {
        #[serde(rename = "workspaceValidation")]
        workspace_validation: WorkspaceValidation,
    },
    RenderedPages {
        pages: Vec<RenderedSvgPage>,
    },
    RenderedPageSummary {
        #[serde(rename = "pageSummary")]
        page_summary: RenderedPageSummary,
    },
    RenderedPngPage {
        #[serde(rename = "pngPage")]
        png_page: RenderedPngPage,
    },
    RenderedPngOverview {
        #[serde(rename = "pngOverview")]
        png_overview: RenderedPngOverview,
    },
    BibliographyEntries {
        #[serde(rename = "bibliographyEntries")]
        bibliography_entries: Vec<BibliographyEntry>,
    },
    DocumentEvaluation {
        #[serde(rename = "documentEvaluation")]
        document_evaluation: DocumentEvaluation,
    },
    PresentationExportModel {
        #[serde(rename = "presentationExportModel")]
        presentation_export_model: PresentationExportModel,
    },
    BibliographyFileInspection {
        #[serde(rename = "bibliographyFileInspection")]
        bibliography_file_inspection: BibliographyFileInspection,
    },
    DocumentNodes {
        #[serde(rename = "documentNodes")]
        document_nodes: Vec<DocumentNode>,
    },
    DocumentReuseItems {
        #[serde(rename = "documentReuseItems")]
        document_reuse_items: Vec<DocumentReuseItem>,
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
    MermaidEditorInspection {
        #[serde(rename = "mermaidEditorInspection")]
        mermaid_editor_inspection: MermaidEditorInspection,
    },
    SlideDeckInspection {
        #[serde(rename = "slideDeckInspection")]
        slide_deck_inspection: SlideDeckInspection,
    },
    SlideConstructors {
        #[serde(rename = "slideConstructors")]
        slide_constructors: Vec<SlideConstructorInsertion>,
    },
    TheoremInsertionInspection {
        #[serde(rename = "theoremInsertionInspection")]
        theorem_insertion_inspection: TheoremInsertionInspection,
    },
    RenderedPositions {
        positions: Vec<PagePoint>,
    },
    RenderedSelectionBoxes {
        boxes: Vec<RenderedSelectionBox>,
    },
    RenderedSelectionBoxGroups {
        #[serde(rename = "boxGroups")]
        box_groups: Vec<Vec<RenderedSelectionBox>>,
    },
    SourceRanges {
        ranges: Vec<DocumentSelectionLadderRange>,
    },
    StandaloneCopyCandidate {
        #[serde(rename = "standaloneCopyCandidate")]
        standalone_copy_candidate: Option<DocumentStandaloneCopyCandidate>,
    },
    SourceRange {
        range: Option<SourceRange>,
    },
    DocumentTarget {
        target: Option<DocumentTarget>,
    },
    DocumentHitTarget {
        #[serde(rename = "documentHitTarget")]
        document_hit_target: Option<DocumentHitTarget>,
    },
    DocumentVisualTarget {
        #[serde(rename = "documentVisualTarget")]
        document_visual_target: Option<DocumentVisualTarget>,
    },
    DocumentContext {
        #[serde(rename = "documentContext")]
        document_context: Option<DocumentContext>,
    },
    DocumentLinkTarget {
        #[serde(rename = "documentLinkTarget")]
        document_link_target: Option<DocumentLinkTarget>,
    },
    LinkEditorInspection {
        #[serde(rename = "linkEditorInspection")]
        link_editor_inspection: Option<LinkEditorInspection>,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TheoremInsertionInspection {
    pub(crate) binding_available: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct IncrementalSvgFrame {
    pub(crate) source_revision: usize,
    pub(crate) page_count: usize,
    pub(crate) frame_kind: IncrementalSvgFrameKind,
    pub(crate) byte_length: usize,
    pub(crate) frame_base64: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) probed_document_target: Option<Option<DocumentTarget>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DocumentTargetProbeInput {
    pub(crate) file_path: String,
    pub(crate) offset: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum IncrementalSvgFrameKind {
    New,
    DiffV1,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub(crate) enum ServeResponse {
    Success { id: Value, result: SidecarResponse },
    Error { id: Value, error: String },
}
