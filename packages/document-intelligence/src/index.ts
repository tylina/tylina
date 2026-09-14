import type { ExperimentalCompilerFeature } from './compiler-features'
export { compilerFeaturesKey, normalizeExperimentalCompilerFeatures, EXPERIMENTAL_COMPILER_FEATURES, type ExperimentalCompilerFeature } from './compiler-features'
export * from './document-input'
export * from './document-inline-markup-break'
export * from './presentation-export'

export interface PagePoint {
  x: number
  y: number
}

export interface RenderedPosition extends PagePoint {
  pageIndex: number
  height: number
  kind: 'text' | 'element'
  /** Query-local compiled occurrence identity. Stable only within this mapping response. */
  occurrenceId?: number
  /** Logical side represented when one source slot has two soft-wrap caret positions. */
  caretAffinity?: 'upstream' | 'downstream' | 'interior'
}

export interface RenderedSelectionBox extends PagePoint {
  pageIndex: number
  width: number
  height: number
}

export interface PageSize {
  width: number
  height: number
}

export interface RenderedHit {
  pageIndex: number
  pagePoint: PagePoint
  pageSize: PageSize
  pageOffset: PagePoint
  renderGeneration: number
  sourceRevision: number
}

export type DocumentLinkTarget =
  | { kind: 'url'; url: string }
  | { kind: 'position'; pageIndex: number; x: number; y: number }

export interface SourcePosition {
  path: string
  offset: number
  line: number
  column: number
}

export interface SourceRange {
  filePath: string
  start: SourcePosition
  end: SourcePosition
}

export interface DocumentSelectionLadderRange extends SourceRange {
  /** A provider-confirmed local or structural boundary used by repeated Select All. */
  selectAllScope?: 'content' | 'structure'
  /** Semantic plain text for external copy; the selected Typst source remains canonical. */
  clipboardText?: string
}

export interface DocumentStandaloneCopyCandidate extends SourceRange {
  /** Semantic plain text for external apps; Typst source remains the rich clipboard form. */
  clipboardText?: string
}

export const DOCUMENT_NODE_KINDS = [
  'heading',
  'paragraph',
  'bulletItem',
  'numberedItem',
  'termItem',
  'equation',
  'figure',
  'table',
  'raw',
  'binding',
  'rule',
  'import',
  'include',
  'code',
  'argument',
  'content',
  'comment',
  'error'
] as const

export type DocumentNodeKind = (typeof DOCUMENT_NODE_KINDS)[number]

export interface DocumentHeading {
  level: number
  title: string
}

export interface DocumentNode {
  id: string
  sourceRevision: number
  parentId?: string
  moveScope: string
  kind: DocumentNodeKind
  preview: string
  argument?: DocumentFunctionArgument
  heading?: DocumentHeading
  range: SourceRange
  movable: boolean
  duplicable: boolean
  insertableBelow: boolean
  children: DocumentNode[]
}

export {
  createDocumentVisualDiffPlan,
  createExternalEditTransitionPlan
} from './external-edit-transition'
export type {
  DocumentVisualDiffPlan,
  ExternalEditTransitionAdditionStyle,
  ExternalEditTransitionFocus,
  ExternalEditTransitionFrame,
  ExternalEditTransitionFrameKind,
  ExternalEditTransitionPlan
} from './external-edit-transition'

export interface DocumentReuseItem {
  id: string
  sourceRevision: number
  callee: string
  summary: string
  range: SourceRange
  occurrenceCount: number
}

export type DocumentNodeMovePosition = 'before' | 'after' | 'inside'
export type DocumentNodeHierarchyDirection = 'indent' | 'outdent'

