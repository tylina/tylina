import type {
  BibliographyEntry,
  BibliographyFileInspection,
  ContentPastePlan,
  DocumentContext,
  DocumentEvaluation,
  DocumentFunctionArgumentMutation,
  DocumentHitTarget,
  DocumentNodeHierarchyDirection,
  DocumentNode,
  DocumentNodeMovePosition,
  DocumentLinkTarget,
  DocumentProgressiveInput,
  DocumentReuseItem,
  DocumentSelectionLadderRange,
  DocumentStandaloneCopyCandidate,
  DocumentSetupModel,
  PackagePrefixModel,
  PresentationExportModel,
  DocumentTarget,
  DocumentTargetContext,
  DocumentVisualNavigationGranularity,
  DocumentVisualTarget,
  IncrementalSvgFrame,
  LinkEditorInspection,
  LinkEditorModel,
  MathConversionMode,
  MathPlacement,
  MermaidEditorInspection,
  MermaidEditorModel,
  MarkdownPastePlan,
  RenderedHit,
  RenderedHitResolutionMode,
  SourceCommandKind,
  SourceCommandPlan,
  SourceEditPlan,
  SourceRange,
  SlideConstructorCandidate,
  SlideConstructorInsertion,
  SlideDeckInspection,
  SlideEditAction,
  TableEditorInspection,
  TableEditorModel,
  TheoremInsertionInspection,
  TheorionBlockKind,
  TheorionVariant,
  WorkspaceState,
  WorkspaceValidation
} from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceApi } from './source-editor-language-service'
import type { EditorSettingsApi } from './editor-settings'
import type { ExportApi } from './export'
import type { TemplateGalleryApi } from './template-gallery'
import type { SymbolPaletteApi } from './symbol-palette'
import type { WorkspacePersistenceApi } from './workspace-persistence'
import type { EditorCommandsApi } from './editor-commands'
import type { EditorToolsApi } from './editor-tools'
import type { WorkspaceHistoryApi } from './workspace-history'
import type { ApplicationLifecycleApi } from './application-lifecycle'
import type { WorkspaceTerminalApi } from './workspace-terminal'
import type { WorkspaceAgentApi } from './workspace-agent'
import type { ApplicationMenuApi } from './application-menu'
import type { PresenterApi } from './presenter'
import type { ContentImportApi } from './content-import'
import type { HelpDocumentsApi } from './help-documents'
import type { ApplicationUpdateApi } from './application-update'

export const SLIDE_CONSTRUCTOR_DISCOVERY_TIMEOUT_MS = 5_000

