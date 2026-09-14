use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageHit {
    pub page_index: usize,
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RenderedHitResolutionMode {
    #[default]
    Exact,
    Nearest,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind")]
pub enum DocumentLinkTarget {
    #[serde(rename = "url")]
    Url { url: String },
    #[serde(rename = "position")]
    Position {
        #[serde(rename = "pageIndex")]
        page_index: usize,
        x: f64,
        y: f64,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RenderedPositionKind {
    Text,
    Element,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RenderedCaretAffinity {
    Upstream,
    Downstream,
    Interior,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PagePoint {
    pub page_index: usize,
    pub x: f64,
    pub y: f64,
    pub height: f64,
    pub kind: RenderedPositionKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub occurrence_id: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub caret_affinity: Option<RenderedCaretAffinity>,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedVisualNavigationOrigin {
    pub page_index: usize,
    pub x: f64,
    pub y: f64,
    pub height: f64,
}

impl From<PagePoint> for RenderedVisualNavigationOrigin {
    fn from(position: PagePoint) -> Self {
        Self {
            page_index: position.page_index,
            x: position.x,
            y: position.y,
            height: position.height,
        }
    }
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedPageSummaryItem {
    pub page_index: usize,
    pub page_size: PageSize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedPageSummary {
    pub pages: Vec<RenderedPageSummaryItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedPngPage {
    pub page_index: usize,
    pub page_size: PageSize,
    pub pixel_width: u32,
    pub pixel_height: u32,
    pub ppi: f64,
    pub png_base64: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedPngOverview {
    pub total_page_count: usize,
    pub pages: Vec<RenderedPngPage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BibliographyEntry {
    pub key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub citation_source: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BibliographyFileInspection {
    pub entries: Vec<BibliographyFileEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BibliographyFileEntry {
    pub key: String,
    pub kind: String,
    pub citation_source: String,
    pub fields: BTreeMap<String, String>,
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
pub enum DocumentSelectAllScope {
    Content,
    Structure,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentSelectionLadderRange {
    pub file_path: String,
    pub start: SourcePosition,
    pub end: SourcePosition,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub select_all_scope: Option<DocumentSelectAllScope>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clipboard_text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentStandaloneCopyCandidate {
    pub file_path: String,
    pub start: SourcePosition,
    pub end: SourcePosition,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clipboard_text: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum WorkspaceDiagnosticSeverity {
    Error,
    Warning,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDiagnosticPosition {
    /// Zero-based UTF-16 source offset.
    pub offset: usize,
    /// Zero-based source line.
    pub line: usize,
    /// Zero-based UTF-16 column.
    pub column: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDiagnosticRange {
    pub file_path: String,
    pub start: WorkspaceDiagnosticPosition,
    pub end: WorkspaceDiagnosticPosition,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDiagnostic {
    pub severity: WorkspaceDiagnosticSeverity,
    pub message: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub hints: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub range: Option<WorkspaceDiagnosticRange>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceValidation {
    pub valid: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub diagnostics: Vec<WorkspaceDiagnostic>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diagnostic_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diagnostics_truncated: Option<bool>,
}

impl WorkspaceValidation {
    pub fn valid() -> Self {
        Self {
            valid: true,
            error: None,
            diagnostics: Vec::new(),
            diagnostic_count: None,
            diagnostics_truncated: None,
        }
    }

    pub fn failed(error: impl Into<String>) -> Self {
        Self {
            valid: false,
            error: Some(error.into()),
            diagnostics: Vec::new(),
            diagnostic_count: None,
            diagnostics_truncated: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentNodeKind {
    Heading,
    Paragraph,
    BulletItem,
    NumberedItem,
    TermItem,
    Equation,
    Figure,
    Table,
    Raw,
    Binding,
    Rule,
    Import,
    Include,
    Code,
    Argument,
    Content,
    Comment,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentHeading {
    pub level: usize,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentNode {
    pub id: String,
    pub source_revision: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub move_scope: String,
    pub kind: DocumentNodeKind,
    pub preview: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub argument: Option<DocumentFunctionArgument>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub heading: Option<DocumentHeading>,
    pub range: SourceRange,
    pub movable: bool,
    pub duplicable: bool,
    pub insertable_below: bool,
    pub children: Vec<DocumentNode>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentReuseItem {
    pub id: String,
    pub source_revision: usize,
    pub callee: String,
    pub summary: String,
    pub range: SourceRange,
    pub occurrence_count: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentNodeMovePosition {
    Before,
    After,
    Inside,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentNodeHierarchyDirection {
    Indent,
    Outdent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentContextKind {
    Paragraph,
    Heading,
    BulletList,
    NumberedList,
    TermList,
    Raw,
    Math,
    Mixed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentContextStyle {
    Strong,
    Emphasis,
    Raw,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentFunctionArgumentKind {
    Positional,
    Named,
    Spread,
    Content,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentFunctionArgument {
    pub kind: DocumentFunctionArgumentKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub preview: String,
    pub truncated: bool,
    pub value_preview: String,
    pub value_truncated: bool,
    pub range: SourceRange,
    pub value_range: SourceRange,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DocumentFunctionArgumentMutation {
    Remove {
        #[serde(rename = "argumentStartOffset")]
        argument_start_offset: usize,
        #[serde(rename = "argumentEndOffset")]
        argument_end_offset: usize,
    },
    InsertNamed {
        name: String,
        value: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DocumentSemanticSelection {
    FunctionCall {
        callee: String,
        arguments: Vec<DocumentFunctionArgument>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentContextStructuralActions {
    pub range: SourceRange,
    pub duplicate_below: bool,
    pub insert_below: bool,
    pub delete: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentContext {
    pub kind: DocumentContextKind,
    pub range: SourceRange,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub heading_level: Option<usize>,
    pub styles: Vec<DocumentContextStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub semantic_selection: Option<DocumentSemanticSelection>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub structural_actions: Option<DocumentContextStructuralActions>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceEditPlan {
    pub replacement: String,
    /// Provider-owned target file contents for a preview on an otherwise blank document.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blank_preview_source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trailing_separator: Option<String>,
    /// UTF-8 byte offset inside `replacement` for a provider-created editable slot.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub selection_offset: Option<usize>,
    /// UTF-8 offsets for an AST-confirmed range that supersedes the requested edit range.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub replace_start_offset: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub replace_end_offset: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub document_input_state: Option<DocumentProgressiveInputState>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentProgressiveInputKind {
    Strong,
    Emph,
    Raw,
    Escape,
    Heading,
    List,
    Enum,
    Term,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentProgressiveInput {
    pub kind: DocumentProgressiveInputKind,
    pub typed_text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentProgressiveInputState {
    Continue,
    Complete,
    Cancel,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SourceCommandKind {
    ToggleStrong,
    ToggleEmphasis,
    ToggleUnderline,
    ToggleRaw,
    ToggleHighlight,
    ToggleStrikethrough,
    ToggleSuperscript,
    ToggleSubscript,
    SetTextColor,
    IncreaseHeading,
    DecreaseHeading,
    SetParagraph,
    SetHeading1,
    SetHeading2,
    SetHeading3,
    SetHeading4,
    SetHeading5,
    SetHeading6,
    SetBulletList,
    SetNumberedList,
    SetTermList,
    DeleteBlock,
    InsertParagraphBelow,
    FinishDocumentParagraphBreak,
    ContinueList,
    IndentList,
    OutdentList,
    IndentLines,
    OutdentLines,
    NormalizeOrderedLists,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceCommandEdit {
    pub start_offset: usize,
    pub end_offset: usize,
    pub replacement: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceCommandPlan {
    pub edits: Vec<SourceCommandEdit>,
    pub selection_start_offset: usize,
    pub selection_end_offset: usize,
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
    /// Exact syntax-backed text leaf that owns a direct-edit caret.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_edit_range: Option<SourceRange>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub inline_markups: Vec<DocumentInlineMarkup>,
    #[serde(skip_serializing_if = "is_false")]
    pub open_ended: bool,
    /// This semantic text slot has no canonical glyph and needs a preview-only caret anchor.
    #[serde(skip_serializing_if = "is_false")]
    pub placeholder_anchor: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub text_input_planning: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentHitTarget {
    /// The exact or nearest rendered source owner before semantic target expansion.
    pub hit_range: SourceRange,
    pub target: DocumentTarget,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentVisualTarget {
    pub target: DocumentTarget,
    pub position: PagePoint,
    pub preferred_x: f64,
}

fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentInlineMarkupKind {
    Strong,
    Emph,
    Raw,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentInlineMarkupMarkerProjection {
    EscapedMarkup,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentInlineMarkup {
    pub kind: DocumentInlineMarkupKind,
    pub range: SourceRange,
    pub opening_marker_range: SourceRange,
    pub content_range: SourceRange,
    pub closing_marker_range: SourceRange,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marker_projection: Option<DocumentInlineMarkupMarkerProjection>,
    #[serde(skip_serializing_if = "is_false")]
    pub exit_text_input_planning: bool,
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
pub enum DocumentVisualNavigationGranularity {
    Character,
    VisualLine,
    Document,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentTargetIntent {
    Delete,
    Select,
    InspectPair,
    Point,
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