export interface SourceEditPlan {
  replacement: string
  /** Provider-owned target file contents for a preview on an otherwise blank document. */
  blankPreviewSource?: string
  trailingSeparator?: string
  /** UTF-16 offset inside replacement for a provider-created editable slot. */
  selectionOffset?: number
  /** UTF-16 offsets for an AST-confirmed range that supersedes the requested edit range. */
  replaceStartOffset?: number
  replaceEndOffset?: number
  /** Provider-owned lifecycle for a progressive Document character input. */
  documentInputState?: DocumentProgressiveInputState
}

export const DOCUMENT_PROGRESSIVE_INPUT_KINDS = [
  'strong',
  'emph',
  'raw',
  'escape',
  'heading',
  'list',
  'enum',
  'term'
] as const

export type DocumentProgressiveInputKind =
  (typeof DOCUMENT_PROGRESSIVE_INPUT_KINDS)[number]

export type DocumentProgressiveInputState = 'continue' | 'complete' | 'cancel'

export interface DocumentProgressiveInput {
  kind: DocumentProgressiveInputKind
  /** Exact characters accepted from the platform before canonical escaping. */
  typedText: string
}

export interface MarkdownMathRequirements {
  inline: boolean
  display: boolean
}

export const MATH_CONVERSION_MODES = ['mitex', 'native-typst'] as const

export type MathConversionMode = (typeof MATH_CONVERSION_MODES)[number]

export const MATH_PLACEMENTS = ['inline', 'display'] as const

export type MathPlacement = (typeof MATH_PLACEMENTS)[number]

export const TABLE_PRESETS = ['plain', 'header', 'threeLine', 'striped', 'custom'] as const

export type TablePreset = (typeof TABLE_PRESETS)[number]

export const TABLE_CELL_CONTENT_MODES = ['markup', 'script', 'math'] as const

export type TableCellContentMode = (typeof TABLE_CELL_CONTENT_MODES)[number]

export const TABLE_EDITOR_ISSUE_CODES = [
  'unsynthesized',
  'footer',
  'sizeLimit',
  'generatedCell',
  'repeatedCells',
  'generatedCaption'
] as const

export type TableEditorIssueCode = (typeof TABLE_EDITOR_ISSUE_CODES)[number]

export interface TableEditorSpan {
  row: number
  column: number
  rowspan: number
  colspan: number
}

export interface TableEditorModel {
  columns: number
  rows: string[][]
  cellModes?: TableCellContentMode[][]
  columnTrackOrigins?: Array<number | null>
  /** Session-local identities for preserving exact source cell expressions. */
  cellSourceOrigins?: Array<Array<number | null>>
  spans?: TableEditorSpan[]
  headerRows: number
  preset: TablePreset
  figure: boolean
  caption: string
}

export interface TableEditorInspection {
  model: TableEditorModel
  existing: boolean
  editable: boolean
  structureEditable: boolean
  captionEditable: boolean
  clipboardText?: string
  issue?: TableEditorIssueCode
  range?: SourceRange
}

export interface MermaidEditorModel {
  source: string
}

export interface MermaidEditorInspection {
  model: MermaidEditorModel
  existing: boolean
  range?: SourceRange
}

export type SlideDeckKind = 'touying' | 'polylux' | 'generic'
export type SlideInsertionKind = 'section' | 'subsection' | 'dividedSlide' | 'slide'
export type SlideOutlineKind = 'section' | 'slide'
export type SlideMovePosition = 'before' | 'after'
export type SlideConstructorTextFormat = 'plainText' | 'snippet'

export interface SlideConstructorCandidate {
  label: string
  insertText: string
  insertTextFormat: SlideConstructorTextFormat
}

export interface SlideConstructorInsertion {
  label: string
  source: string
  selectionStartOffset: number
  selectionEndOffset: number
}

