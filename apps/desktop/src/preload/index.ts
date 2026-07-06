import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

import {
  DOCUMENT_INTELLIGENCE_CHANNELS,
  type TylinaApi
} from '../shared/document-intelligence'
import { SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS } from '../shared/source-editor-language-service'
import { WORKSPACE_PERSISTENCE_CHANNELS } from '../shared/workspace-persistence'

const api: TylinaApi = {
  platform: process.platform,
  documentIntelligence: {
    compileToSvgPages(request) {
      return ipcRenderer.invoke(DOCUMENT_INTELLIGENCE_CHANNELS.compileToSvgPages, request)
    },
    compileToIncrementalSvgFrame(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.compileToIncrementalSvgFrame,
        request
      )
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
    },
    documentTargetForSourceOffset(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForSourceOffset,
        request
      )
    },
    labelAttachTargetForSourceOffset(request) {
      return ipcRenderer.invoke(
        DOCUMENT_INTELLIGENCE_CHANNELS.labelAttachTargetForSourceOffset,
        request
      )
    }
  },
  sourceEditorLanguageService: {
    request(request) {
      return ipcRenderer.invoke(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.request, request)
    },
    notify(notification) {
      return ipcRenderer.invoke(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.notify, notification)
    },
    onNotification(handler) {
      const listener = (_event: IpcRendererEvent, notification: unknown): void => {
        handler(notification as Parameters<typeof handler>[0])
      }
      ipcRenderer.on(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.serverNotification, listener)
      return () => {
        ipcRenderer.removeListener(
          SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.serverNotification,
          listener
        )
      }
    }
  },
  workspacePersistence: {
    loadSession() {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.loadSession)
    },
    saveSession(session) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.saveSession, session)
    },
    openWorkspaceItem() {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspaceItem)
    },
    openTypstFile() {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.openTypstFile)
    },
    openWorkspaceFolder() {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspaceFolder)
    },
    openRecentEntry(entry) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.openRecentEntry, entry)
    },
    deleteRecentEntry(entry) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.deleteRecentEntry, entry)
    }
  }
}

contextBridge.exposeInMainWorld('tylina', api)
