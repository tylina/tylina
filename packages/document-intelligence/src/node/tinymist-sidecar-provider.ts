import type {
  BibliographyEntry,
  ContentPastePlan,
  DocumentContext,
  DocumentLinkTarget,
  DocumentNode,
  DocumentReuseItem,
  DocumentSelectionLadderRange,
  DocumentTarget,
  DocumentTargetContext,
  DocumentVisualTarget,
  DocumentIntelligenceProvider,
  IncrementalSvgFrame,
  LinkEditorInspection,
  MarkdownPastePlan,
  MermaidEditorInspection,
  RenderedPosition,
  RenderedSelectionBox,
  RenderedHit,
  SourceCommandPlan,
  SourceEditPlan,
  SourceRange,
  TableEditorInspection,
  TheoremInsertionInspection,
  WorkspaceState,
  WorkspaceValidation
} from '../index'
import type {
  MermaidEditorRangeRequest,
  InspectTheoremInsertionRequest,
  LinkEditorRangeRequest,
  PrepareLinkEditRequest,
  PrepareDocumentSetupRequest,
  PreparePreambleInsertionRequest,
  PreparePackagePrefixRequest,
  PrepareMathInsertionRequest,
  PrepareMermaidEditRequest,
  PrepareTableEditRequest,
  PrepareTheoremInsertionRequest,
  TableEditorRangeRequest
} from './visual-source-tool-requests'
export type {
  MermaidEditorRangeRequest,
  InspectTheoremInsertionRequest,
  LinkEditorRangeRequest,
  PrepareLinkEditRequest,
  PrepareDocumentSetupRequest,
  PreparePreambleInsertionRequest,
  PreparePackagePrefixRequest,
  PrepareMathInsertionRequest,
  PrepareMermaidEditRequest,
  PrepareTableEditRequest,
  PrepareTheoremInsertionRequest,
  TableEditorRangeRequest
} from './visual-source-tool-requests'
import {
  convertDocumentContextResponse,
  convertDocumentTargetResponse,
  convertSourceCommandPlanResponse,
  convertSourceRangeResponse,
  convertSelectionLadderRangesResponse,
  expectBibliographyEntries,
  expectContentPastePlan,
  expectDocumentLinkTarget,
  expectDocumentNodes,
  expectDocumentReuseItems,
  expectIncrementalSvgFrame,
  expectLinkEditorInspection,
  expectMarkdownPastePlan,
  expectMermaidEditorInspection,
  expectRenderedPositions,
  expectRenderedSelectionBoxes,
  expectRenderedSelectionBoxGroups,
  expectRenderedPngPage,
  expectRenderedPngOverview,
  expectRenderedPageSummary,
  expectRenderedSvgPages,
  expectTableEditorInspection,
  expectTheoremInsertionInspection,
  expectWorkspaceValidation,
  requireSourceRange
} from './sidecar-response'
import {
  createSidecarRequest,
  type DocumentNodesRequest,
  type DocumentVisualTargetRequest,
  type DocumentReuseItemsRequest,
  type PrepareContentPasteRequest,
  type PrepareMarkdownPasteRequest,
  type PrepareSourceCommandRequest,
  type PrepareSourceEditRequest,
  type PrepareDocumentNodeDuplicateRequest,
  type PrepareDocumentReuseInsertionRequest,
  type PrepareFunctionArgumentMutationRequest,
  type PrepareDocumentNodeHierarchyChangeRequest,
  type PrepareDocumentNodeMoveRequest,
  type SidecarQuery,
  type SidecarRequest,
  type SourceOffsetRequest,
  type SourceRangeRequest
} from './sidecar-request'
export type {
  PrepareContentPasteRequest,
  DocumentNodesRequest,
  DocumentReuseItemsRequest,
  PrepareMarkdownPasteRequest,
  PrepareSourceCommandRequest,
  PrepareSourceEditRequest,
  PrepareDocumentNodeDuplicateRequest,
  PrepareDocumentReuseInsertionRequest,
  PrepareFunctionArgumentMutationRequest,
  PrepareDocumentNodeMoveRequest,
  SourceOffsetRequest,
  SourceRangeRequest
} from './sidecar-request'
import { convertSourceEditPlanResponse } from './source-edit-plan-response'
import { queryDocumentVisualTarget } from './document-visual-target-query'
import { runSidecarProcess } from './sidecar-process'
import {
  createRestartingSidecarTransport,
  type SidecarTransportPerformanceObserver
} from './restarting-sidecar-transport'
import type {
  RenderedPageSummary,
  RenderedPngOverview,
  RenderedPngPage,
  RenderedSvgPage
} from './sidecar-rendering'
export type {
  RenderedPageSummary,
  RenderedPngOverview,
  RenderedPngPage,
  RenderedSvgPage
} from './sidecar-rendering'

