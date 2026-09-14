import { createTinymistClient } from '../protocol/tinymist-client'
import { ownsDiskPath } from './workspace-path-ownership'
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
} from '../protocol/visual-source-tool-requests'
import {
  convertDocumentContextResponse,
  convertDocumentHitTargetResponse,
  convertDocumentTargetResponse,
  convertSourceCommandPlanResponse,
  convertSelectionLadderRangesResponse,
  expectBibliographyEntries,
  expectBibliographyFileInspection,
  expectContentPastePlan,
  expectDocumentEvaluation,
  expectPresentationExportModel,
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
} from '../protocol/sidecar-response'
import { convertHitSourceRangeResponse } from '../protocol/hit-source-range-response'
import { convertStandaloneCopyCandidateResponse } from '../protocol/standalone-copy-candidate-response'
import {
  createSidecarRequest,
  type SidecarQuery
} from '../protocol/sidecar-request'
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
} from '../protocol/sidecar-request'
import { convertSourceEditPlanResponse } from '../protocol/source-edit-plan-response'
import { queryDocumentVisualTarget } from '../protocol/document-visual-target-query'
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
} from '../protocol/sidecar-rendering'
import type {
  TinymistSidecarClient,
  TinymistSidecarProvider
} from '../protocol/tinymist-sidecar-contract'
export type {
  TinymistSidecarClient,
  TinymistSidecarProvider
} from '../protocol/tinymist-sidecar-contract'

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

    async evaluateExpression(expression) {
      const response = await runQuery({ kind: 'evaluateExpression', expression })
      return expectDocumentEvaluation(response)
    },

    async compilePresentationModel() {
      const response = await runQuery({ kind: 'compilePresentationModel' })
      return expectPresentationExportModel(response)
    },

    async inspectBibliographyFile(source) {
      const response = await runQuery({ kind: 'inspectBibliographyFile', source })
      return expectBibliographyFileInspection(response)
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
  return createTinymistClient(createRestartingSidecarTransport(options), { ownsDiskPath })
}