export const DOCUMENT_INTELLIGENCE_CHANNELS = {
  validateWorkspace: 'tylina:document-intelligence:validate-workspace',
  cancelRequest: 'tylina:document-intelligence:cancel-request',
  compileToSvgPages: 'tylina:document-intelligence:compile-to-svg-pages',
  compilePresentationModel:
    'tylina:document-intelligence:compile-presentation-model',
  evaluateExpression: 'tylina:document-intelligence:evaluate-expression',
  bibliographyEntries: 'tylina:document-intelligence:bibliography-entries',
  inspectBibliographyFile: 'tylina:document-intelligence:inspect-bibliography-file',
  documentNodes: 'tylina:document-intelligence:document-nodes',
  documentReuseItems: 'tylina:document-intelligence:document-reuse-items',
  prepareDocumentReuseInsertion:
    'tylina:document-intelligence:prepare-document-reuse-insertion',
  prepareDocumentNodeMove: 'tylina:document-intelligence:prepare-document-node-move',
  prepareDocumentNodeHierarchyChange:
    'tylina:document-intelligence:prepare-document-node-hierarchy-change',
  prepareDocumentNodeDuplicate:
    'tylina:document-intelligence:prepare-document-node-duplicate',
  prepareFunctionArgumentMutation:
    'tylina:document-intelligence:prepare-function-argument-mutation',
  compileToIncrementalSvgFrame:
    'tylina:document-intelligence:compile-to-incremental-svg-frame',
  prepareSourceEdit: 'tylina:document-intelligence:prepare-source-edit',
  prepareSourceCommand: 'tylina:document-intelligence:prepare-source-command',
  prepareMarkdownPaste: 'tylina:document-intelligence:prepare-markdown-paste',
  prepareContentPaste: 'tylina:document-intelligence:prepare-content-paste',
  prepareMathInsertion: 'tylina:document-intelligence:prepare-math-insertion',
  inspectTable: 'tylina:document-intelligence:inspect-table',
  prepareTableEdit: 'tylina:document-intelligence:prepare-table-edit',
  inspectMermaid: 'tylina:document-intelligence:inspect-mermaid',
  prepareMermaidEdit: 'tylina:document-intelligence:prepare-mermaid-edit',
  inspectSlideDeck: 'tylina:document-intelligence:inspect-slide-deck',
  discoverSlideConstructors:
    'tylina:document-intelligence:discover-slide-constructors',
  prepareSlideEdit: 'tylina:document-intelligence:prepare-slide-edit',
  inspectLink: 'tylina:document-intelligence:inspect-link',
  prepareLinkEdit: 'tylina:document-intelligence:prepare-link-edit',
  prepareDocumentSetup: 'tylina:document-intelligence:prepare-document-setup',
  preparePreambleInsertion:
    'tylina:document-intelligence:prepare-preamble-insertion',
  preparePackagePrefix: 'tylina:document-intelligence:prepare-package-prefix',
  inspectTheoremInsertion: 'tylina:document-intelligence:inspect-theorem-insertion',
  prepareTheoremInsertion: 'tylina:document-intelligence:prepare-theorem-insertion',
  resolveSourceRangeForHit: 'tylina:document-intelligence:resolve-source-range-for-hit',
  documentTargetForHit: 'tylina:document-intelligence:document-target-for-hit',
  documentLinkTargetForHit:
    'tylina:document-intelligence:document-link-target-for-hit',
  renderedPositionsForSourceOffset:
    'tylina:document-intelligence:rendered-positions-for-source-offset',
  renderedSelectionBoxesForSourceRange:
    'tylina:document-intelligence:rendered-selection-boxes-for-source-range',
  renderedSelectionBoxesForSourceRanges:
    'tylina:document-intelligence:rendered-selection-boxes-for-source-ranges',
  selectionLadderForSourceRange:
    'tylina:document-intelligence:selection-ladder-for-source-range',
  standaloneCopyCandidateForSourceRange:
    'tylina:document-intelligence:standalone-copy-candidate-for-source-range',
  documentTargetForSourceOffset:
    'tylina:document-intelligence:document-target-for-source-offset',
  documentTargetForVisualNavigation:
    'tylina:document-intelligence:document-target-for-visual-navigation',
  inspectDocumentContext:
    'tylina:document-intelligence:inspect-document-context',
  documentPrefixRange: 'tylina:document-intelligence:document-prefix-range',
  labelAttachTargetForSourceOffset:
    'tylina:document-intelligence:label-attach-target-for-source-offset'
} as const

export interface RenderedPosition {
  pageIndex: number
  x: number
  y: number
  height: number
  kind: 'text' | 'element'
  occurrenceId?: number
  caretAffinity?: 'upstream' | 'downstream' | 'interior'
}

export interface RenderedSvgPage {
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
  pageOffset?: {
    x: number
    y: number
  }
  svg: string
}

export interface RenderedSelectionBox {
  pageIndex: number
  x: number
  y: number
  width: number
  height: number
}

export interface CompileToSvgPagesRequest {
  requestId?: string
  workspace: WorkspaceState
}

export interface CompilePresentationModelRequest {
  requestId?: string
  workspace: WorkspaceState
}

export interface EvaluateExpressionRequest {
  requestId?: string
  workspace: WorkspaceState
  expression: string
}

export interface ValidateWorkspaceRequest {
  workspace: WorkspaceState
}

export interface BibliographyEntriesRequest {
  workspace: WorkspaceState
}

export interface InspectBibliographyFileRequest extends BibliographyEntriesRequest {
  source: string
}

export interface DocumentNodesRequest extends BibliographyEntriesRequest {
  filePath: string
}

