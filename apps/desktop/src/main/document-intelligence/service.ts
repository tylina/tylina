import { createEngineRequestCancellation } from '../engine-request-cancellation'
import { captureEngineCancellation } from '@tylina/editor-host/engine-cancellation-ipc'
import type { ObserveEngineOperation } from '@tylina/document-intelligence/protocol'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type {
  BibliographyEntry,
  BibliographyFileInspection,
  ContentPastePlan,
  DocumentContext,
  DocumentEvaluation,
  DocumentHitTarget,
  DocumentLinkTarget,
  DocumentNode,
  DocumentReuseItem,
  DocumentSelectionLadderRange,
  DocumentStandaloneCopyCandidate,
  DocumentTarget,
  DocumentVisualTarget,
  LinkEditorInspection,
  MarkdownPastePlan,
  MermaidEditorInspection,
  PresentationExportModel,
  SourceCommandPlan,
  SourceEditPlan,
  SourceRange,
  SlideConstructorInsertion,
  SlideDeckInspection,
  TableEditorInspection,
  TheoremInsertionInspection,
  WorkspaceState,
  WorkspaceValidation
} from '@tylina/document-intelligence'
import {
  createTinymistSidecarClient,
  type RenderedPageSummary,
  type RenderedPngOverview,
  type RenderedPngPage
} from '@tylina/document-intelligence/node'

import {
  DOCUMENT_INTELLIGENCE_CHANNELS,
  SLIDE_CONSTRUCTOR_DISCOVERY_TIMEOUT_MS,
  type BibliographyEntriesRequest,
  type InspectBibliographyFileRequest,
  type CompileToIncrementalSvgFrameRequest,
  type CompilePresentationModelRequest,
  type CompileToSvgPagesRequest,
  type EvaluateExpressionRequest,
  type DocumentLinkTargetForHitRequest,
  type DocumentTargetForHitRequest,
  type DocumentNodesRequest,
  type DocumentReuseItemsRequest,
  type DocumentTargetForSourceOffsetRequest,
  type DocumentTargetForVisualNavigationRequest,
  type DocumentPrefixRangeRequest,
  type LabelAttachTargetForSourceOffsetRequest,
  type InspectTableRequest,
  type InspectDocumentContextRequest,
  type PrepareMarkdownPasteRequest,
  type PrepareContentPasteRequest,
  type PrepareMathInsertionRequest,
  type PrepareTableEditRequest,
  type InspectMermaidRequest,
  type InspectSlideDeckRequest,
  type DiscoverSlideConstructorsRequest,
  type PrepareSlideEditRequest,
  type PrepareMermaidEditRequest,
  type InspectLinkRequest,
  type PrepareLinkEditRequest,
  type PrepareDocumentSetupRequest,
  type PreparePreambleInsertionRequest,
  type PreparePackagePrefixRequest,
  type InspectTheoremInsertionRequest,
  type PrepareTheoremInsertionRequest,
  type PrepareSourceEditRequest,
  type PrepareSourceCommandRequest,
  type PrepareDocumentNodeDuplicateRequest,
  type PrepareDocumentReuseInsertionRequest,
  type PrepareFunctionArgumentMutationRequest,
  type PrepareDocumentNodeHierarchyChangeRequest,
  type PrepareDocumentNodeMoveRequest,
  type RenderedSelectionBox,
  type RenderedSelectionBoxesForSourceRangeRequest,
  type RenderedSelectionBoxesForSourceRangesRequest,
  type IncrementalSvgFrame,
  type RenderedPositionsForSourceOffsetRequest,
  type RenderedPosition,
  type RenderedSvgPage,
  type ResolveSourceRangeForHitRequest,
  type SelectionLadderForSourceRangeRequest,
  type StandaloneCopyCandidateForSourceRangeRequest,
  type ValidateWorkspaceRequest
} from '@tylina/editor-host/document-intelligence'

export interface SidecarProcessOptions {
  command: string
  args: string[]
  cwd?: string
}