export type SlideEditAction =
  | {
      kind: 'insert'
      insertionKind: SlideInsertionKind
      afterLogicalSlideIndex: number | null
    }
  | {
      kind: 'insertConstructor'
      constructor: SlideConstructorInsertion
      afterLogicalSlideIndex: number | null
    }
  | { kind: 'insertSubslide'; logicalSlideIndex: number }
  | { kind: 'duplicate'; logicalSlideIndex: number }
  | { kind: 'delete'; logicalSlideIndex: number }
  | {
      kind: 'move'
      logicalSlideIndex: number
      targetLogicalSlideIndex: number
      position: SlideMovePosition
    }
  | { kind: 'setSpeakerNote'; pageIndex: number; source: string }

export interface SlidePageInspection {
  pageIndex: number
  logicalSlideIndex: number
  overlayIndex: number
  title?: string
  speakerNote?: string
  speakerNoteSource?: string
  speakerNoteRange?: SourceRange
}

export interface SlideLogicalInspection {
  logicalSlideIndex: number
  firstPageIndex: number
  lastPageIndex: number
  subslideCount: number
  canAddSubslide: boolean
  canDuplicate: boolean
  canDelete: boolean
  canMoveEarlier: boolean
  canMoveLater: boolean
  outlineKind: SlideOutlineKind
  title?: string
  range?: SourceRange
  entryCaret?: SourceRange
}

export interface SlideDeckInspection {
  kind: SlideDeckKind
  pages: SlidePageInspection[]
  logicalSlides: SlideLogicalInspection[]
  insertions: SlideInsertionKind[]
  supportsSpeakerNotes: boolean
}

export type LinkEditorDestinationKind = 'url' | 'label'

export interface LinkEditorModel {
  destinationKind: LinkEditorDestinationKind
  destination: string
  title: string
}

export interface LinkEditorInspection {
  model: LinkEditorModel
  range: SourceRange
}

export const PAGE_PAPERS = [
  'a4',
  'a5',
  'usLetter',
  'presentation16x9',
  'presentation4x3'
] as const

export type PagePaper = (typeof PAGE_PAPERS)[number]

export interface DocumentSetupModel {
  includePage: boolean
  includeText: boolean
  includeParagraph: boolean
  paper: PagePaper
  landscape: boolean
  marginHorizontalMm: number
  marginVerticalMm: number
  columns: number
  pageNumbering: boolean
  fontFamily: string
  fontSizePt: number
  justify: boolean
  leadingEm: number
  paragraphSpacingEm: number
  firstLineIndentEm: number
}

export const PACKAGE_PREFIX_PRESETS = [
  'cheq',
  'codly',
  'zebraw',
  'theorion',
  'cetz',
  'fletcher',
  'merman',
  'lovelace'
] as const

export type PackagePrefixPreset = (typeof PACKAGE_PREFIX_PRESETS)[number]

export const THEORION_VARIANTS = ['simple', 'fancy', 'rainbow', 'clouds'] as const
export type TheorionVariant = (typeof THEORION_VARIANTS)[number]

export const THEORION_FRAME_KINDS = [
  'theorem',
  'lemma',
  'corollary',
  'proposition',
  'conjecture',
  'definition',
  'axiom',
  'postulate',
  'assumption',
  'property',
  'remark',
  'note',
  'example',
  'exercise',
  'problem'
] as const

export const THEORION_REASONING_KINDS = [
  'proof',
  'solution',
  'conclusion'
] as const

export const THEORION_CALLOUT_KINDS = [
  'emphasisBlock',
  'quoteBlock',
  'noteBlock',
  'tipBlock',
  'importantBlock',
  'warningBlock',
  'cautionBlock',
  'remarkBlock'
] as const

export const THEORION_BLOCK_KINDS = [
  ...THEORION_FRAME_KINDS,
  ...THEORION_REASONING_KINDS,
  ...THEORION_CALLOUT_KINDS
] as const

export type TheorionFrameKind = (typeof THEORION_FRAME_KINDS)[number]
export type TheorionReasoningKind = (typeof THEORION_REASONING_KINDS)[number]
export type TheorionCalloutKind = (typeof THEORION_CALLOUT_KINDS)[number]
export type TheorionBlockKind = (typeof THEORION_BLOCK_KINDS)[number]