export interface TinymistSidecarProviderOptions {
  command: string
  args?: string[]
  cwd?: string
  workspace: WorkspaceState
}

export interface TinymistSidecarClientOptions {
  command: string
  args?: string[]
  cwd?: string
  restartAttempts?: number
  performanceObserver?: SidecarTransportPerformanceObserver
}

export interface TinymistSidecarProvider extends DocumentIntelligenceProvider {
  compileToSvgPages(): Promise<RenderedSvgPage[]>
  renderPngPage(request: { pageIndex: number; ppi: number }): Promise<RenderedPngPage>
  renderPngOverview(request: {
    startPageIndex: number
    pageCount: number
    ppi: number
  }): Promise<RenderedPngOverview>
  bibliographyEntries(): Promise<BibliographyEntry[]>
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
  documentTargetForSourceOffset(request: SourceOffsetRequest): Promise<DocumentTarget | null>
  /** `null` delegates the move to semantic Document navigation. */
  documentTargetOnAdjacentVisualLine(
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
}

export interface TinymistSidecarClient {
  validateWorkspace(request: { workspace: WorkspaceState }): Promise<WorkspaceValidation>
  compileToSvgPages(request: { workspace: WorkspaceState }): Promise<RenderedSvgPage[]>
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
  bibliographyEntries(request: { workspace: WorkspaceState }): Promise<BibliographyEntry[]>
  documentNodes(request: {
    workspace: WorkspaceState
  } & DocumentNodesRequest): Promise<DocumentNode[]>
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
  documentLinkTargetForHit(request: {
    workspace: WorkspaceState
    hit: RenderedHit
  }): Promise<DocumentLinkTarget | null>
  renderedPositionsForSourceOffset(request: {
    workspace: WorkspaceState
    filePath: string
    offset: number
  }): Promise<RenderedPosition[]>
  documentTargetForSourceOffset(request: {
    workspace: WorkspaceState
    filePath: string
    offset: number
    context?: DocumentTargetContext
  }): Promise<DocumentTarget | null>
  /** `null` delegates the move to semantic Document navigation. */
  documentTargetOnAdjacentVisualLine(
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
  labelAttachTargetForSourceOffset(request: {
    workspace: WorkspaceState
    filePath: string
    offset: number
  }): Promise<DocumentTarget | null>
  renderedSelectionBoxesForSourceRange(request: {
    workspace: WorkspaceState
    filePath: string
    startOffset: number
    endOffset: number
  }): Promise<RenderedSelectionBox[]>
  renderedSelectionBoxesForSourceRanges(request: {
    workspace: WorkspaceState
    ranges: Array<{ filePath: string; startOffset: number; endOffset: number }>
  }): Promise<RenderedSelectionBox[][]>
  selectionLadderForSourceRange(request: {
    workspace: WorkspaceState
    filePath: string
    startOffset: number
    endOffset: number
  }): Promise<DocumentSelectionLadderRange[]>
  dispose(): void
}

export function createTinymistSidecarProvider(
  options: TinymistSidecarProviderOptions
): TinymistSidecarProvider {
  const args = options.args ?? []

  async function runQuery(query: SidecarQuery): Promise<unknown> {
    return runSidecarProcess({
      command: options.command,
      args,
      cwd: options.cwd,
      request: createSidecarRequest(options.workspace, query)
    })
  }

  return {
    async compileToSvgPages() {
      const response = await runQuery({
        kind: 'compileToSvgPages'
      })

      return expectRenderedSvgPages(response)
    },

    async renderPngPage(request) {
      const response = await runQuery({
        kind: 'renderPngPage',
        ...request
      })
      return expectRenderedPngPage(response)
    },

    async renderPngOverview(request) {
      const response = await runQuery({
        kind: 'renderPngOverview',
        ...request
      })
      return expectRenderedPngOverview(response, request)
    },

    async bibliographyEntries() {
      const response = await runQuery({ kind: 'bibliographyEntries' })
      return expectBibliographyEntries(response)
    },

    async documentNodes(request) {
      const response = await runQuery({ kind: 'documentNodes', ...request })
      return expectDocumentNodes(options.workspace, response)
    },

    async documentReuseItems(request) {
      const response = await runQuery({ kind: 'documentReuseItems', ...request })
      return expectDocumentReuseItems(options.workspace, response)
    },

    async prepareDocumentReuseInsertion(request) {
      const response = await runQuery({
        kind: 'prepareDocumentReuseInsertion',
        ...request
      })
      return convertSourceCommandPlanResponse(request.targetSource, response)
    },

    async prepareDocumentNodeMove(request) {
      const response = await runQuery({ kind: 'prepareDocumentNodeMove', ...request })
      const source = options.workspace.files[request.filePath]?.contents
      if (source === undefined) throw new Error('Document node source file is unavailable')
      return convertSourceCommandPlanResponse(source, response)
    },

    async prepareDocumentNodeHierarchyChange(request) {
      const response = await runQuery({ kind: 'prepareDocumentNodeHierarchyChange', ...request })
      const source = options.workspace.files[request.filePath]?.contents
      if (source === undefined) throw new Error('Document node source file is unavailable')
      return convertSourceCommandPlanResponse(source, response)
    },

    async prepareDocumentNodeDuplicate(request) {
      const response = await runQuery({ kind: 'prepareDocumentNodeDuplicate', ...request })
      const source = options.workspace.files[request.filePath]?.contents
      if (source === undefined) throw new Error('Document node source file is unavailable')
      return convertSourceCommandPlanResponse(source, response)
    },

    async prepareFunctionArgumentMutation(request) {
      const response = await runQuery({
        kind: 'prepareFunctionArgumentMutation',
        ...request
      })
      const source = options.workspace.files[request.filePath]?.contents
      if (source === undefined) throw new Error('Function call source file is unavailable')
      return convertSourceCommandPlanResponse(source, response)
    },

    async prepareSourceEdit(request) {
      const response = await runQuery({
        kind: 'prepareSourceEdit',
        ...request
      })

      return convertSourceEditPlanResponse(
        options.workspace,
        request.filePath,
        response
      )
    },

    async prepareSourceCommand(request) {
      const response = await runQuery({
        kind: 'prepareSourceCommand',
        ...request
      })
      return convertSourceCommandPlanResponse(request.source, response)
    },

    async prepareMarkdownPaste(request) {
      const response = await runQuery({
        kind: 'prepareMarkdownPaste',
        ...request
      })
      return expectMarkdownPastePlan(response)
    },

    async prepareContentPaste(request) {
      const response = await runQuery({
        kind: 'prepareContentPaste',
        ...request
      })
      return expectContentPastePlan(response)
    },

    async prepareMathInsertion(request) {
      const response = await runQuery({
        kind: 'prepareMathInsertion',
        ...request
      })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async inspectTable(request) {
      const response = await runQuery({ kind: 'inspectTable', ...request })
      return expectTableEditorInspection(options.workspace, response)
    },

    async prepareTableEdit(request) {
      const response = await runQuery({ kind: 'prepareTableEdit', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async inspectMermaid(request) {
      const response = await runQuery({ kind: 'inspectMermaid', ...request })
      return expectMermaidEditorInspection(options.workspace, response)
    },

    async prepareMermaidEdit(request) {
      const response = await runQuery({ kind: 'prepareMermaidEdit', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async prepareDocumentSetup(request) {
      const response = await runQuery({ kind: 'prepareDocumentSetup', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async preparePreambleInsertion(request) {
      const response = await runQuery({ kind: 'preparePreambleInsertion', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async preparePackagePrefix(request) {
      const response = await runQuery({ kind: 'preparePackagePrefix', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async inspectTheoremInsertion(request) {
      const response = await runQuery({ kind: 'inspectTheoremInsertion', ...request })
      return expectTheoremInsertionInspection(response)
    },

    async prepareTheoremInsertion(request) {
      const response = await runQuery({ kind: 'prepareTheoremInsertion', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async inspectLink(request) {
      const response = await runQuery({ kind: 'inspectLink', ...request })
      return expectLinkEditorInspection(options.workspace, response)
    },

    async prepareLinkEdit(request) {
      const response = await runQuery({ kind: 'prepareLinkEdit', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async resolveSourceRangeForHit(hit, mode, allowedFilePaths) {
      const response = await runQuery({
        kind: 'resolveSourceRangeForHit',
        hit,
        mode,
        ...(allowedFilePaths ? { allowedFilePaths: [...allowedFilePaths] } : {})
      })

      return convertSourceRangeResponse(options.workspace, response)
    },

    async documentLinkTargetForHit(hit) {
      const response = await runQuery({ kind: 'documentLinkTargetForHit', hit })
      return expectDocumentLinkTarget(response)
    },

    async renderedPositionsForSourceOffset(request) {
      const response = await runQuery({
        kind: 'sourceOffsetToRenderedPositions',
        filePath: request.filePath,
        offset: request.offset
      })

      return expectRenderedPositions(response)
    },

    async documentTargetForSourceOffset(request) {
      const response = await runQuery({
        kind: 'documentTargetForSourceOffset',
        filePath: request.filePath,
        offset: request.offset,
        context: request.context
      })

      return convertDocumentTargetResponse(options.workspace, response)
    },

    async documentTargetOnAdjacentVisualLine(request) {
      return queryDocumentVisualTarget(runQuery, options.workspace, request)
    },

    async inspectDocumentContext(request) {
      const response = await runQuery({ kind: 'inspectDocumentContext', ...request })
      return convertDocumentContextResponse(options.workspace, response)
    },

    async documentPrefixRange(request) {
      const response = await runQuery({
        kind: 'documentPrefixRange',
        filePath: request.filePath
      })

      return requireSourceRange(options.workspace, response)
    },

    async labelAttachTargetForSourceOffset(request) {
      const response = await runQuery({
        kind: 'labelAttachTargetForSourceOffset',
        filePath: request.filePath,
        offset: request.offset
      })

      return convertDocumentTargetResponse(options.workspace, response)
    },

    async renderedSelectionBoxesForSourceRange(request) {
      const response = await runQuery({
        kind: 'sourceRangeToRenderedSelectionBoxes',
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset
      })

      return expectRenderedSelectionBoxes(response)
    },

    async renderedSelectionBoxesForSourceRanges({ ranges }) {
      const response = await runQuery({
        kind: 'sourceRangesToRenderedSelectionBoxGroups',
        ranges
      })
      return expectRenderedSelectionBoxGroups(response)
    },

    async selectionLadderForSourceRange(request) {
      const response = await runQuery({
        kind: 'selectionLadderForSourceRange',
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset
      })

      return convertSelectionLadderRangesResponse(options.workspace, response)
    }
  }
}

export function createTinymistSidecarClient(
  options: TinymistSidecarClientOptions
): TinymistSidecarClient {
  const transport = createRestartingSidecarTransport(options)

  function runQuery(workspace: WorkspaceState, query: SidecarQuery): Promise<unknown> {
    return transport.request(createSidecarRequest(workspace, query))
  }

  return {
    async validateWorkspace({ workspace }) {
      const response = await runQuery(workspace, { kind: 'validateWorkspace' })
      return expectWorkspaceValidation(workspace, response)
    },

    async compileToSvgPages({ workspace }) {
      const response = await runQuery(workspace, {
        kind: 'compileToSvgPages'
      })

      return expectRenderedSvgPages(response)
    },

    async renderPageSummary({ workspace }) {
      const response = await runQuery(workspace, { kind: 'renderPageSummary' })
      return expectRenderedPageSummary(response)
    },

    async renderPngPage({ workspace, pageIndex, ppi }) {
      const response = await runQuery(workspace, {
        kind: 'renderPngPage',
        pageIndex,
        ppi
      })
      return expectRenderedPngPage(response)
    },

    async renderPngOverview({ workspace, startPageIndex, pageCount, ppi }) {
      const response = await runQuery(workspace, {
        kind: 'renderPngOverview',
        startPageIndex,
        pageCount,
        ppi
      })
      return expectRenderedPngOverview(response, {
        startPageIndex,
        pageCount,
        ppi
      })
    },

    async bibliographyEntries({ workspace }) {
      const response = await runQuery(workspace, { kind: 'bibliographyEntries' })
      return expectBibliographyEntries(response)
    },

    async documentNodes({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'documentNodes', ...request })
      return expectDocumentNodes(workspace, response)
    },

    async documentReuseItems({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'documentReuseItems',
        ...request
      })
      return expectDocumentReuseItems(workspace, response)
    },

    async prepareDocumentReuseInsertion({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareDocumentReuseInsertion',
        ...request
      })
      return convertSourceCommandPlanResponse(request.targetSource, response)
    },

    async prepareDocumentNodeMove({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareDocumentNodeMove',
        ...request
      })
      const source = workspace.files[request.filePath]?.contents
      if (source === undefined) throw new Error('Document node source file is unavailable')
      return convertSourceCommandPlanResponse(source, response)
    },

    async prepareDocumentNodeHierarchyChange({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareDocumentNodeHierarchyChange',
        ...request
      })
      const source = workspace.files[request.filePath]?.contents
      if (source === undefined) throw new Error('Document node source file is unavailable')
      return convertSourceCommandPlanResponse(source, response)
    },

    async prepareDocumentNodeDuplicate({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareDocumentNodeDuplicate',
        ...request
      })
      const source = workspace.files[request.filePath]?.contents
      if (source === undefined) throw new Error('Document node source file is unavailable')
      return convertSourceCommandPlanResponse(source, response)
    },

    async prepareFunctionArgumentMutation({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareFunctionArgumentMutation',
        ...request
      })
      const source = workspace.files[request.filePath]?.contents
      if (source === undefined) throw new Error('Function call source file is unavailable')
      return convertSourceCommandPlanResponse(source, response)
    },

    async prepareSourceEdit({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareSourceEdit',
        ...request
      })

      return convertSourceEditPlanResponse(
        workspace,
        request.filePath,
        response
      )
    },

    async prepareSourceCommand({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareSourceCommand',
        ...request
      })
      return convertSourceCommandPlanResponse(request.source, response)
    },

    async prepareMarkdownPaste({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareMarkdownPaste',
        ...request
      })
      return expectMarkdownPastePlan(response)
    },

    async prepareContentPaste({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareContentPaste',
        ...request
      })
      return expectContentPastePlan(response)
    },

    async prepareMathInsertion({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareMathInsertion',
        ...request
      })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async inspectTable({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'inspectTable', ...request })
      return expectTableEditorInspection(workspace, response)
    },

    async prepareTableEdit({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'prepareTableEdit', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async inspectMermaid({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'inspectMermaid', ...request })
      return expectMermaidEditorInspection(workspace, response)
    },

    async prepareMermaidEdit({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'prepareMermaidEdit', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async prepareDocumentSetup({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'prepareDocumentSetup', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async preparePreambleInsertion({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'preparePreambleInsertion', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async preparePackagePrefix({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'preparePackagePrefix', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async inspectTheoremInsertion({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'inspectTheoremInsertion', ...request })
      return expectTheoremInsertionInspection(response)
    },

    async prepareTheoremInsertion({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'prepareTheoremInsertion', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async inspectLink({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'inspectLink', ...request })
      return expectLinkEditorInspection(workspace, response)
    },

    async prepareLinkEdit({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'prepareLinkEdit', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async compileToIncrementalSvgFrame({ workspace, full, documentTargetProbe }) {
      const response = await runQuery(workspace, {
        kind: 'compileToIncrementalSvgFrame',
        full,
        ...(documentTargetProbe ? { documentTargetProbe } : {})
      })

      return expectIncrementalSvgFrame(workspace, response)
    },

    async resolveSourceRangeForHit({ workspace, hit, mode, allowedFilePaths }) {
      const response = await runQuery(workspace, {
        kind: 'resolveSourceRangeForHit',
        hit,
        mode,
        ...(allowedFilePaths ? { allowedFilePaths } : {})
      })

      return convertSourceRangeResponse(workspace, response)
    },

    async documentLinkTargetForHit({ workspace, hit }) {
      const response = await runQuery(workspace, { kind: 'documentLinkTargetForHit', hit })
      return expectDocumentLinkTarget(response)
    },

    async renderedPositionsForSourceOffset({ workspace, filePath, offset }) {
      const response = await runQuery(workspace, {
        kind: 'sourceOffsetToRenderedPositions',
        filePath,
        offset
      })

      return expectRenderedPositions(response)
    },

    async documentTargetForSourceOffset({ workspace, filePath, offset, context }) {
      const response = await runQuery(workspace, {
        kind: 'documentTargetForSourceOffset',
        filePath,
        offset,
        context
      })

      return convertDocumentTargetResponse(workspace, response)
    },

    async documentTargetOnAdjacentVisualLine({ workspace, ...request }) {
      return queryDocumentVisualTarget(
        (query) => runQuery(workspace, query),
        workspace,
        request
      )
    },

    async inspectDocumentContext({
      workspace,
      filePath,
      startOffset,
      endOffset,
      includeStructuralActions
    }) {
      const response = await runQuery(workspace, {
        kind: 'inspectDocumentContext',
        filePath,
        startOffset,
        endOffset,
        includeStructuralActions
      })
      return convertDocumentContextResponse(workspace, response)
    },

    async documentPrefixRange({ workspace, filePath }) {
      const response = await runQuery(workspace, {
        kind: 'documentPrefixRange',
        filePath
      })

      return requireSourceRange(workspace, response)
    },

    async labelAttachTargetForSourceOffset({ workspace, filePath, offset }) {
      const response = await runQuery(workspace, {
        kind: 'labelAttachTargetForSourceOffset',
        filePath,
        offset
      })

      return convertDocumentTargetResponse(workspace, response)
    },

    async renderedSelectionBoxesForSourceRange({
      workspace,
      filePath,
      startOffset,
      endOffset
    }) {
      const response = await runQuery(workspace, {
        kind: 'sourceRangeToRenderedSelectionBoxes',
        filePath,
        startOffset,
        endOffset
      })

      return expectRenderedSelectionBoxes(response)
    },

    async renderedSelectionBoxesForSourceRanges({ workspace, ranges }) {
      const response = await runQuery(workspace, {
        kind: 'sourceRangesToRenderedSelectionBoxGroups',
        ranges
      })
      return expectRenderedSelectionBoxGroups(response)
    },

    async selectionLadderForSourceRange({
      workspace,
      filePath,
      startOffset,
      endOffset
    }) {
      const response = await runQuery(workspace, {
        kind: 'selectionLadderForSourceRange',
        filePath,
        startOffset,
        endOffset
      })

      return convertSelectionLadderRangesResponse(workspace, response)
    },

    dispose() {
      transport.dispose()
    }
  }
}