export type DocumentReuseItemsRequest = DocumentNodesRequest

export interface PrepareDocumentReuseInsertionRequest
  extends DocumentReuseItemsRequest {
  itemId: string
  targetSource: string
  startOffset: number
  endOffset: number
}

export interface PrepareDocumentNodeMoveRequest extends DocumentNodesRequest {
  nodeId: string
  targetId: string
  position: DocumentNodeMovePosition
}

export interface PrepareDocumentNodeHierarchyChangeRequest extends DocumentNodesRequest {
  nodeId: string
  direction: DocumentNodeHierarchyDirection
}

export interface PrepareDocumentNodeDuplicateRequest extends DocumentNodesRequest {
  nodeId: string
}

export interface PrepareFunctionArgumentMutationRequest extends DocumentNodesRequest {
  callStartOffset: number
  callEndOffset: number
  mutation: DocumentFunctionArgumentMutation
}

export interface CompileToIncrementalSvgFrameRequest {
  workspace: WorkspaceState
  full: boolean
  documentTargetProbe?: {
    filePath: string
    offset: number
  }
}

export interface PrepareSourceEditRequest {
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
  replacement: string
  documentInput?: DocumentProgressiveInput
}

export interface PrepareSourceCommandRequest {
  source: string
  startOffset: number
  endOffset: number
  command: SourceCommandKind
  value?: string
}

export interface PrepareMarkdownPasteRequest {
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
  markdown: string
  mathConversionMode?: MathConversionMode
}

export interface PrepareContentPasteRequest {
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
  text: string
  mathConversionMode?: MathConversionMode
}

export interface PrepareMathInsertionRequest {
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
  latex: string
  placement: MathPlacement
  mathConversionMode?: MathConversionMode
}

export interface InspectTableRequest {
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
}

export interface PrepareTableEditRequest extends InspectTableRequest {
  model: TableEditorModel
}

export type InspectMermaidRequest = InspectTableRequest

export interface PrepareMermaidEditRequest extends InspectMermaidRequest {
  model: MermaidEditorModel
}

export interface InspectSlideDeckRequest {
  workspace: WorkspaceState
  filePath: string
}

export interface PrepareSlideEditRequest extends InspectSlideDeckRequest {
  action: SlideEditAction
}

export interface DiscoverSlideConstructorsRequest extends InspectSlideDeckRequest {
  candidates: SlideConstructorCandidate[]
  afterLogicalSlideIndex: number | null
}

export type InspectLinkRequest = InspectTableRequest

export interface PrepareLinkEditRequest extends InspectLinkRequest {
  model: LinkEditorModel
}

export interface PrepareDocumentSetupRequest {
  workspace: WorkspaceState
  filePath: string
  model: DocumentSetupModel
}

export interface PreparePreambleInsertionRequest {
  workspace: WorkspaceState
  filePath: string
  preamble: string
}

export interface PreparePackagePrefixRequest {
  workspace: WorkspaceState
  filePath: string
  model: PackagePrefixModel
}

export interface InspectTheoremInsertionRequest {
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
  blockKind: TheorionBlockKind
  numbered: boolean
}

export interface PrepareTheoremInsertionRequest
  extends InspectTheoremInsertionRequest {
  variant?: TheorionVariant
}

export type { IncrementalSvgFrame }

export interface ResolveSourceRangeForHitRequest {
  workspace: WorkspaceState
  hit: RenderedHit
  mode?: RenderedHitResolutionMode
  allowedFilePaths?: string[]
}

export type DocumentTargetForHitRequest = ResolveSourceRangeForHitRequest

export interface RenderedPositionsForSourceOffsetRequest {
  workspace: WorkspaceState
  filePath: string
  offset: number
}

export interface RenderedSelectionBoxesForSourceRangeRequest {
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
}

export interface RenderedSelectionBoxesForSourceRangesRequest {
  workspace: WorkspaceState
  ranges: Array<{ filePath: string; startOffset: number; endOffset: number }>
}

export interface SelectionLadderForSourceRangeRequest {
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
}

