import type { WorkspaceState } from '../index'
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
  convertDocumentHitTargetResponse,
  convertDocumentTargetResponse,
  convertSourceCommandPlanResponse,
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
  expectSlideConstructors,
  expectSlideDeckInspection,
  expectTableEditorInspection,
  expectTheoremInsertionInspection,
  expectWorkspaceValidation,
  requireSourceRange
} from './sidecar-response'
import { convertHitSourceRangeResponse } from './hit-source-range-response'
import { convertStandaloneCopyCandidateResponse } from './standalone-copy-candidate-response'
import {
  createSidecarRequest,
  type SidecarQuery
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
  DiscoverSlideConstructorsRequest,
  SourceOffsetRequest,
  SourceRangeRequest
} from './sidecar-request'
import { convertSourceEditPlanResponse } from './source-edit-plan-response'
import { queryDocumentVisualTarget } from './document-visual-target-query'
import { runSidecarProcess } from './sidecar-process'
import { createRestartingSidecarTransport } from './restarting-sidecar-transport'
import type {
  TinymistSidecarClientOptions,
  TinymistSidecarProviderOptions
} from './tinymist-sidecar-options'
export type {
  TinymistSidecarClientOptions,
  TinymistSidecarProviderOptions
} from './tinymist-sidecar-options'
export type {
  RenderedPageSummary,
  RenderedPngOverview,
  RenderedPngPage,
  RenderedSvgPage
} from './sidecar-rendering'
import type {
  TinymistSidecarClient,
  TinymistSidecarProvider
} from './tinymist-sidecar-contract'
export type {
  TinymistSidecarClient,
  TinymistSidecarProvider
} from './tinymist-sidecar-contract'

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

    async inspectSlideDeck(request) {
      const response = await runQuery({ kind: 'inspectSlideDeck', ...request })
      return expectSlideDeckInspection(options.workspace, response)
    },

    async discoverSlideConstructors(request) {
      const response = await runQuery({ kind: 'discoverSlideConstructors', ...request })
      return expectSlideConstructors(response)
    },

    async prepareSlideEdit(request) {
      const response = await runQuery({ kind: 'prepareSlideEdit', ...request })
      const source = options.workspace.files[request.filePath]?.contents
      if (source === undefined) throw new Error('Slide source file is unavailable')
      return convertSourceCommandPlanResponse(source, response)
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

      return convertHitSourceRangeResponse(options.workspace, response)
    },

    async documentLinkTargetForHit(hit) {
      const response = await runQuery({ kind: 'documentLinkTargetForHit', hit })
      return expectDocumentLinkTarget(response)
    },

    async documentTargetForHit(hit, mode, allowedFilePaths) {
      const response = await runQuery({
        kind: 'documentTargetForHit',
        hit,
        mode,
        ...(allowedFilePaths ? { allowedFilePaths: [...allowedFilePaths] } : {})
      })
      return convertDocumentHitTargetResponse(options.workspace, response)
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

    async documentTargetForVisualNavigation(request) {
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
    },

    async standaloneCopyCandidateForSourceRange(request) {
      const response = await runQuery({
        kind: 'standaloneCopyCandidateForSourceRange',
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset
      })
      return convertStandaloneCopyCandidateResponse(options.workspace, response)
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

    async inspectSlideDeck({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'inspectSlideDeck', ...request })
      return expectSlideDeckInspection(workspace, response)
    },

    async discoverSlideConstructors({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'discoverSlideConstructors',
        ...request
      })
      return expectSlideConstructors(response)
    },

    async prepareSlideEdit({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'prepareSlideEdit', ...request })
      const source = workspace.files[request.filePath]?.contents
      if (source === undefined) throw new Error('Slide source file is unavailable')
      return convertSourceCommandPlanResponse(source, response)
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

      return convertHitSourceRangeResponse(workspace, response)
    },

    async documentLinkTargetForHit({ workspace, hit }) {
      const response = await runQuery(workspace, { kind: 'documentLinkTargetForHit', hit })
      return expectDocumentLinkTarget(response)
    },

    async documentTargetForHit({ workspace, hit, mode, allowedFilePaths }) {
      const response = await runQuery(workspace, {
        kind: 'documentTargetForHit',
        hit,
        mode,
        ...(allowedFilePaths ? { allowedFilePaths } : {})
      })
      return convertDocumentHitTargetResponse(workspace, response)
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

    async documentTargetForVisualNavigation({ workspace, ...request }) {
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

    async standaloneCopyCandidateForSourceRange({
      workspace,
      filePath,
      startOffset,
      endOffset
    }) {
      const response = await runQuery(workspace, {
        kind: 'standaloneCopyCandidateForSourceRange',
        filePath,
        startOffset,
        endOffset
      })
      return convertStandaloneCopyCandidateResponse(workspace, response)
    },

    dispose() {
      transport.dispose()
    }
  }
}