export const ZEBRAW_THEMES = ['default', 'zebra', 'zebraReverse'] as const
export type ZebrawTheme = (typeof ZEBRAW_THEMES)[number]

export const MERMAN_MODES = ['function', 'rawBlocks'] as const
export type MermanMode = (typeof MERMAN_MODES)[number]

export interface PackagePrefixModel {
  preset: PackagePrefixPreset
  theorionVariant: TheorionVariant
  cheqExtras: boolean
  codlyLanguages: boolean
  zebrawTheme: ZebrawTheme
  mermanMode: MermanMode
}

export interface TheoremInsertionInspection {
  bindingAvailable: boolean
}

export interface MarkdownPastePlan {
  source: string
  importedMath: MarkdownMathRequirements
}

export const CONTENT_INPUT_FORMATS = [
  'plain',
  'markdown',
  'typst',
  'html',
  'tex'
] as const

export type ContentInputFormat = (typeof CONTENT_INPUT_FORMATS)[number]

export interface ContentPastePlan {
  detectedFormat: ContentInputFormat
  plainSource: string
  markdownSource: string
  typstSource: string
  texSource?: string | null
  importedMath: MarkdownMathRequirements
}

export type SourceCommandKind =
  | 'toggleStrong'
  | 'toggleEmphasis'
  | 'toggleUnderline'
  | 'toggleRaw'
  | 'toggleHighlight'
  | 'toggleStrikethrough'
  | 'toggleSuperscript'
  | 'toggleSubscript'
  | 'setTextColor'
  | 'increaseHeading'
  | 'decreaseHeading'
  | 'setParagraph'
  | 'setHeading1'
  | 'setHeading2'
  | 'setHeading3'
  | 'setHeading4'
  | 'setHeading5'
  | 'setHeading6'
  | 'setBulletList'
  | 'setNumberedList'
  | 'setTermList'
  | 'deleteBlock'
  | 'insertParagraphBelow'
  | 'finishDocumentParagraphBreak'
  | 'continueList'
  | 'indentList'
  | 'outdentList'
  | 'indentLines'
  | 'outdentLines'
  | 'normalizeOrderedLists'

export interface SourceCommandEdit {
  startOffset: number
  endOffset: number
  replacement: string
}

export interface SourceCommandPlan {
  edits: SourceCommandEdit[]
  selectionStartOffset: number
  selectionEndOffset: number
}

export interface BibliographyEntry {
  key: string
  title?: string
  citationSource: string
}

export interface BibliographyFileEntry {
  key: string
  kind: string
  citationSource: string
  fields: Record<string, string>
}

export interface BibliographyFileInspection {
  entries: BibliographyFileEntry[]
}

export type DocumentTargetKind = 'text' | 'visibleStructure' | 'invisibleSource' | 'providerCoarse'

export type DocumentTargetDirection = 'left' | 'right' | 'up' | 'down'
export type DocumentTargetIntent = 'delete' | 'select' | 'inspectPair' | 'point'

export type DocumentInlineMarkupKind = 'strong' | 'emph' | 'raw'
export type DocumentInlineMarkupMarkerProjection = 'escapedMarkup'

export interface DocumentInlineMarkup {
  kind: DocumentInlineMarkupKind
  range: SourceRange
  openingMarkerRange: SourceRange
  contentRange: SourceRange
  closingMarkerRange: SourceRange
  /** Provider-confirmed strategy for making the canonical markers renderable. */
  markerProjection?: DocumentInlineMarkupMarkerProjection
  /** The first plain-text insertion after the closing marker needs provider planning. */
  exitTextInputPlanning?: boolean
}

export interface DocumentTargetContext {
  selectedStartOffset: number
  selectedEndOffset: number
  originStartOffset?: number | null
  originEndOffset?: number | null
  direction: DocumentTargetDirection
  intent?: DocumentTargetIntent | null
}

