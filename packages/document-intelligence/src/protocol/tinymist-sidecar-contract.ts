import type {
  BibliographyEntry,
  BibliographyFileInspection,
  ContentPastePlan,
  DocumentContext,
  DocumentEvaluation,
  DocumentHitTarget,
  DocumentHitTargetProvider,
  DocumentIntelligenceProvider,
  DocumentLinkTarget,
  DocumentNode,
  DocumentReuseItem,
  DocumentSelectionLadderRange,
  DocumentStandaloneCopyCandidate,
  DocumentTarget,
  DocumentTargetContext,
  DocumentVisualTarget,
  IncrementalSvgFrame,
  LinkEditorInspection,
  MarkdownPastePlan,
  MermaidEditorInspection,
  PresentationExportModel,
  RenderedHit,
  RenderedPosition,
  RenderedSelectionBox,
  SlideConstructorInsertion,
  SlideDeckInspection,
  SourceCommandPlan,
  SourceEditPlan,
  SourceRange,
  TableEditorInspection,
  TheoremInsertionInspection,
  WorkspaceState,
  WorkspaceValidation
} from '../index'
import type {
  DocumentNodesRequest,
  DocumentReuseItemsRequest,
  DocumentVisualTargetRequest,
  DiscoverSlideConstructorsRequest,
  PrepareContentPasteRequest,
  PrepareDocumentNodeDuplicateRequest,
  PrepareDocumentNodeHierarchyChangeRequest,
  PrepareDocumentNodeMoveRequest,
  PrepareDocumentReuseInsertionRequest,
  PrepareFunctionArgumentMutationRequest,
  PrepareMarkdownPasteRequest,
  PrepareSlideEditRequest,
  PrepareSourceCommandRequest,
  PrepareSourceEditRequest,
  SourceOffsetRequest,
  SourceRangeRequest
} from './sidecar-request'
import type {
  RenderedPageSummary,
  RenderedPngOverview,
  RenderedPngPage,
  RenderedSvgPage
} from './sidecar-rendering'
import type {
  InspectTheoremInsertionRequest,
  LinkEditorRangeRequest,
  MermaidEditorRangeRequest,
  PrepareDocumentSetupRequest,
  PrepareLinkEditRequest,
  PrepareMathInsertionRequest,
  PrepareMermaidEditRequest,
  PreparePackagePrefixRequest,
  PreparePreambleInsertionRequest,
  PrepareTableEditRequest,
  PrepareTheoremInsertionRequest,
  TableEditorRangeRequest
} from './visual-source-tool-requests'

export interface TinymistSidecarProvider
  extends DocumentIntelligenceProvider, DocumentHitTargetProvider {
  compileToSvgPages(): Promise<RenderedSvgPage[]>
  renderPngPage(request: { pageIndex: number; ppi: number }): Promise<RenderedPngPage>
  renderPngOverview(request: {
    startPageIndex: number
    pageCount: number
    ppi: number
  }): Promise<RenderedPngOverview>
  bibliographyEntries(): Promise<BibliographyEntry[]>
  evaluateExpression(expression: string): Promise<DocumentEvaluation>
  compilePresentationModel(): Promise<PresentationExportModel>
  inspectBibliographyFile(source: string): Promise<BibliographyFileInspection>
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
  prepareSourceEdit(request: PrepareSourceEditRequest): Promise<SourceEditPlan>
  prepareSourceCommand(request: PrepareSourceCommandRequest): Promise<SourceCommandPlan | null>
  prepareMarkdownPaste(request: PrepareMarkdownPasteRequest): Promise<MarkdownPastePlan>
  prepareContentPaste(request: PrepareContentPasteRequest): Promise<ContentPastePlan>
  prepareMathInsertion(request: PrepareMathInsertionRequest): Promise<SourceEditPlan>
  inspectTable(request: TableEditorRangeRequest): Promise<TableEditorInspection>
  prepareTableEdit(request: PrepareTableEditRequest): Promise<SourceEditPlan>
  inspectMermaid(request: MermaidEditorRangeRequest): Promise<MermaidEditorInspection>
  prepareMermaidEdit(request: PrepareMermaidEditRequest): Promise<SourceEditPlan>
  inspectSlideDeck(request: { filePath: string }): Promise<SlideDeckInspection>
  discoverSlideConstructors(
    request: DiscoverSlideConstructorsRequest
  ): Promise<SlideConstructorInsertion[]>
  prepareSlideEdit(request: PrepareSlideEditRequest): Promise<SourceCommandPlan | null>
  prepareDocumentSetup(request: PrepareDocumentSetupRequest): Promise<SourceEditPlan>
  preparePreambleInsertion(request: PreparePreambleInsertionRequest): Promise<SourceEditPlan>
  preparePackagePrefix(request: PreparePackagePrefixRequest): Promise<SourceEditPlan>
  inspectTheoremInsertion(
    request: InspectTheoremInsertionRequest
  ): Promise<TheoremInsertionInspection>
  prepareTheoremInsertion(request: PrepareTheoremInsertionRequest): Promise<SourceEditPlan>
  inspectLink(request: LinkEditorRangeRequest): Promise<LinkEditorInspection | null>
  prepareLinkEdit(request: PrepareLinkEditRequest): Promise<SourceEditPlan>
  documentLinkTargetForHit(hit: RenderedHit): Promise<DocumentLinkTarget | null>
  documentTargetForHit(
    hit: RenderedHit,
    mode?: 'exact' | 'nearest',
    allowedFilePaths?: readonly string[]
  ): Promise<DocumentHitTarget | null>
  documentTargetForSourceOffset(request: SourceOffsetRequest): Promise<DocumentTarget | null>
  /** `null` delegates the move to semantic Document navigation. */
  documentTargetForVisualNavigation(
    request: DocumentVisualTargetRequest
  ): Promise<DocumentVisualTarget | null>
  inspectDocumentContext(
    request: SourceRangeRequest & { includeStructuralActions?: boolean }
  ): Promise<DocumentContext | null>
  documentPrefixRange(request: { filePath: string }): Promise<SourceRange>
  labelAttachTargetForSourceOffset(request: SourceOffsetRequest): Promise<DocumentTarget | null>
  renderedPositionsForSourceOffset(request: SourceOffsetRequest): Promise<RenderedPosition[]>
  renderedSelectionBoxesForSourceRange(
    request: SourceRangeRequest
  ): Promise<RenderedSelectionBox[]>
  renderedSelectionBoxesForSourceRanges(request: {
    ranges: SourceRangeRequest[]
  }): Promise<RenderedSelectionBox[][]>
  selectionLadderForSourceRange(
    request: SourceRangeRequest
  ): Promise<DocumentSelectionLadderRange[]>
  standaloneCopyCandidateForSourceRange(
    request: SourceRangeRequest
  ): Promise<DocumentStandaloneCopyCandidate | null>
}

