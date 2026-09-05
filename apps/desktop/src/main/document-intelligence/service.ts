import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type {
  BibliographyEntry,
  ContentPastePlan,
  DocumentContext,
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
  type CompileToIncrementalSvgFrameRequest,
  type CompileToSvgPagesRequest,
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
  validateWorkspace(request: ValidateWorkspaceRequest): Promise<WorkspaceValidation>
  compileToSvgPages(request: CompileToSvgPagesRequest): Promise<RenderedSvgPage[]>
  renderPageSummary(request: { workspace: WorkspaceState }): Promise<RenderedPageSummary>
  renderPngPage(request: {
    workspace: WorkspaceState
    pageIndex: number
    ppi: number
  }): Promise<RenderedPngPage>
  renderPngOverview(request: {
    workspace: WorkspaceState
    startPageIndex: number
    pageCount: number
    ppi: number
  }): Promise<RenderedPngOverview>
  bibliographyEntries(request: BibliographyEntriesRequest): Promise<BibliographyEntry[]>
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
  sidecar: SidecarProcessOptions
): DocumentIntelligenceService {
  const createClient = () =>
    createTinymistSidecarClient({
      ...sidecar,
      ...(process.env.TYLINA_BENCHMARK_SIDECAR_TRACE === '1'
        ? {
            performanceObserver: (sample) => {
              console.log(`${SIDECAR_PERFORMANCE_PREFIX}${JSON.stringify(sample)}`)
            }
          }
        : {})
    })
  const client = createClient()
  const sourceEditClient = createClient()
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
    async validateWorkspace(request) {
      return client.validateWorkspace({ workspace: request.workspace })
    },

    async compileToSvgPages(request) {
      return client.compileToSvgPages({ workspace: request.workspace })
    },

    async renderPageSummary(request) {
      return client.renderPageSummary({ workspace: request.workspace })
    },

    async renderPngPage(request) {
      return client.renderPngPage(request)
    },

    async renderPngOverview(request) {
      return client.renderPngOverview(request)
    },

    async bibliographyEntries(request) {
      return client.bibliographyEntries({ workspace: request.workspace })
    },

    async documentNodes(request) {
      return client.documentNodes(request)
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
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.validateWorkspace, (_event, request) =>
    service.validateWorkspace(request as ValidateWorkspaceRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.compileToSvgPages, (_event, request) =>
    service.compileToSvgPages(request as CompileToSvgPagesRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.bibliographyEntries, (_event, request) =>
    service.bibliographyEntries(request as BibliographyEntriesRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.documentNodes, (_event, request) =>
    service.documentNodes(request as DocumentNodesRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.documentReuseItems, (_event, request) =>
    service.documentReuseItems(request as DocumentReuseItemsRequest)
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentReuseInsertion,
    (_event, request) =>
      service.prepareDocumentReuseInsertion(
        request as PrepareDocumentReuseInsertionRequest
      )
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeMove, (_event, request) =>
    service.prepareDocumentNodeMove(request as PrepareDocumentNodeMoveRequest)
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeHierarchyChange,
    (_event, request) => service.prepareDocumentNodeHierarchyChange(
      request as PrepareDocumentNodeHierarchyChangeRequest
    )
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeDuplicate,
    (_event, request) =>
      service.prepareDocumentNodeDuplicate(request as PrepareDocumentNodeDuplicateRequest)
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.prepareFunctionArgumentMutation,
    (_event, request) =>
      service.prepareFunctionArgumentMutation(
        request as PrepareFunctionArgumentMutationRequest
      )
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.compileToIncrementalSvgFrame,
    (_event, request) =>
      service.compileToIncrementalSvgFrame(request as CompileToIncrementalSvgFrameRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSourceEdit, (_event, request) =>
    service.prepareSourceEdit(request as PrepareSourceEditRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSourceCommand, (_event, request) =>
    service.prepareSourceCommand(request as PrepareSourceCommandRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMarkdownPaste, (_event, request) =>
    service.prepareMarkdownPaste(request as PrepareMarkdownPasteRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareContentPaste, (_event, request) =>
    service.prepareContentPaste(request as PrepareContentPasteRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMathInsertion, (_event, request) =>
    service.prepareMathInsertion(request as PrepareMathInsertionRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectTable, (_event, request) =>
    service.inspectTable(request as InspectTableRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareTableEdit, (_event, request) =>
    service.prepareTableEdit(request as PrepareTableEditRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectMermaid, (_event, request) =>
    service.inspectMermaid(request as InspectMermaidRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMermaidEdit, (_event, request) =>
    service.prepareMermaidEdit(request as PrepareMermaidEditRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectSlideDeck, (_event, request) =>
    service.inspectSlideDeck(request as InspectSlideDeckRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.discoverSlideConstructors, (_event, request) =>
    service.discoverSlideConstructors(request as DiscoverSlideConstructorsRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSlideEdit, (_event, request) =>
    service.prepareSlideEdit(request as PrepareSlideEditRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectLink, (_event, request) =>
    service.inspectLink(request as InspectLinkRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareLinkEdit, (_event, request) =>
    service.prepareLinkEdit(request as PrepareLinkEditRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentSetup, (_event, request) =>
    service.prepareDocumentSetup(request as PrepareDocumentSetupRequest)
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.preparePreambleInsertion,
    (_event, request) =>
      service.preparePreambleInsertion(request as PreparePreambleInsertionRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.preparePackagePrefix, (_event, request) =>
    service.preparePackagePrefix(request as PreparePackagePrefixRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.inspectTheoremInsertion, (_event, request) =>
    service.inspectTheoremInsertion(request as InspectTheoremInsertionRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.prepareTheoremInsertion, (_event, request) =>
    service.prepareTheoremInsertion(request as PrepareTheoremInsertionRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.resolveSourceRangeForHit, (_event, request) =>
    service.resolveSourceRangeForHit(request as ResolveSourceRangeForHitRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForHit, (_event, request) =>
    service.documentTargetForHit(request as DocumentTargetForHitRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.documentLinkTargetForHit, (_event, request) =>
    service.documentLinkTargetForHit(request as DocumentLinkTargetForHitRequest)
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.renderedPositionsForSourceOffset,
    (_event, request) =>
      service.renderedPositionsForSourceOffset(request as RenderedPositionsForSourceOffsetRequest)
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.renderedSelectionBoxesForSourceRange,
    (_event, request) =>
      service.renderedSelectionBoxesForSourceRange(
        request as RenderedSelectionBoxesForSourceRangeRequest
      )
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.renderedSelectionBoxesForSourceRanges,
    (_event, request) => service.renderedSelectionBoxesForSourceRanges(
      request as RenderedSelectionBoxesForSourceRangesRequest
    )
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.selectionLadderForSourceRange,
    (_event, request) =>
      service.selectionLadderForSourceRange(request as SelectionLadderForSourceRangeRequest)
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.standaloneCopyCandidateForSourceRange,
    (_event, request) => service.standaloneCopyCandidateForSourceRange(
      request as StandaloneCopyCandidateForSourceRangeRequest
    )
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForSourceOffset,
    (_event, request) =>
      service.documentTargetForSourceOffset(request as DocumentTargetForSourceOffsetRequest)
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForVisualNavigation,
    (_event, request) => service.documentTargetForVisualNavigation(
      request as DocumentTargetForVisualNavigationRequest
    )
  )
  ipcMain.handle(
    DOCUMENT_INTELLIGENCE_CHANNELS.inspectDocumentContext,
    (_event, request) =>
      service.inspectDocumentContext(request as InspectDocumentContextRequest)
  )
  ipcMain.handle(DOCUMENT_INTELLIGENCE_CHANNELS.documentPrefixRange, (_event, request) =>
    service.documentPrefixRange(request as DocumentPrefixRangeRequest)
  )
  ipcMain.handle(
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