export interface DocumentTarget {
  kind: DocumentTargetKind
  range: SourceRange
  /** Exact syntax-backed text leaf that owns a direct-edit caret. */
  textEditRange?: SourceRange
  /** Enclosing inline markup, ordered from the innermost node to the outermost node. */
  inlineMarkups?: DocumentInlineMarkup[]
  openEnded?: boolean
  /** This semantic text slot needs a preview-only caret anchor because it has no glyph. */
  placeholderAnchor?: boolean
  /** The provider must plan the first plain-text insertion at this caret boundary. */
  textInputPlanning?: boolean
}

export interface DocumentHitTarget {
  /** Exact or nearest rendered source owner before semantic target expansion. */
  hitRange: SourceRange
  target: DocumentTarget
}

export interface DocumentVisualTarget {
  target: DocumentTarget
  position: RenderedPosition
  preferredX: number
}

export type DocumentVisualNavigationGranularity =
  | 'character'
  | 'visualLine'
  | 'document'

export type DocumentContextKind =
  | 'paragraph'
  | 'heading'
  | 'bulletList'
  | 'numberedList'
  | 'termList'
  | 'raw'
  | 'math'
  | 'mixed'

export type DocumentContextStyle = 'strong' | 'emphasis' | 'raw'

export type DocumentFunctionArgumentKind =
  | 'positional'
  | 'named'
  | 'spread'
  | 'content'

export interface DocumentFunctionArgument {
  kind: DocumentFunctionArgumentKind
  name?: string
  preview: string
  truncated: boolean
  valuePreview: string
  valueTruncated: boolean
  range: SourceRange
  valueRange: SourceRange
}

export type DocumentFunctionArgumentMutation =
  | {
      kind: 'remove'
      argumentStartOffset: number
      argumentEndOffset: number
    }
  | {
      kind: 'insertNamed'
      name: string
      value: string
    }

export interface DocumentFunctionCallSelection {
  kind: 'functionCall'
  callee: string
  arguments: DocumentFunctionArgument[]
}

export type DocumentSemanticSelection = DocumentFunctionCallSelection

export interface DocumentContextStructuralActions {
  range: SourceRange
  duplicateBelow: boolean
  insertBelow: boolean
  delete: boolean
}

export interface DocumentContext {
  kind: DocumentContextKind
  range: SourceRange
  headingLevel?: number
  styles: DocumentContextStyle[]
  semanticSelection?: DocumentSemanticSelection
  structuralActions?: DocumentContextStructuralActions
}

export interface DocumentIntelligenceProvider {
  resolveSourceRangeForHit(
    hit: RenderedHit,
    mode?: RenderedHitResolutionMode,
    allowedFilePaths?: readonly string[]
  ): Promise<SourceRange | null> | SourceRange | null
}

export interface DocumentHitTargetProvider {
  documentTargetForHit(
    hit: RenderedHit,
    mode?: RenderedHitResolutionMode,
    allowedFilePaths?: readonly string[]
  ): Promise<DocumentHitTarget | null> | DocumentHitTarget | null
}

export type RenderedHitResolutionMode = 'exact' | 'nearest'

export interface WorkspaceFile {
  path: string
  contents: string
}

export interface WorkspaceResource {
  path: string
  kind: 'image' | 'data' | 'bibliography' | 'font' | 'other'
  contentsBase64?: string
}

export interface WorkspaceState {
  /** Compiler configuration, separate from canonical source and its revision. */
  experimentalFeatures?: ExperimentalCompilerFeature[]
  entryModes?: Record<string, number>
  folders?: string[]
  rootPath: string
  mainFilePath: string
  rootAccess?: 'memory' | 'filesystem'
  diskRevision?: string
  filePaths?: string[]
  files: Record<string, WorkspaceFile>
  resources: Record<string, WorkspaceResource>
  sourceRevision: number
  renderGeneration: number
}