export interface StandaloneCopyCandidateForSourceRangeRequest {
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
}

export interface DocumentTargetForSourceOffsetRequest {
  workspace: WorkspaceState
  filePath: string
  offset: number
  context?: DocumentTargetContext
}

export interface DocumentTargetForVisualNavigationRequest {
  workspace: WorkspaceState
  filePath: string
  offset: number
  direction: 'left' | 'right' | 'up' | 'down'
  granularity: DocumentVisualNavigationGranularity
  origin?: Omit<RenderedPosition, 'kind'>
  preferredX?: number
  allowedFilePaths?: string[]
  context?: DocumentTargetContext
}

export interface InspectDocumentContextRequest {
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
  includeStructuralActions?: boolean
}

export interface DocumentPrefixRangeRequest {
  workspace: WorkspaceState
  filePath: string
}

export interface LabelAttachTargetForSourceOffsetRequest {
  workspace: WorkspaceState
  filePath: string
  offset: number
}

export interface DocumentLinkTargetForHitRequest {
  workspace: WorkspaceState
  hit: RenderedHit
}

export interface TylinaApi {
  citationMetadata?: import('./citation-metadata').CitationMetadataApi
  workspaceLinks?: import('./workspace-links').WorkspaceLinksApi
  engineOperations?: import('./engine-operations').EngineOperationsApi
  platform: string
  applicationUpdate: ApplicationUpdateApi
  applicationLifecycle: ApplicationLifecycleApi
  helpDocuments: HelpDocumentsApi
  applicationMenu: ApplicationMenuApi
  presenter: PresenterApi
  contentImport: ContentImportApi
  editorCommands: EditorCommandsApi
  editorTools: EditorToolsApi
  documentIntelligence: {
    activateWorkspace?(workspace: Pick<WorkspaceState, 'rootPath' | 'mainFilePath'>): void
    validateWorkspace(request: ValidateWorkspaceRequest): Promise<WorkspaceValidation>
    cancelRequest(requestId: string): Promise<void>
    compileToSvgPages(request: CompileToSvgPagesRequest): Promise<RenderedSvgPage[]>
    compilePresentationModel(
      request: CompilePresentationModelRequest
    ): Promise<PresentationExportModel>
    evaluateExpression(request: EvaluateExpressionRequest): Promise<DocumentEvaluation>
    bibliographyEntries(request: BibliographyEntriesRequest): Promise<BibliographyEntry[]>
    inspectBibliographyFile(
      request: InspectBibliographyFileRequest
    ): Promise<BibliographyFileInspection>
    documentNodes(request: DocumentNodesRequest): Promise<DocumentNode[]>
    documentReuseItems(request: DocumentReuseItemsRequest): Promise<DocumentReuseItem[]>
    prepareDocumentReuseInsertion(
      request: PrepareDocumentReuseInsertionRequest
    ): Promise<SourceCommandPlan | null>
    prepareDocumentNodeMove(
      request: PrepareDocumentNodeMoveRequest
    ): Promise<SourceCommandPlan | null>
    prepareDocumentNodeHierarchyChange(
      request: PrepareDocumentNodeHierarchyChangeRequest
    ): Promise<SourceCommandPlan | null>
    prepareDocumentNodeDuplicate(
      request: PrepareDocumentNodeDuplicateRequest
    ): Promise<SourceCommandPlan | null>
    prepareFunctionArgumentMutation(
      request: PrepareFunctionArgumentMutationRequest
    ): Promise<SourceCommandPlan | null>
    compileToIncrementalSvgFrame(
      request: CompileToIncrementalSvgFrameRequest
    ): Promise<IncrementalSvgFrame>
    prepareSourceEdit(request: PrepareSourceEditRequest): Promise<SourceEditPlan>
    prepareSourceCommand(
      request: PrepareSourceCommandRequest
    ): Promise<SourceCommandPlan | null>
    prepareMarkdownPaste(request: PrepareMarkdownPasteRequest): Promise<MarkdownPastePlan>
    prepareContentPaste(request: PrepareContentPasteRequest): Promise<ContentPastePlan>
    prepareMathInsertion(request: PrepareMathInsertionRequest): Promise<SourceEditPlan>
    inspectTable(request: InspectTableRequest): Promise<TableEditorInspection>
    prepareTableEdit(request: PrepareTableEditRequest): Promise<SourceEditPlan>
    inspectMermaid(request: InspectMermaidRequest): Promise<MermaidEditorInspection>
    prepareMermaidEdit(request: PrepareMermaidEditRequest): Promise<SourceEditPlan>
    inspectSlideDeck(request: InspectSlideDeckRequest): Promise<SlideDeckInspection>
    discoverSlideConstructors(
      request: DiscoverSlideConstructorsRequest
    ): Promise<SlideConstructorInsertion[]>
    prepareSlideEdit(request: PrepareSlideEditRequest): Promise<SourceCommandPlan | null>
    inspectLink(request: InspectLinkRequest): Promise<LinkEditorInspection | null>
    prepareLinkEdit(request: PrepareLinkEditRequest): Promise<SourceEditPlan>
    prepareDocumentSetup(request: PrepareDocumentSetupRequest): Promise<SourceEditPlan>
    preparePreambleInsertion(
      request: PreparePreambleInsertionRequest
    ): Promise<SourceEditPlan>
    preparePackagePrefix(request: PreparePackagePrefixRequest): Promise<SourceEditPlan>
    inspectTheoremInsertion(
      request: InspectTheoremInsertionRequest
    ): Promise<TheoremInsertionInspection>
    prepareTheoremInsertion(request: PrepareTheoremInsertionRequest): Promise<SourceEditPlan>
    resolveSourceRangeForHit(
      request: ResolveSourceRangeForHitRequest
    ): Promise<SourceRange | null>
    documentTargetForHit(
      request: DocumentTargetForHitRequest
    ): Promise<DocumentHitTarget | null>
    documentLinkTargetForHit(
      request: DocumentLinkTargetForHitRequest
    ): Promise<DocumentLinkTarget | null>
    renderedPositionsForSourceOffset(
      request: RenderedPositionsForSourceOffsetRequest
    ): Promise<RenderedPosition[]>
    renderedSelectionBoxesForSourceRange(
      request: RenderedSelectionBoxesForSourceRangeRequest
    ): Promise<RenderedSelectionBox[]>
    renderedSelectionBoxesForSourceRanges(
      request: RenderedSelectionBoxesForSourceRangesRequest
    ): Promise<RenderedSelectionBox[][]>
    selectionLadderForSourceRange(
      request: SelectionLadderForSourceRangeRequest
    ): Promise<DocumentSelectionLadderRange[]>
    standaloneCopyCandidateForSourceRange(
      request: StandaloneCopyCandidateForSourceRangeRequest
    ): Promise<DocumentStandaloneCopyCandidate | null>
    documentTargetForSourceOffset(
      request: DocumentTargetForSourceOffsetRequest
    ): Promise<DocumentTarget | null>
    /** `null` means the caller must continue with semantic Document navigation. */
    documentTargetForVisualNavigation(
      request: DocumentTargetForVisualNavigationRequest
    ): Promise<DocumentVisualTarget | null>
    inspectDocumentContext(
      request: InspectDocumentContextRequest
    ): Promise<DocumentContext | null>
    documentPrefixRange(request: DocumentPrefixRangeRequest): Promise<SourceRange>
    labelAttachTargetForSourceOffset(
      request: LabelAttachTargetForSourceOffsetRequest
    ): Promise<DocumentTarget | null>
  }
  sourceEditorLanguageService: SourceEditorLanguageServiceApi
  editorSettings: EditorSettingsApi
  export: ExportApi
  workspacePersistence: WorkspacePersistenceApi
  workspaceHistory: WorkspaceHistoryApi
  workspaceGit?: import('./workspace-git').WorkspaceGitApi
  workspaceTerminal: WorkspaceTerminalApi
  documentToolControl: import('./tylina-mcp-control').DocumentToolControlApi
  workspaceAgent: WorkspaceAgentApi
  templateGallery: TemplateGalleryApi
  symbolPalette: SymbolPaletteApi
}
