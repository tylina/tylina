import { contextBridge, ipcRenderer } from 'electron'

import {
  DOCUMENT_INTELLIGENCE_CHANNELS,
  type TylinaApi
} from '../shared/document-intelligence'

const api: TylinaApi = {
  platform: process.platform,
  documentIntelligence: {
    compileToSvgPages(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.compileToSvgPages, request)
    },
    resolveSourceRangeForHit(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.resolveSourceRangeForHit, request)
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
    selectionLadderForSourceRange(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.selectionLadderForSourceRange,
        request
      )
    }
  }
}

contextBridge.exposeInMainWorld('tylina', api)