export interface RenderedPageMetadata {
  pageIndex: number
  pageSize: PageSize
  pageOffset: PagePoint
}

export interface RenderSnapshot {
  renderGeneration: number
  sourceRevision: number
  pages: RenderedPageMetadata[]
}

export interface IncrementalSvgFrame {
  sourceRevision: number
  pageCount: number
  frameKind: 'new' | 'diff-v1'
  byteLength: number
  frameBase64: string
  probedDocumentTarget?: DocumentTarget | null
}

export interface WorkspaceValidation {
  valid: boolean
  error?: string
  diagnostics?: WorkspaceDiagnostic[]
  diagnosticCount?: number
  diagnosticsTruncated?: boolean
}

export type DocumentEvaluationValue =
  | null
  | boolean
  | number
  | string
  | DocumentEvaluationValue[]
  | { [key: string]: DocumentEvaluationValue }

export interface DocumentEvaluation {
  value: DocumentEvaluationValue
  warnings?: string[]
}

export type WorkspaceDiagnosticSeverity = 'error' | 'warning'

export interface WorkspaceDiagnosticPosition {
  /** Zero-based UTF-16 source offset. */
  offset: number
  /** Zero-based source line. */
  line: number
  /** Zero-based UTF-16 column. */
  column: number
}

export interface WorkspaceDiagnosticRange {
  filePath: string
  start: WorkspaceDiagnosticPosition
  end: WorkspaceDiagnosticPosition
}

export interface WorkspaceDiagnostic {
  severity: WorkspaceDiagnosticSeverity
  message: string
  hints?: string[]
  range?: WorkspaceDiagnosticRange
}

export type SourceRangeResolution =
  | { status: 'resolved'; range: SourceRange }
  | { status: 'no-hit' }
  | { status: 'provider-unavailable' }
  | {
      status: 'stale-render'
      hitRenderGeneration: number
      currentRenderGeneration: number
      hitSourceRevision: number
      currentSourceRevision: number
    }

export type DocumentHitTargetResolution =
  | { status: 'resolved'; result: DocumentHitTarget }
  | { status: 'no-hit' }
  | { status: 'provider-unavailable' }
  | {
      status: 'stale-render'
      hitRenderGeneration: number
      currentRenderGeneration: number
      hitSourceRevision: number
      currentSourceRevision: number
    }

export type RenderedHitInput = RenderedHit & Record<string, unknown>

export function createWorkspaceState({
  rootPath,
  mainFilePath,
  rootAccess,
  diskRevision,
  filePaths, folders, entryModes,
  files,
  resources = {}
}: {
  rootPath: string
  mainFilePath: string
  rootAccess?: WorkspaceState['rootAccess']
  diskRevision?: string
  filePaths?: string[]
  folders?: string[]
  entryModes?: Record<string, number>
  files: Record<string, string>
  resources?: Record<string, WorkspaceResource>
}): WorkspaceState {
  const workspaceFiles = Object.fromEntries(
    Object.entries(files).map(([path, contents]) => [path, { path, contents }])
  )

  return {
    rootPath,
    mainFilePath,
    ...(rootAccess ? { rootAccess } : {}),
    ...(diskRevision ? { diskRevision } : {}),
    ...(filePaths ? { filePaths: [...filePaths] } : {}),
    ...(folders ? { folders: [...folders] } : {}),
    ...(entryModes ? { entryModes: { ...entryModes } } : {}),
    files: workspaceFiles,
    resources,
    sourceRevision: 0,
    renderGeneration: 0
  }
}

export function recordSuccessfulRender(
  workspace: WorkspaceState,
  renderResult: { pages: RenderedPageMetadata[] }
): { workspace: WorkspaceState; snapshot: RenderSnapshot } {
  const renderGeneration = workspace.renderGeneration + 1
  const snapshot: RenderSnapshot = {
    renderGeneration,
    sourceRevision: workspace.sourceRevision,
    pages: renderResult.pages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: { ...page.pageOffset }
    }))
  }

  return {
    workspace: {
      ...workspace,
      renderGeneration
    },
    snapshot
  }
}

