import type { IpcRenderer } from 'electron'

import {
  DOCUMENT_INTELLIGENCE_CHANNELS,
  type TylinaApi
} from '@tylina/editor-host/document-intelligence'

export function createDocumentIntelligencePreloadApi(
  ipcRenderer: Pick<IpcRenderer, 'invoke'>
): TylinaApi['documentIntelligence'] {
  return {
    cancelRequest: (requestId) => ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.cancelRequest, requestId),
    validateWorkspace(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.validateWorkspace, request)
    },
    compileToSvgPages(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.compileToSvgPages, request)
    },
    compilePresentationModel(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.compilePresentationModel,
        request
      )
    },
    evaluateExpression(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.evaluateExpression,
        request
      )
    },
    bibliographyEntries(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.bibliographyEntries, request)
    },
    inspectBibliographyFile(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.inspectBibliographyFile,
        request
      )
    },
    documentNodes(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.documentNodes, request)
    },
    documentReuseItems(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.documentReuseItems,
        request
      )
    },
    prepareDocumentReuseInsertion(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentReuseInsertion,
        request
      )
    },
    prepareDocumentNodeMove(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeMove, request)
    },
    prepareDocumentNodeHierarchyChange(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeHierarchyChange,
        request
      )
    },
    prepareDocumentNodeDuplicate(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeDuplicate,
        request
      )
    },
    prepareFunctionArgumentMutation(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.prepareFunctionArgumentMutation,
        request
      )
    },
    compileToIncrementalSvgFrame(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.compileToIncrementalSvgFrame,
        request
      )
    },
    prepareSourceEdit(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSourceEdit, request)
    },
    prepareSourceCommand(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSourceCommand, request)
    },
    prepareMarkdownPaste(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMarkdownPaste, request)
    },
    prepareContentPaste(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareContentPaste, request)
    },
    prepareMathInsertion(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMathInsertion, request)
    },
    inspectTable(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.inspectTable, request)
    },
    prepareTableEdit(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareTableEdit, request)
    },
    inspectMermaid(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.inspectMermaid, request)
    },
    prepareMermaidEdit(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMermaidEdit, request)
    },
    inspectSlideDeck(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.inspectSlideDeck, request)
    },
    discoverSlideConstructors(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.discoverSlideConstructors,
        request
      )
    },
    prepareSlideEdit(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSlideEdit, request)
    },
    inspectLink(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.inspectLink, request)
    },
    prepareLinkEdit(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareLinkEdit, request)
    },
    prepareDocumentSetup(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentSetup, request)
    },
    preparePreambleInsertion(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.preparePreambleInsertion,
        request
      )
    },
    preparePackagePrefix(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.preparePackagePrefix, request)
    },
    inspectTheoremInsertion(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.inspectTheoremInsertion, request)
    },
    prepareTheoremInsertion(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.prepareTheoremInsertion, request)
    },
    resolveSourceRangeForHit(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.resolveSourceRangeForHit, request)
    },
    documentTargetForHit(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForHit, request)
    },
    documentLinkTargetForHit(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.documentLinkTargetForHit, request)
    },
    renderedPositionsForSourceOffset(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.renderedPositionsForSourceOffset,
        request
      )
    },
    renderedSelectionBoxesForSourceRange(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.renderedSelectionBoxesForSourceRange,
        request
      )
    },
    renderedSelectionBoxesForSourceRanges(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.renderedSelectionBoxesForSourceRanges,
        request
      )
    },
    selectionLadderForSourceRange(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.selectionLadderForSourceRange,
        request
      )
    },
    standaloneCopyCandidateForSourceRange(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.standaloneCopyCandidateForSourceRange,
        request
      )
    },
    documentTargetForSourceOffset(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForSourceOffset,
        request
      )
    },
    documentTargetForVisualNavigation(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForVisualNavigation,
        request
      )
    },
    inspectDocumentContext(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.inspectDocumentContext,
        request
      )
    },
    documentPrefixRange(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.documentPrefixRange, request)
    },
    labelAttachTargetForSourceOffset(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.labelAttachTargetForSourceOffset,
        request
      )
    }
  }
}