export interface TinymistSidecarClient {
  activateWorkspace?(workspace: Pick<WorkspaceState, 'rootPath' | 'mainFilePath'>): void
  validateWorkspace(request: { workspace: WorkspaceState }, signal?: AbortSignal): Promise<WorkspaceValidation>
  compileToSvgPages(request: { workspace: WorkspaceState }, signal?: AbortSignal): Promise<RenderedSvgPage[]>
  renderPageSummary(request: { workspace: WorkspaceState }, signal?: AbortSignal): Promise<RenderedPageSummary>
  renderPngPage(request: {
    workspace: WorkspaceState
    pageIndex: number
    ppi: number
  }, signal?: AbortSignal): Promise<RenderedPngPage>
  renderPngOverview(request: {
    workspace: WorkspaceState
    startPageIndex: number
    pageCount: number
    ppi: number
  }, signal?: AbortSignal): Promise<RenderedPngOverview>
  bibliographyEntries(request: { workspace: WorkspaceState }): Promise<BibliographyEntry[]>
  evaluateExpression(request: {
    workspace: WorkspaceState
    expression: string
  }, signal?: AbortSignal): Promise<DocumentEvaluation>
  compilePresentationModel(request: {
    workspace: WorkspaceState
  }, signal?: AbortSignal): Promise<PresentationExportModel>
  inspectBibliographyFile(request: {
    workspace: WorkspaceState
    source: string
  }): Promise<BibliographyFileInspection>
  documentNodes(request: {
    workspace: WorkspaceState
  } & DocumentNodesRequest, signal?: AbortSignal): Promise<DocumentNode[]>
  documentReuseItems(request: {
    workspace: WorkspaceState
  } & DocumentReuseItemsRequest): Promise<DocumentReuseItem[]>
  prepareDocumentReuseInsertion(request: {
    workspace: WorkspaceState
  } & PrepareDocumentReuseInsertionRequest): Promise<SourceCommandPlan | null>
  prepareDocumentNodeMove(request: {
    workspace: WorkspaceState
  } & PrepareDocumentNodeMoveRequest): Promise<SourceCommandPlan | null>
  prepareDocumentNodeHierarchyChange(request: {
    workspace: WorkspaceState
  } & PrepareDocumentNodeHierarchyChangeRequest): Promise<SourceCommandPlan | null>
  prepareDocumentNodeDuplicate(request: {
    workspace: WorkspaceState
  } & PrepareDocumentNodeDuplicateRequest): Promise<SourceCommandPlan | null>
  prepareFunctionArgumentMutation(request: {
    workspace: WorkspaceState
  } & PrepareFunctionArgumentMutationRequest): Promise<SourceCommandPlan | null>
  prepareSourceEdit(request: {
    workspace: WorkspaceState
  } & PrepareSourceEditRequest): Promise<SourceEditPlan>
  prepareSourceCommand(request: {
    workspace: WorkspaceState
  } & PrepareSourceCommandRequest): Promise<SourceCommandPlan | null>
  prepareMarkdownPaste(request: {
    workspace: WorkspaceState
  } & PrepareMarkdownPasteRequest): Promise<MarkdownPastePlan>
  prepareContentPaste(request: {
    workspace: WorkspaceState
  } & PrepareContentPasteRequest): Promise<ContentPastePlan>
  prepareMathInsertion(request: {
    workspace: WorkspaceState
  } & PrepareMathInsertionRequest): Promise<SourceEditPlan>
  inspectTable(request: {
    workspace: WorkspaceState
  } & TableEditorRangeRequest): Promise<TableEditorInspection>
  prepareTableEdit(request: {
    workspace: WorkspaceState
  } & PrepareTableEditRequest): Promise<SourceEditPlan>
  inspectMermaid(request: {
    workspace: WorkspaceState
  } & MermaidEditorRangeRequest): Promise<MermaidEditorInspection>
  prepareMermaidEdit(request: {
    workspace: WorkspaceState
  } & PrepareMermaidEditRequest): Promise<SourceEditPlan>
  inspectSlideDeck(request: {
    workspace: WorkspaceState
    filePath: string
  }): Promise<SlideDeckInspection>
  discoverSlideConstructors(request: {
    workspace: WorkspaceState
  } & DiscoverSlideConstructorsRequest): Promise<SlideConstructorInsertion[]>
  prepareSlideEdit(request: {
    workspace: WorkspaceState
  } & PrepareSlideEditRequest): Promise<SourceCommandPlan | null>
  prepareDocumentSetup(request: {
    workspace: WorkspaceState
  } & PrepareDocumentSetupRequest): Promise<SourceEditPlan>
  preparePreambleInsertion(
    request: { workspace: WorkspaceState } & PreparePreambleInsertionRequest
  ): Promise<SourceEditPlan>
  preparePackagePrefix(request: {
    workspace: WorkspaceState
  } & PreparePackagePrefixRequest): Promise<SourceEditPlan>
  inspectTheoremInsertion(request: {
    workspace: WorkspaceState
  } & InspectTheoremInsertionRequest): Promise<TheoremInsertionInspection>
  prepareTheoremInsertion(request: {
    workspace: WorkspaceState
  } & PrepareTheoremInsertionRequest): Promise<SourceEditPlan>
  inspectLink(request: {
    workspace: WorkspaceState
  } & LinkEditorRangeRequest): Promise<LinkEditorInspection | null>
  prepareLinkEdit(request: {
    workspace: WorkspaceState
  } & PrepareLinkEditRequest): Promise<SourceEditPlan>
  compileToIncrementalSvgFrame(request: {
    workspace: WorkspaceState
    full: boolean
    documentTargetProbe?: SourceOffsetRequest
  }): Promise<IncrementalSvgFrame>
  resolveSourceRangeForHit(request: {
    workspace: WorkspaceState
    hit: RenderedHit
    mode?: 'exact' | 'nearest'
    allowedFilePaths?: string[]
  }): Promise<SourceRange | null>
  documentTargetForHit(request: {
    workspace: WorkspaceState
    hit: RenderedHit
    mode?: 'exact' | 'nearest'
    allowedFilePaths?: string[]
  }): Promise<DocumentHitTarget | null>
  documentLinkTargetForHit(request: {
    workspace: WorkspaceState
    hit: RenderedHit
  }): Promise<DocumentLinkTarget | null>
  renderedPositionsForSourceOffset(request: SourceOffsetRequest & {
    workspace: WorkspaceState
  }): Promise<RenderedPosition[]>
  documentTargetForSourceOffset(request: {
    workspace: WorkspaceState
    filePath: string
    offset: number
    context?: DocumentTargetContext
  }): Promise<DocumentTarget | null>
  /** `null` delegates the move to semantic Document navigation. */
  documentTargetForVisualNavigation(
    request: { workspace: WorkspaceState } & DocumentVisualTargetRequest
  ): Promise<DocumentVisualTarget | null>
  inspectDocumentContext(request: {
    workspace: WorkspaceState
  } & SourceRangeRequest & {
    includeStructuralActions?: boolean
  }): Promise<DocumentContext | null>
  documentPrefixRange(request: {
    workspace: WorkspaceState
    filePath: string
  }): Promise<SourceRange>
  labelAttachTargetForSourceOffset(request: SourceOffsetRequest & {
    workspace: WorkspaceState
  }): Promise<DocumentTarget | null>
  renderedSelectionBoxesForSourceRange(request: SourceRangeRequest & {
    workspace: WorkspaceState
  }): Promise<RenderedSelectionBox[]>
  renderedSelectionBoxesForSourceRanges(request: {
    workspace: WorkspaceState
    ranges: Array<{ filePath: string; startOffset: number; endOffset: number }>
  }): Promise<RenderedSelectionBox[][]>
  selectionLadderForSourceRange(request: SourceRangeRequest & {
    workspace: WorkspaceState
  }): Promise<DocumentSelectionLadderRange[]>
  standaloneCopyCandidateForSourceRange(request: SourceRangeRequest & {
    workspace: WorkspaceState
  }): Promise<DocumentStandaloneCopyCandidate | null>
  dispose(): void
}