export function createRenderedHitForSnapshot(
  snapshot: RenderSnapshot,
  hit: {
    pageIndex: number
    pagePoint: PagePoint
  }
): RenderedHit {
  const page = snapshot.pages.find((candidate) => candidate.pageIndex === hit.pageIndex)

  if (!page) {
    throw new Error(`No rendered page metadata for page ${hit.pageIndex}`)
  }

  return createRenderedHit({
    pageIndex: hit.pageIndex,
    pagePoint: hit.pagePoint,
    pageSize: page.pageSize,
    pageOffset: page.pageOffset,
    renderGeneration: snapshot.renderGeneration,
    sourceRevision: snapshot.sourceRevision
  })
}

const forbiddenRenderedHitFields = [
  'textContent',
  'visibleText',
  'domTextIndex',
  'domTextOffset',
  'svgText',
  'textIndex'
]

export function createRenderedHit(input: RenderedHitInput): RenderedHit {
  for (const field of forbiddenRenderedHitFields) {
    if (field in input) {
      throw new Error(`Rendered hit must not include ${field}`)
    }
  }

  return {
    pageIndex: input.pageIndex,
    pagePoint: { ...input.pagePoint },
    pageSize: { ...input.pageSize },
    pageOffset: { ...input.pageOffset },
    renderGeneration: input.renderGeneration,
    sourceRevision: input.sourceRevision
  }
}

export async function resolveSourceRangeForHit({
  provider,
  hit,
  mode = 'exact',
  allowedFilePaths,
  currentRenderGeneration,
  currentSourceRevision
}: {
  provider: DocumentIntelligenceProvider | null
  hit: RenderedHit
  mode?: RenderedHitResolutionMode
  allowedFilePaths?: readonly string[]
  currentRenderGeneration: number
  currentSourceRevision: number
}): Promise<SourceRangeResolution> {
  if (
    hit.renderGeneration !== currentRenderGeneration ||
    hit.sourceRevision !== currentSourceRevision
  ) {
    return {
      status: 'stale-render',
      hitRenderGeneration: hit.renderGeneration,
      currentRenderGeneration,
      hitSourceRevision: hit.sourceRevision,
      currentSourceRevision
    }
  }

  if (!provider) {
    return { status: 'provider-unavailable' }
  }

  const range = allowedFilePaths
    ? await provider.resolveSourceRangeForHit(hit, mode, allowedFilePaths)
    : await provider.resolveSourceRangeForHit(hit, mode)

  if (!range) {
    return { status: 'no-hit' }
  }

  return { status: 'resolved', range }
}

export async function resolveDocumentTargetForHit({
  provider,
  hit,
  mode = 'exact',
  allowedFilePaths,
  currentRenderGeneration,
  currentSourceRevision
}: {
  provider: DocumentHitTargetProvider | null
  hit: RenderedHit
  mode?: RenderedHitResolutionMode
  allowedFilePaths?: readonly string[]
  currentRenderGeneration: number
  currentSourceRevision: number
}): Promise<DocumentHitTargetResolution> {
  if (
    hit.renderGeneration !== currentRenderGeneration ||
    hit.sourceRevision !== currentSourceRevision
  ) {
    return {
      status: 'stale-render',
      hitRenderGeneration: hit.renderGeneration,
      currentRenderGeneration,
      hitSourceRevision: hit.sourceRevision,
      currentSourceRevision
    }
  }

  if (!provider) {
    return { status: 'provider-unavailable' }
  }

  const result = allowedFilePaths
    ? await provider.documentTargetForHit(hit, mode, allowedFilePaths)
    : await provider.documentTargetForHit(hit, mode)
  return result ? { status: 'resolved', result } : { status: 'no-hit' }
}