type SidecarEnvironment = Record<string, string | undefined>

const SOURCE_COMMAND_WORKSPACE: WorkspaceState = {
  rootPath: '/tylina/source-command',
  mainFilePath: '/tylina/source-command/main.typ',
  sourceRevision: 0,
  renderGeneration: 0,
  files: {},
  resources: {}
}
const SIDECAR_PERFORMANCE_PREFIX = 'TYLINA_SIDECAR_PERFORMANCE '

export interface DocumentIntelligenceService {
  validateWorkspace(request: ValidateWorkspaceRequest, signal?: AbortSignal): Promise<WorkspaceValidation>
  compileToSvgPages(request: CompileToSvgPagesRequest, signal?: AbortSignal): Promise<RenderedSvgPage[]>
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
  bibliographyEntries(request: BibliographyEntriesRequest): Promise<BibliographyEntry[]>
  evaluateExpression(request: {
    workspace: WorkspaceState
    expression: string
  }, signal?: AbortSignal): Promise<DocumentEvaluation>
  compilePresentationModel(request: {
    workspace: WorkspaceState
  }, signal?: AbortSignal): Promise<PresentationExportModel>
  inspectBibliographyFile(
    request: InspectBibliographyFileRequest
  ): Promise<BibliographyFileInspection>
  documentNodes(request: DocumentNodesRequest, signal?: AbortSignal): Promise<DocumentNode[]>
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
  prepareSourceCommand(request: PrepareSourceCommandRequest): Promise<SourceCommandPlan | null>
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
  preparePreambleInsertion(request: PreparePreambleInsertionRequest): Promise<SourceEditPlan>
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
  documentTargetForVisualNavigation(
    request: DocumentTargetForVisualNavigationRequest
  ): Promise<DocumentVisualTarget | null>
  inspectDocumentContext(request: InspectDocumentContextRequest): Promise<DocumentContext | null>
  documentPrefixRange(request: DocumentPrefixRangeRequest): Promise<SourceRange>
  labelAttachTargetForSourceOffset(
    request: LabelAttachTargetForSourceOffsetRequest
  ): Promise<DocumentTarget | null>
  dispose?(): void
}

export interface IpcMainLike {
  handle(
    channel: string,
    handler: (event: unknown, request: unknown) => unknown | Promise<unknown>
  ): void
}

