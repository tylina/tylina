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

export interface TinymistTransport {
  activateWorkspace?(workspace: Pick<WorkspaceState, 'rootPath' | 'mainFilePath'>): void
  request(request: import('./sidecar-request').SidecarRequest, signal?: AbortSignal): Promise<unknown>
  dispose(): void
}

export function createTinymistClient(
  transport: TinymistTransport,
  options: { ownsDiskPath?: (rootPath: string, filePath: string) => boolean } = {}
): TinymistSidecarClient {

  function runQuery(workspace: WorkspaceState, query: SidecarQuery, signal?: AbortSignal): Promise<unknown> {
    signal?.throwIfAborted()
    return transport.request(createSidecarRequest(workspace, query), signal)
  }

  return {
    ...(transport.activateWorkspace ? { activateWorkspace: transport.activateWorkspace } : {}),
    async validateWorkspace({ workspace }, signal) {
      const response = await runQuery(workspace, { kind: 'validateWorkspace' }, signal)
      return expectWorkspaceValidation(workspace, response, options.ownsDiskPath)
    },

    async compileToSvgPages({ workspace }, signal) {
      const response = await runQuery(workspace, {
        kind: 'compileToSvgPages'
      }, signal)
      signal?.throwIfAborted()

      return expectRenderedSvgPages(response)
    },

    async renderPageSummary({ workspace }, signal) {
      const response = await runQuery(workspace, { kind: 'renderPageSummary' }, signal)
      return expectRenderedPageSummary(response)
    },

    async renderPngPage({ workspace, pageIndex, ppi }, signal) {
      const response = await runQuery(workspace, {
        kind: 'renderPngPage',
        pageIndex,
        ppi
      }, signal)
      return expectRenderedPngPage(response)
    },

    async renderPngOverview({ workspace, startPageIndex, pageCount, ppi }, signal) {
      const response = await runQuery(workspace, {
        kind: 'renderPngOverview',
        startPageIndex,
        pageCount,
        ppi
      }, signal)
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

    async evaluateExpression({ workspace, expression }, signal) {
      const response = await runQuery(workspace, {
        kind: 'evaluateExpression',
        expression
      }, signal)
      return expectDocumentEvaluation(response)
    },

    async compilePresentationModel({ workspace }, signal) {
      const response = await runQuery(workspace, { kind: 'compilePresentationModel' }, signal)
      return expectPresentationExportModel(response)
    },

    async inspectBibliographyFile({ workspace, source }) {
      const response = await runQuery(workspace, { kind: 'inspectBibliographyFile', source })
      return expectBibliographyFileInspection(response)
    },

    async documentNodes({ workspace, ...request }, signal) {
      const response = await runQuery(workspace, { kind: 'documentNodes', ...request }, signal)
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