export function createDocumentIntelligenceService(
  sidecar: SidecarProcessOptions,
  observe?: (lane: 'document' | 'commands') => ObserveEngineOperation
): DocumentIntelligenceService {
  const createClient = (lane: 'document' | 'commands' = 'document') =>
    createTinymistSidecarClient({
      ...sidecar,
      observeOperation: observe?.(lane),
      ...(process.env.TYLINA_BENCHMARK_SIDECAR_TRACE === '1'
        ? {
            performanceObserver: (sample) => {
              console.log(`${SIDECAR_PERFORMANCE_PREFIX}${JSON.stringify(sample)}`)
            }
          }
        : {})
    })
  const client = createClient()
  const sourceEditClient = createClient('commands')
  let disposed = false
  let activeSlideAnalysisClient: ReturnType<typeof createClient> | null = null

  async function discoverSlideConstructors(
    request: DiscoverSlideConstructorsRequest
  ): Promise<SlideConstructorInsertion[]> {
    if (disposed) throw new Error('Document intelligence service disposed')
    activeSlideAnalysisClient?.dispose()
    const analysisClient = createClient()
    activeSlideAnalysisClient = analysisClient
    let timeout: ReturnType<typeof setTimeout> | null = null
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        analysisClient.dispose()
        reject(new Error('Slide constructor discovery timed out'))
      }, SLIDE_CONSTRUCTOR_DISCOVERY_TIMEOUT_MS)
    })
    try {
      return await Promise.race([
        analysisClient.discoverSlideConstructors(request),
        timeoutPromise
      ])
    } finally {
      if (timeout) clearTimeout(timeout)
      if (activeSlideAnalysisClient === analysisClient) {
        activeSlideAnalysisClient = null
      }
      analysisClient.dispose()
    }
  }

  return {
    async validateWorkspace(request, signal) {
      return client.validateWorkspace({ workspace: request.workspace }, signal)
    },

    async compileToSvgPages(request, signal) {
      return client.compileToSvgPages({ workspace: request.workspace }, signal)
    },

    async renderPageSummary(request, signal) {
      return client.renderPageSummary({ workspace: request.workspace }, signal)
    },

    async renderPngPage(request, signal) {
      return client.renderPngPage(request, signal)
    },

    async renderPngOverview(request, signal) {
      return client.renderPngOverview(request, signal)
    },

    async bibliographyEntries(request) {
      return client.bibliographyEntries({ workspace: request.workspace })
    },

    async evaluateExpression(request, signal) {
      return client.evaluateExpression(request, signal)
    },

    async compilePresentationModel(request, signal) {
      return client.compilePresentationModel(request, signal)
    },

    async inspectBibliographyFile(request) {
      return client.inspectBibliographyFile(request)
    },

    async documentNodes(request, signal) {
      return client.documentNodes(request, signal)
    },

    async documentReuseItems(request) {
      return client.documentReuseItems(request)
    },

    async prepareDocumentReuseInsertion(request) {
      return client.prepareDocumentReuseInsertion(request)
    },

    async prepareDocumentNodeMove(request) {
      return client.prepareDocumentNodeMove(request)
    },

    async prepareDocumentNodeHierarchyChange(request) {
      return client.prepareDocumentNodeHierarchyChange(request)
    },

    async prepareDocumentNodeDuplicate(request) {
      return client.prepareDocumentNodeDuplicate(request)
    },

    async prepareFunctionArgumentMutation(request) {
      return client.prepareFunctionArgumentMutation(request)
    },

    async compileToIncrementalSvgFrame(request) {
      return client.compileToIncrementalSvgFrame({
        workspace: request.workspace,
        full: request.full,
        documentTargetProbe: request.documentTargetProbe
      })
    },

    async prepareSourceEdit(request) {
      return sourceEditClient.prepareSourceEdit({
        workspace: request.workspace,
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset,
        replacement: request.replacement,
        documentInput: request.documentInput
      })
    },

    async prepareSourceCommand(request) {
      return sourceEditClient.prepareSourceCommand({
        workspace: SOURCE_COMMAND_WORKSPACE,
        source: request.source,
        startOffset: request.startOffset,
        endOffset: request.endOffset,
        command: request.command,
        value: request.value
      })
    },

    async prepareMarkdownPaste(request) {
      return client.prepareMarkdownPaste(request)
    },

    async prepareContentPaste(request) {
      return client.prepareContentPaste(request)
    },

    async prepareMathInsertion(request) {
      return client.prepareMathInsertion(request)
    },

    async inspectTable(request) {
      return client.inspectTable(request)
    },

    async prepareTableEdit(request) {
      return client.prepareTableEdit(request)
    },

    async inspectMermaid(request) {
      return client.inspectMermaid(request)
    },

    async prepareMermaidEdit(request) {
      return client.prepareMermaidEdit(request)
    },

    async inspectSlideDeck(request) {
      return client.inspectSlideDeck(request)
    },

    discoverSlideConstructors,

    async prepareSlideEdit(request) {
      return client.prepareSlideEdit(request)
    },

    async inspectLink(request) {
      return client.inspectLink(request)
    },

    async prepareLinkEdit(request) {
      return client.prepareLinkEdit(request)
    },

    async prepareDocumentSetup(request) {
      return client.prepareDocumentSetup(request)
    },

    async preparePreambleInsertion(request) {
      return client.preparePreambleInsertion(request)
    },

    async preparePackagePrefix(request) {
      return client.preparePackagePrefix(request)
    },

    async inspectTheoremInsertion(request) {
      return client.inspectTheoremInsertion(request)
    },

    async prepareTheoremInsertion(request) {
      return client.prepareTheoremInsertion(request)
    },

    async resolveSourceRangeForHit(request) {
      return client.resolveSourceRangeForHit({
        workspace: request.workspace,
        hit: request.hit,
        mode: request.mode,
        ...(request.allowedFilePaths
          ? { allowedFilePaths: request.allowedFilePaths }
          : {})
      })
    },

    async documentTargetForHit(request) {
      return client.documentTargetForHit({
        workspace: request.workspace,
        hit: request.hit,
        mode: request.mode,
        ...(request.allowedFilePaths
          ? { allowedFilePaths: request.allowedFilePaths }
          : {})
      })
    },

    async documentLinkTargetForHit(request) {
      return client.documentLinkTargetForHit({
        workspace: request.workspace,
        hit: request.hit
      })
    },

    async renderedPositionsForSourceOffset(request) {
      return client.renderedPositionsForSourceOffset({
        workspace: request.workspace,
        filePath: request.filePath,
        offset: request.offset
      })
    },

    async renderedSelectionBoxesForSourceRange(request) {
      return client.renderedSelectionBoxesForSourceRange({
        workspace: request.workspace,
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset
      })
    },

    async renderedSelectionBoxesForSourceRanges(request) {
      return client.renderedSelectionBoxesForSourceRanges(request)
    },

    async selectionLadderForSourceRange(request) {
      return client.selectionLadderForSourceRange({
        workspace: request.workspace,
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset
      })
    },

    async standaloneCopyCandidateForSourceRange(request) {
      return client.standaloneCopyCandidateForSourceRange({
        workspace: request.workspace,
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset
      })
    },

    async documentTargetForSourceOffset(request) {
      return client.documentTargetForSourceOffset({
        workspace: request.workspace,
        filePath: request.filePath,
        offset: request.offset,
        context: request.context
      })
    },

    async documentTargetForVisualNavigation(request) {
      return client.documentTargetForVisualNavigation({
        workspace: request.workspace,
        filePath: request.filePath,
        offset: request.offset,
        direction: request.direction,
        granularity: request.granularity,
        origin: request.origin,
        preferredX: request.preferredX,
        allowedFilePaths: request.allowedFilePaths,
        context: request.context
      })
    },

    async inspectDocumentContext(request) {
      return client.inspectDocumentContext({
        workspace: request.workspace,
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset,
        includeStructuralActions: request.includeStructuralActions
      })
    },

    async documentPrefixRange(request) {
      return client.documentPrefixRange({
        workspace: request.workspace,
        filePath: request.filePath
      })
    },

    async labelAttachTargetForSourceOffset(request) {
      return client.labelAttachTargetForSourceOffset({
        workspace: request.workspace,
        filePath: request.filePath,
        offset: request.offset
      })
    },

    dispose() {
      disposed = true
      activeSlideAnalysisClient?.dispose()
      activeSlideAnalysisClient = null
      client.dispose()
      sourceEditClient.dispose()
    }
  }
}

export function registerDocumentIntelligenceIpc(
  ipcMain: IpcMainLike,
  service: DocumentIntelligenceService
): void {
  const handle: IpcMainLike['handle'] = (channel, handler) => {
    ipcMain.handle(channel, (event, request) => captureEngineCancellation(() => handler(event, request)))
  }
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.validateWorkspace, (_event, request) =>
    service.validateWorkspace(request as ValidateWorkspaceRequest)
  )
  const requests = createEngineRequestCancellation()
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.cancelRequest, (event, requestId) => requests.cancel(event, requestId as string))
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.compileToSvgPages, (event, request) => {
    const message = request as CompileToSvgPagesRequest
    return requests.run(event, message.requestId, (signal) => service.compileToSvgPages(message, signal))
  })
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.compilePresentationModel, (event, request) => {
    const message = request as CompilePresentationModelRequest
    return requests.run(event, message.requestId, (signal) =>
      service.compilePresentationModel(message, signal))
  })
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.evaluateExpression, (event, request) => {
    const message = request as EvaluateExpressionRequest
    return requests.run(event, message.requestId, (signal) =>
      service.evaluateExpression(message, signal))
  })
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.bibliographyEntries, (_event, request) =>
    service.bibliographyEntries(request as BibliographyEntriesRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectBibliographyFile, (_event, request) =>
    service.inspectBibliographyFile(request as InspectBibliographyFileRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.documentNodes, (_event, request) =>
    service.documentNodes(request as DocumentNodesRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.documentReuseItems, (_event, request) =>
    service.documentReuseItems(request as DocumentReuseItemsRequest)
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentReuseInsertion,
    (_event, request) =>
      service.prepareDocumentReuseInsertion(
        request as PrepareDocumentReuseInsertionRequest
      )
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeMove, (_event, request) =>
    service.prepareDocumentNodeMove(request as PrepareDocumentNodeMoveRequest)
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeHierarchyChange,
    (_event, request) => service.prepareDocumentNodeHierarchyChange(
      request as PrepareDocumentNodeHierarchyChangeRequest
    )
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeDuplicate,
    (_event, request) =>
      service.prepareDocumentNodeDuplicate(request as PrepareDocumentNodeDuplicateRequest)
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.prepareFunctionArgumentMutation,
    (_event, request) =>
      service.prepareFunctionArgumentMutation(
        request as PrepareFunctionArgumentMutationRequest
      )
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.compileToIncrementalSvgFrame,
    (_event, request) =>
      service.compileToIncrementalSvgFrame(request as CompileToIncrementalSvgFrameRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSourceEdit, (_event, request) =>
    service.prepareSourceEdit(request as PrepareSourceEditRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSourceCommand, (_event, request) =>
    service.prepareSourceCommand(request as PrepareSourceCommandRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMarkdownPaste, (_event, request) =>
    service.prepareMarkdownPaste(request as PrepareMarkdownPasteRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareContentPaste, (_event, request) =>
    service.prepareContentPaste(request as PrepareContentPasteRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMathInsertion, (_event, request) =>
    service.prepareMathInsertion(request as PrepareMathInsertionRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectTable, (_event, request) =>
    service.inspectTable(request as InspectTableRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareTableEdit, (_event, request) =>
    service.prepareTableEdit(request as PrepareTableEditRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectMermaid, (_event, request) =>
    service.inspectMermaid(request as InspectMermaidRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMermaidEdit, (_event, request) =>
    service.prepareMermaidEdit(request as PrepareMermaidEditRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectSlideDeck, (_event, request) =>
    service.inspectSlideDeck(request as InspectSlideDeckRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.discoverSlideConstructors, (_event, request) =>
    service.discoverSlideConstructors(request as DiscoverSlideConstructorsRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSlideEdit, (_event, request) =>
    service.prepareSlideEdit(request as PrepareSlideEditRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectLink, (_event, request) =>
    service.inspectLink(request as InspectLinkRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareLinkEdit, (_event, request) =>
    service.prepareLinkEdit(request as PrepareLinkEditRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentSetup, (_event, request) =>
    service.prepareDocumentSetup(request as PrepareDocumentSetupRequest)
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.preparePreambleInsertion,
    (_event, request) =>
      service.preparePreambleInsertion(request as PreparePreambleInsertionRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.preparePackagePrefix, (_event, request) =>
    service.preparePackagePrefix(request as PreparePackagePrefixRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectTheoremInsertion, (_event, request) =>
    service.inspectTheoremInsertion(request as InspectTheoremInsertionRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareTheoremInsertion, (_event, request) =>
    service.prepareTheoremInsertion(request as PrepareTheoremInsertionRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.resolveSourceRangeForHit, (_event, request) =>
    service.resolveSourceRangeForHit(request as ResolveSourceRangeForHitRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForHit, (_event, request) =>
    service.documentTargetForHit(request as DocumentTargetForHitRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.documentLinkTargetForHit, (_event, request) =>
    service.documentLinkTargetForHit(request as DocumentLinkTargetForHitRequest)
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.renderedPositionsForSourceOffset,
    (_event, request) =>
      service.renderedPositionsForSourceOffset(request as RenderedPositionsForSourceOffsetRequest)
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.renderedSelectionBoxesForSourceRange,
    (_event, request) =>
      service.renderedSelectionBoxesForSourceRange(
        request as RenderedSelectionBoxesForSourceRangeRequest
      )
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.renderedSelectionBoxesForSourceRanges,
    (_event, request) => service.renderedSelectionBoxesForSourceRanges(
      request as RenderedSelectionBoxesForSourceRangesRequest
    )
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.selectionLadderForSourceRange,
    (_event, request) =>
      service.selectionLadderForSourceRange(request as SelectionLadderForSourceRangeRequest)
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.standaloneCopyCandidateForSourceRange,
    (_event, request) => service.standaloneCopyCandidateForSourceRange(
      request as StandaloneCopyCandidateForSourceRangeRequest
    )
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForSourceOffset,
    (_event, request) =>
      service.documentTargetForSourceOffset(request as DocumentTargetForSourceOffsetRequest)
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForVisualNavigation,
    (_event, request) => service.documentTargetForVisualNavigation(
      request as DocumentTargetForVisualNavigationRequest
    )
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.inspectDocumentContext,
    (_event, request) =>
      service.inspectDocumentContext(request as InspectDocumentContextRequest)
  )
  handle(DOCUMENT_INTELLIGENCE_CHANNELS.documentPrefixRange, (_event, request) =>
    service.documentPrefixRange(request as DocumentPrefixRangeRequest)
  )
  handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.labelAttachTargetForSourceOffset,
    (_event, request) =>
      service.labelAttachTargetForSourceOffset(
        request as LabelAttachTargetForSourceOffsetRequest
      )
  )
}

export function createDefaultSidecarProcessOptions(
  startPath = process.cwd(),
  env: SidecarEnvironment = process.env,
  runtime: {
    resourcesPath?: string
    platform?: NodeJS.Platform
  } = {}
): SidecarProcessOptions {
  const repoRoot = findRepoRoot(startPath)
  const explicitSidecar = env.TYLINA_TINYMIST_SIDECAR?.trim()
  if (explicitSidecar) {
    return {
      command: explicitSidecar,
      args: ['--serve'],
      cwd: repoRoot
    }
  }

  const executable = (runtime.platform ?? process.platform) === 'win32'
    ? 'tylina-tinymist.exe'
    : 'tylina-tinymist'
  const resourcesPath = runtime.resourcesPath ?? readElectronResourcesPath()
  const packagedBinaryPath = resourcesPath
    ? join(resourcesPath, 'runtime', executable)
    : null

  if (packagedBinaryPath && existsSync(packagedBinaryPath)) {
    return {
      command: packagedBinaryPath,
      args: ['--serve'],
      cwd: repoRoot
    }
  }

  const profile = env.TYLINA_TINYMIST_PROFILE === 'debug' ? 'debug' : 'release'
  const builtBinaryPath = join(repoRoot, 'target', profile, executable)
  if (profile === 'release' && existsSync(builtBinaryPath)) {
    return {
      command: builtBinaryPath,
      args: ['--serve'],
      cwd: repoRoot
    }
  }
  const profileArgs = profile === 'release' ? ['--release'] : []
  return {
    command: 'cargo',
    args: ['run', '--quiet', ...profileArgs, '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRoot
  }
}

function readElectronResourcesPath(): string | undefined {
  return (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
}

function findRepoRoot(startPath: string): string {
  let currentPath = startPath

  while (true) {
    if (existsSync(join(currentPath, 'Cargo.toml'))) {
      return currentPath
    }

    const parentPath = dirname(currentPath)
    if (parentPath === currentPath) {
      return startPath
    }

    currentPath = parentPath
  }
}
