import { createWorkspaceLinksPreload } from './workspace-links'
import { invokeWorkspaceOperation } from './workspace-operation'
import { EXTERNAL_AGENT_CONNECTION_CHANNEL } from '@tylina/editor-host/external-agent-connection'
import { createEngineOperationsPreload } from './engine-operations'
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'

import type { DesktopTylinaApi } from '../model-connections-bridge'
import { createModelConnectionsBridge } from './model-connections'
import {
  EDITOR_SETTINGS_CHANNELS,
  normalizeExternalEditAnimationMode,
  normalizeColorThemePreference,
  normalizeDocumentBlockControlMode,
  normalizeDocumentEnterBehavior,
  normalizeEditorSettingsSection,
  normalizeEditorTypographyPreferences,
  normalizeMathConversionPreference,
  normalizeAutomaticPreambleEntry,
  normalizeSmoothCaretAnimation,
  normalizeWhitespaceHintDisplay
} from '@tylina/editor-host/editor-settings'
import { createLanguageServicePreload } from './source-editor-language-service'
import { createWorkspaceGitPreloadApi } from './workspace-git'
import { EXPORT_CHANNELS } from '@tylina/editor-host/export'
import { TEMPLATE_GALLERY_CHANNELS } from '@tylina/editor-host/template-gallery'
import { SYMBOL_PALETTE_CHANNELS } from '@tylina/editor-host/symbol-palette'
import {
  WORKSPACE_PERSISTENCE_CHANNELS,
  type PersistedWorkspaceOpenResult
} from '@tylina/editor-host/workspace-persistence'
import { WORKSPACE_HISTORY_CHANNELS } from '@tylina/editor-host/workspace-history'
import {
  EDITOR_COMMAND_CHANNELS,
  normalizeFormatCommand,
  normalizeInsertImageCommand,
  normalizeInsertMarkupCommand
} from '@tylina/editor-host/editor-commands'
import {
  EDITOR_TOOLS_CHANNELS,
  normalizeShowAboutPayload
} from '@tylina/editor-host/editor-tools'
import { normalizeLocalePreference } from '@tylina/editor-host/locale'
import {
  WORKSPACE_TERMINAL_CHANNELS,
  chunkTerminalInput,
  type WorkspaceTerminalDataEvent,
  type WorkspaceTerminalExitEvent
} from '@tylina/editor-host/workspace-terminal'
import {
  WORKSPACE_AGENT_CHANNELS,
  type WorkspaceAgentEvent
} from '@tylina/editor-host/workspace-agent'
import {
  TYLINA_MCP_CONTROL_CHANNELS,
  isReviewId, normalizeTylinaMcpRendererRequest
} from '@tylina/editor-host/tylina-mcp-control'
import { APPLICATION_MENU_CHANNELS } from '@tylina/editor-host/application-menu'
import {
  PRESENTER_CHANNELS,
  normalizePresenterState,
  type PresenterState
} from '@tylina/editor-host/presenter'
import { normalizeEditorPasteCommand } from '@tylina/editor-host/clipboard'
import { CONTENT_IMPORT_CHANNELS } from '@tylina/editor-host/content-import'
import { HELP_DOCUMENT_CHANNELS } from '@tylina/editor-host/help-documents'
import { APPLICATION_LIFECYCLE_CHANNELS } from '@tylina/editor-host/application-lifecycle'
import {
  APPLICATION_UPDATE_CHANNELS,
  normalizeApplicationUpdateCheckResult,
  normalizeApplicationUpdateRelease
} from '@tylina/editor-host/application-update'
import { createDocumentIntelligencePreloadApi } from './document-intelligence'
import { CITATION_METADATA_CHANNELS } from '@tylina/editor-host/citation-metadata'
import { createManagedSkillsPreload } from './managed-skills'

const workspaceLinks = createWorkspaceLinksPreload(ipcRenderer)

const api: DesktopTylinaApi = {
  modelConnectionsBridge: createModelConnectionsBridge(ipcRenderer),
  citationMetadata: {
    lookup(identifier) {
      return ipcRenderer.invoke(CITATION_METADATA_CHANNELS.lookup, identifier)
    }
  },
  platform: process.platform,
  applicationUpdate: {
    async check() {
      const result = normalizeApplicationUpdateCheckResult(
        await ipcRenderer.invoke(APPLICATION_UPDATE_CHANNELS.check)
      )
      if (!result) throw new Error('Invalid application update response')
      return result
    },
    skip(version) {
      return ipcRenderer.invoke(APPLICATION_UPDATE_CHANNELS.skip, version)
    },
    onAvailable(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const release = normalizeApplicationUpdateRelease(value)
        if (release) handler(release)
      }
      ipcRenderer.on(APPLICATION_UPDATE_CHANNELS.available, listener)
      return () => ipcRenderer.removeListener(
        APPLICATION_UPDATE_CHANNELS.available,
        listener
      )
    }
  },
  workspaceLinks: workspaceLinks.api,
  applicationLifecycle: {
    ...workspaceLinks.lifecycle,
    onBeforeClose(handler) {
      const listener = (_event: IpcRendererEvent, requestId: unknown): void => {
        if (typeof requestId !== 'number') return
        void Promise.resolve(handler()).then(
          (ready) => ipcRenderer.send(
            APPLICATION_LIFECYCLE_CHANNELS.completeClose,
            requestId,
            ready
          ),
          () => ipcRenderer.send(
            APPLICATION_LIFECYCLE_CHANNELS.completeClose,
            requestId,
            false
          )
        )
      }
      ipcRenderer.on(APPLICATION_LIFECYCLE_CHANNELS.beforeClose, listener)
      return () => ipcRenderer.removeListener(APPLICATION_LIFECYCLE_CHANNELS.beforeClose, listener)
    },
    onOpenTypstPath(handler) {
      const listener = (_event: IpcRendererEvent, path: unknown): void => {
        if (typeof path === 'string') handler(path)
      }
      ipcRenderer.on(APPLICATION_LIFECYCLE_CHANNELS.openTypstPath, listener)
      return () => ipcRenderer.removeListener(
        APPLICATION_LIFECYCLE_CHANNELS.openTypstPath,
        listener
      )
    },
    readyForOpenTypstPaths() {
      ipcRenderer.send(APPLICATION_LIFECYCLE_CHANNELS.readyForOpenTypstPaths)
    }
  },
  helpDocuments: {
    onOpen(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        handler(value as PersistedWorkspaceOpenResult)
      }
      ipcRenderer.on(HELP_DOCUMENT_CHANNELS.open, listener)
      return () => ipcRenderer.removeListener(HELP_DOCUMENT_CHANNELS.open, listener)
    }
  },
  contentImport: {
    onShowTool(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(CONTENT_IMPORT_CHANNELS.showTool, listener)
      return () => ipcRenderer.removeListener(CONTENT_IMPORT_CHANNELS.showTool, listener)
    },
    readClipboard() {
      return ipcRenderer.invoke(CONTENT_IMPORT_CHANNELS.readClipboard)
    }
  },
  presenter: {
    start(deck) {
      return ipcRenderer.invoke(PRESENTER_CHANNELS.start, deck)
    },
    command(request) {
      return ipcRenderer.invoke(PRESENTER_CHANNELS.command, request)
    },
    stop(sessionId) {
      return ipcRenderer.invoke(PRESENTER_CHANNELS.stop, sessionId)
    },
    onShow(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(PRESENTER_CHANNELS.show, listener)
      return () => ipcRenderer.removeListener(PRESENTER_CHANNELS.show, listener)
    },
    onState(handler) {
      return onPresenterState(handler)
    }
  },
  applicationMenu: {
    onNewDraft(handler) {
      return onCommand(APPLICATION_MENU_CHANNELS.newDraft, handler)
    },
    onOpenWorkspaceItem(handler) {
      const listener = (_event: IpcRendererEvent, kind: unknown): void => {
        handler(kind === 'workspace' ? 'workspace' : 'file')
      }
      ipcRenderer.on(APPLICATION_MENU_CHANNELS.openWorkspaceItem, listener)
      return () => ipcRenderer.removeListener(
        APPLICATION_MENU_CHANNELS.openWorkspaceItem,
        listener
      )
    },
    onOpenRecentEntry(handler) {
      const listener = (_event: IpcRendererEvent, entry: unknown): void => {
        handler(entry as Parameters<typeof handler>[0])
      }
      ipcRenderer.on(APPLICATION_MENU_CHANNELS.openRecentEntry, listener)
      return () => ipcRenderer.removeListener(APPLICATION_MENU_CHANNELS.openRecentEntry, listener)
    },
    onSaveWorkspace(handler) {
      return onCommand(APPLICATION_MENU_CHANNELS.saveWorkspace, handler)
    },
    onSaveWorkspaceAs(handler) {
      return onCommand(APPLICATION_MENU_CHANNELS.saveWorkspaceAs, handler)
    },
    onFind(handler) {
      return onCommand(APPLICATION_MENU_CHANNELS.find, handler)
    },
    onFindNext(handler) {
      return onCommand(APPLICATION_MENU_CHANNELS.findNext, handler)
    },
    onFindPrevious(handler) {
      return onCommand(APPLICATION_MENU_CHANNELS.findPrevious, handler)
    },
    onSetSplitView(handler) {
      return onBooleanCommand(APPLICATION_MENU_CHANNELS.setSplitView, handler)
    },
    onSetSlidesMode(handler) {
      return onBooleanCommand(APPLICATION_MENU_CHANNELS.setSlidesMode, handler)
    },
    onSetSidebarVisible(handler) {
      return onBooleanCommand(APPLICATION_MENU_CHANNELS.setSidebarVisible, handler)
    },
    onShowNodes(handler) {
      return onCommand(APPLICATION_MENU_CHANNELS.showNodes, handler)
    },
    updateDisplayState(state) {
      ipcRenderer.send(APPLICATION_MENU_CHANNELS.updateDisplayState, state)
    },
    updateFileState(state) {
      ipcRenderer.send(APPLICATION_MENU_CHANNELS.updateFileState, state)
    }
  },
  editorCommands: {
    onUndo(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_COMMAND_CHANNELS.undo, listener)
      return () => ipcRenderer.removeListener(EDITOR_COMMAND_CHANNELS.undo, listener)
    },
    onRedo(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_COMMAND_CHANNELS.redo, listener)
      return () => ipcRenderer.removeListener(EDITOR_COMMAND_CHANNELS.redo, listener)
    },
    onSelectAll(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_COMMAND_CHANNELS.selectAll, listener)
      return () => ipcRenderer.removeListener(EDITOR_COMMAND_CHANNELS.selectAll, listener)
    },
    onFormat(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const command = normalizeFormatCommand(value)
        if (command) handler(command)
      }
      ipcRenderer.on(EDITOR_COMMAND_CHANNELS.format, listener)
      return () => ipcRenderer.removeListener(EDITOR_COMMAND_CHANNELS.format, listener)
    },
    onFormatDocument(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_COMMAND_CHANNELS.formatDocument, listener)
      return () => ipcRenderer.removeListener(EDITOR_COMMAND_CHANNELS.formatDocument, listener)
    },
    onInsertMarkup(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const command = normalizeInsertMarkupCommand(value)
        if (command) handler(command)
      }
      ipcRenderer.on(EDITOR_COMMAND_CHANNELS.insertMarkup, listener)
      return () => ipcRenderer.removeListener(EDITOR_COMMAND_CHANNELS.insertMarkup, listener)
    },
    onInsertImage(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const command = normalizeInsertImageCommand(value)
        if (command) handler(command)
      }
      ipcRenderer.on(EDITOR_COMMAND_CHANNELS.insertImage, listener)
      return () => ipcRenderer.removeListener(EDITOR_COMMAND_CHANNELS.insertImage, listener)
    },
    onPaste(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const command = normalizeEditorPasteCommand(value)
        if (command) handler(command)
      }
      ipcRenderer.on(EDITOR_COMMAND_CHANNELS.paste, listener)
      return () => ipcRenderer.removeListener(EDITOR_COMMAND_CHANNELS.paste, listener)
    },
    onTogglePreambleArea(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_COMMAND_CHANNELS.togglePreambleArea, listener)
      return () => ipcRenderer.removeListener(
        EDITOR_COMMAND_CHANNELS.togglePreambleArea,
        listener
      )
    },
    showDocumentContextMenu(request) {
      return ipcRenderer.invoke(EDITOR_COMMAND_CHANNELS.showDocumentContextMenu, request)
    }
  },
  editorTools: {
    onShowFonts(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showFonts, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showFonts, listener)
    },
    onShowProfiling(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showProfiling, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showProfiling, listener)
    },
    onShowStatistics(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showStatistics, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showStatistics, listener)
    },
    onShowQuiver(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showQuiver, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showQuiver, listener)
    },
    onShowMathEditor(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showMathEditor, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showMathEditor, listener)
    },
    onShowTableEditor(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showTableEditor, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showTableEditor, listener)
    },
    onShowMermaidEditor(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showMermaidEditor, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showMermaidEditor, listener)
    },
    onShowDocumentSetup(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showDocumentSetup, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showDocumentSetup, listener)
    },
    onShowPackagePrefix(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showPackagePrefix, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showPackagePrefix, listener)
    },
    onShowTheoremInsertion(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showTheoremInsertion, listener)
      return () => ipcRenderer.removeListener(
        EDITOR_TOOLS_CHANNELS.showTheoremInsertion,
        listener
      )
    },
    onShowQuickInsert(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showQuickInsert, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showQuickInsert, listener)
    },
    onShowDocumentReuse(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showDocumentReuse, listener)
      return () => ipcRenderer.removeListener(
        EDITOR_TOOLS_CHANNELS.showDocumentReuse,
        listener
      )
    },
    onShowAbout(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const payload = normalizeShowAboutPayload(value)
        if (payload) handler(payload)
      }
      ipcRenderer.on(EDITOR_TOOLS_CHANNELS.showAbout, listener)
      return () => ipcRenderer.removeListener(EDITOR_TOOLS_CHANNELS.showAbout, listener)
    },
    loadProfilingTrace(request) {
      return ipcRenderer.invoke(EDITOR_TOOLS_CHANNELS.loadProfilingTrace, request)
    }
  },
  engineOperations: createEngineOperationsPreload(ipcRenderer),
  documentIntelligence: createDocumentIntelligencePreloadApi(ipcRenderer),
  sourceEditorLanguageService: createLanguageServicePreload(ipcRenderer),
  editorSettings: {
    showSettings(section) {
      return ipcRenderer.invoke(
        EDITOR_SETTINGS_CHANNELS.requestShowSettings,
        normalizeEditorSettingsSection(section)
      )
    },
    onShowSettings(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        handler(normalizeEditorSettingsSection(value))
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.showSettings, listener)
      return () => {
        ipcRenderer.removeListener(EDITOR_SETTINGS_CHANNELS.showSettings, listener)
      }
    },
    updateWhitespaceHintDisplay(display) {
      return ipcRenderer.invoke(
        EDITOR_SETTINGS_CHANNELS.updateWhitespaceHintDisplay,
        display
      )
    },
    onWhitespaceHintDisplayChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const display = normalizeWhitespaceHintDisplay(value)
        if (display) {
          handler(display)
        }
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.setWhitespaceHintDisplay, listener)
      return () => {
        ipcRenderer.removeListener(
          EDITOR_SETTINGS_CHANNELS.setWhitespaceHintDisplay,
          listener
        )
      }
    },
    updateColorTheme(theme) {
      return ipcRenderer.invoke(EDITOR_SETTINGS_CHANNELS.updateColorTheme, theme)
    },
    onColorThemeChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const theme = normalizeColorThemePreference(value)
        if (theme) {
          handler(theme)
        }
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.setColorTheme, listener)
      return () =>
        ipcRenderer.removeListener(EDITOR_SETTINGS_CHANNELS.setColorTheme, listener)
    },
    updateLocale(locale) {
      return ipcRenderer.invoke(EDITOR_SETTINGS_CHANNELS.updateLocale, locale)
    },
    onLocaleChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const locale = normalizeLocalePreference(value)
        if (locale) handler(locale)
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.setLocale, listener)
      return () => ipcRenderer.removeListener(EDITOR_SETTINGS_CHANNELS.setLocale, listener)
    },
    updateMathConversion(mode) {
      return ipcRenderer.invoke(EDITOR_SETTINGS_CHANNELS.updateMathConversion, mode)
    },
    onMathConversionChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const mode = normalizeMathConversionPreference(value)
        if (mode) handler(mode)
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.setMathConversion, listener)
      return () =>
        ipcRenderer.removeListener(EDITOR_SETTINGS_CHANNELS.setMathConversion, listener)
    },
    updateDocumentBlockControlMode(mode) {
      return ipcRenderer.invoke(
        EDITOR_SETTINGS_CHANNELS.updateDocumentBlockControlMode,
        mode
      )
    },
    onDocumentBlockControlModeChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const mode = normalizeDocumentBlockControlMode(value)
        if (mode) handler(mode)
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.setDocumentBlockControlMode, listener)
      return () => ipcRenderer.removeListener(
        EDITOR_SETTINGS_CHANNELS.setDocumentBlockControlMode,
        listener
      )
    },
    updateDocumentEnterBehavior(behavior) {
      return ipcRenderer.invoke(
        EDITOR_SETTINGS_CHANNELS.updateDocumentEnterBehavior,
        behavior
      )
    },
    onDocumentEnterBehaviorChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const behavior = normalizeDocumentEnterBehavior(value)
        if (behavior) handler(behavior)
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.setDocumentEnterBehavior, listener)
      return () => ipcRenderer.removeListener(
        EDITOR_SETTINGS_CHANNELS.setDocumentEnterBehavior,
        listener
      )
    },
    updateSmoothCaretAnimation(enabled) {
      return ipcRenderer.invoke(
        EDITOR_SETTINGS_CHANNELS.updateSmoothCaretAnimation,
        enabled
      )
    },
    onSmoothCaretAnimationChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const enabled = normalizeSmoothCaretAnimation(value)
        if (enabled !== null) handler(enabled)
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.setSmoothCaretAnimation, listener)
      return () => ipcRenderer.removeListener(
        EDITOR_SETTINGS_CHANNELS.setSmoothCaretAnimation,
        listener
      )
    },
    updateAutomaticPreambleEntry(enabled) {
      return ipcRenderer.invoke(
        EDITOR_SETTINGS_CHANNELS.updateAutomaticPreambleEntry,
        enabled
      )
    },
    onAutomaticPreambleEntryChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const enabled = normalizeAutomaticPreambleEntry(value)
        if (enabled !== null) handler(enabled)
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.setAutomaticPreambleEntry, listener)
      return () => ipcRenderer.removeListener(
        EDITOR_SETTINGS_CHANNELS.setAutomaticPreambleEntry,
        listener
      )
    },
    updateExternalEditAnimationMode(mode) {
      return ipcRenderer.invoke(
        EDITOR_SETTINGS_CHANNELS.updateExternalEditAnimationMode,
        mode
      )
    },
    onExternalEditAnimationModeChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const mode = normalizeExternalEditAnimationMode(value)
        if (mode !== null) handler(mode)
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.setExternalEditAnimationMode, listener)
      return () => ipcRenderer.removeListener(
        EDITOR_SETTINGS_CHANNELS.setExternalEditAnimationMode,
        listener
      )
    },
    updateTypographyPreferences(preferences) {
      return ipcRenderer.invoke(
        EDITOR_SETTINGS_CHANNELS.updateTypographyPreferences,
        preferences
      )
    },
    onTypographyPreferencesChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const preferences = normalizeEditorTypographyPreferences(value)
        if (preferences) handler(preferences)
      }
      ipcRenderer.on(EDITOR_SETTINGS_CHANNELS.setTypographyPreferences, listener)
      return () => ipcRenderer.removeListener(
        EDITOR_SETTINGS_CHANNELS.setTypographyPreferences,
        listener
      )
    }
  },
  export: {
    resolveWorkspace(request) {
      return ipcRenderer.invoke(EXPORT_CHANNELS.resolveWorkspace, request)
    },
    chooseDestination(request) {
      return ipcRenderer.invoke(EXPORT_CHANNELS.chooseDestination, request)
    },
    writeResult(request) {
      return ipcRenderer.invoke(EXPORT_CHANNELS.writeResult, request)
    },
    onQuickPdf(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EXPORT_CHANNELS.quickPdf, listener)
      return () => ipcRenderer.removeListener(EXPORT_CHANNELS.quickPdf, listener)
    },
    onQuickPptx(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EXPORT_CHANNELS.quickPptx, listener)
      return () => ipcRenderer.removeListener(EXPORT_CHANNELS.quickPptx, listener)
    },
    setQuickPptxAvailable(available) {
      ipcRenderer.send(EXPORT_CHANNELS.updateQuickPptxAvailable, available)
    },
    onShowTool(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(EXPORT_CHANNELS.showTool, listener)
      return () => ipcRenderer.removeListener(EXPORT_CHANNELS.showTool, listener)
    }
  },
  workspacePersistence: {
    loadSession() {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.loadSession)
    },
    saveSession(session) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.saveSession, session)
    },
    saveWorkspace(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.saveWorkspace, request)
    },
    saveWorkspaceAs(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.saveWorkspaceAs, request)
    },
    openWorkspaceItem() {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspaceItem)
    },
    openTypstFile() {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.openTypstFile)
    },
    openTypstPath(path) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.openTypstPath, path)
    },
    openWorkspaceFolder() {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspaceFolder)
    },
    openRecentEntry(entry) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.openRecentEntry, entry)
    },
    deleteRecentEntry(entry, options) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.deleteRecentEntry, entry, options)
    },
    renameRecentEntry(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.renameRecentEntry, request)
    },
    createWorkspaceEntry(request) {
      return invokeWorkspaceOperation(WORKSPACE_PERSISTENCE_CHANNELS.createWorkspaceEntry, request)
    },
    renameWorkspaceEntry(request) {
      return invokeWorkspaceOperation(WORKSPACE_PERSISTENCE_CHANNELS.renameWorkspaceEntry, request)
    },
    moveWorkspaceEntry(request) {
      return invokeWorkspaceOperation(WORKSPACE_PERSISTENCE_CHANNELS.moveWorkspaceEntry, request)
    },
    importWorkspaceEntries(request) {
      return invokeWorkspaceOperation(WORKSPACE_PERSISTENCE_CHANNELS.importWorkspaceEntries, request)
    },
    preparePastedWorkspaceImage(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.preparePastedWorkspaceImage, request)
    },
    importRichPasteImages(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.importRichPasteImages, request)
    },
    deleteWorkspaceEntry(request) {
      return invokeWorkspaceOperation(WORKSPACE_PERSISTENCE_CHANNELS.deleteWorkspaceEntry, request)
    },
    resolveDroppedFilePath(file) {
      return webUtils.getPathForFile(file)
    },
    revealWorkspacePath(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.revealWorkspacePath, request)
    },
    showWorkspacePathInfo(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.showWorkspacePathInfo, request)
    },
    openWorkspacePath(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspacePath, request)
    },
    copyWorkspacePath(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.copyWorkspacePath, request)
    },
    copyWorkspaceText(text) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.copyWorkspaceText, text)
    },
    refreshWorkspaceFolder(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.refreshWorkspaceFolder, request)
    },
    restoreWorkspaceMainFile(request) {
      return ipcRenderer.invoke(
        WORKSPACE_PERSISTENCE_CHANNELS.restoreWorkspaceMainFile,
        request
      )
    },
    readWorkspaceDirectoryEntries(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.readWorkspaceDirectoryEntries, request)
    },
    readWorkspaceFile(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.readWorkspaceFile, request)
    },
    readWorkspaceTextFile(request) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.readWorkspaceTextFile, request)
    },
    setWorkspaceFolderWatch(rootPath, filePaths) {
      return ipcRenderer.invoke(WORKSPACE_PERSISTENCE_CHANNELS.setWorkspaceFolderWatch, rootPath, filePaths)
    },
    onWorkspaceFolderChanged(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const event = value as { rootPath?: unknown; changedPaths?: unknown }
        if (typeof event.rootPath === 'string') {
          const changedPaths = Array.isArray(event.changedPaths)
            ? event.changedPaths.filter((path): path is string => typeof path === 'string')
            : undefined
          handler({
            rootPath: event.rootPath,
            ...(changedPaths ? { changedPaths } : {})
          })
        }
      }
      ipcRenderer.on(WORKSPACE_PERSISTENCE_CHANNELS.workspaceFolderChanged, listener)
      return () => {
        ipcRenderer.removeListener(WORKSPACE_PERSISTENCE_CHANNELS.workspaceFolderChanged, listener)
      }
    }
  },
  workspaceHistory: {
    record(request) {
      return ipcRenderer.invoke(WORKSPACE_HISTORY_CHANNELS.record, request)
    },
    list(rootPath) {
      return ipcRenderer.invoke(WORKSPACE_HISTORY_CHANNELS.list, rootPath)
    },
    read(request) {
      return ipcRenderer.invoke(WORKSPACE_HISTORY_CHANNELS.read, request)
    },
    onShow(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(WORKSPACE_HISTORY_CHANNELS.show, listener)
      return () => ipcRenderer.removeListener(WORKSPACE_HISTORY_CHANNELS.show, listener)
    }
  },
  workspaceGit: createWorkspaceGitPreloadApi(ipcRenderer),
  workspaceTerminal: {
    create(request) {
      return ipcRenderer.invoke(WORKSPACE_TERMINAL_CHANNELS.create, request)
    },
    attach(sessionId) {
      return ipcRenderer.invoke(WORKSPACE_TERMINAL_CHANNELS.attach, sessionId)
    },
    write(request) {
      for (const data of chunkTerminalInput(request.data)) {
        ipcRenderer.send(WORKSPACE_TERMINAL_CHANNELS.write, {
          sessionId: request.sessionId,
          data
        })
      }
    },
    resize(request) {
      ipcRenderer.send(WORKSPACE_TERMINAL_CHANNELS.resize, request)
    },
    close(sessionId) {
      return ipcRenderer.invoke(WORKSPACE_TERMINAL_CHANNELS.close, sessionId)
    },
    onData(handler) {
      const listener = (_event: IpcRendererEvent, value: WorkspaceTerminalDataEvent): void => {
        handler(value)
      }
      ipcRenderer.on(WORKSPACE_TERMINAL_CHANNELS.data, listener)
      return () => ipcRenderer.removeListener(WORKSPACE_TERMINAL_CHANNELS.data, listener)
    },
    onExit(handler) {
      const listener = (_event: IpcRendererEvent, value: WorkspaceTerminalExitEvent): void => {
        handler(value)
      }
      ipcRenderer.on(WORKSPACE_TERMINAL_CHANNELS.exit, listener)
      return () => ipcRenderer.removeListener(WORKSPACE_TERMINAL_CHANNELS.exit, listener)
    },
    onSetPanelOpen(handler) {
      return onBooleanCommand(WORKSPACE_TERMINAL_CHANNELS.setPanelOpen, handler)
    },
    onToggleMaximized(handler) {
      return onTerminalCommand(WORKSPACE_TERMINAL_CHANNELS.toggleMaximized, handler)
    },
    onNewSession(handler) {
      return onTerminalCommand(WORKSPACE_TERMINAL_CHANNELS.newSession, handler)
    },
    onCloseActiveSession(handler) {
      return onTerminalCommand(WORKSPACE_TERMINAL_CHANNELS.closeActiveSession, handler)
    },
    onNextSession(handler) {
      return onTerminalCommand(WORKSPACE_TERMINAL_CHANNELS.nextSession, handler)
    },
    onPreviousSession(handler) {
      return onTerminalCommand(WORKSPACE_TERMINAL_CHANNELS.previousSession, handler)
    }
  },
  documentToolControl: {
    onReviewSessionRevoked(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown) => { if (isReviewId(value)) handler(value) }
      ipcRenderer.on(TYLINA_MCP_CONTROL_CHANNELS.reviewSessionRevoked, listener)
      return () => ipcRenderer.removeListener(TYLINA_MCP_CONTROL_CHANNELS.reviewSessionRevoked, listener)
    },
    onCancel(handler) {
      const listener = (_event: IpcRendererEvent, requestId: unknown): void => {
        if (typeof requestId === 'string' && requestId.length > 0 && requestId.length <= 256) handler(requestId)
      }
      ipcRenderer.on(TYLINA_MCP_CONTROL_CHANNELS.cancel, listener)
      return () => ipcRenderer.removeListener(TYLINA_MCP_CONTROL_CHANNELS.cancel, listener)
    },
    onRequest(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        const request = normalizeTylinaMcpRendererRequest(value)
        if (!request) return
        void handler(request).then(
          (result) => ipcRenderer.send(TYLINA_MCP_CONTROL_CHANNELS.response, {
            requestId: request.requestId,
            ok: true,
            result
          }),
          (error) => ipcRenderer.send(TYLINA_MCP_CONTROL_CHANNELS.response, {
            requestId: request.requestId,
            ok: false,
            error: (
              error instanceof Error ? error.message : String(error)
            ).slice(0, 8_192) || 'Tylina renderer control failed'
          })
        )
      }
      ipcRenderer.on(TYLINA_MCP_CONTROL_CHANNELS.request, listener)
      return () => ipcRenderer.removeListener(
        TYLINA_MCP_CONTROL_CHANNELS.request,
        listener
      )
    }
  },
  workspaceAgent: {
    manageExternalConnection(request) {
      return ipcRenderer.invoke(EXTERNAL_AGENT_CONNECTION_CHANNEL, request)
    },
    managedSkills: createManagedSkillsPreload(ipcRenderer),
    listAgents() {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.listAgents)
    },
    listConfiguredAgents() {
      return ipcRenderer.invoke(
        WORKSPACE_AGENT_CHANNELS.listConfiguredAgents
      )
    },
    saveConfiguredAgent(request) {
      return ipcRenderer.invoke(
        WORKSPACE_AGENT_CHANNELS.saveConfiguredAgent,
        request
      )
    },
    removeConfiguredAgent(request) {
      return ipcRenderer.invoke(
        WORKSPACE_AGENT_CHANNELS.removeConfiguredAgent,
        request
      )
    },
    testAgentConnection(request) {
      return ipcRenderer.invoke(
        WORKSPACE_AGENT_CHANNELS.testAgentConnection,
        request
      )
    },
    listConfiguredMcpServers() {
      return ipcRenderer.invoke(
        WORKSPACE_AGENT_CHANNELS.listConfiguredMcpServers
      )
    },
    saveConfiguredMcpServer(request) {
      return ipcRenderer.invoke(
        WORKSPACE_AGENT_CHANNELS.saveConfiguredMcpServer,
        request
      )
    },
    removeConfiguredMcpServer(request) {
      return ipcRenderer.invoke(
        WORKSPACE_AGENT_CHANNELS.removeConfiguredMcpServer,
        request
      )
    },
    testMcpServerConnection(request) {
      return ipcRenderer.invoke(
        WORKSPACE_AGENT_CHANNELS.testMcpServerConnection,
        request
      )
    },
    create(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.create, request)
    },
    listSessions(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.listSessions, request)
    },
    restoreSession(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.restoreSession, request)
    },
    deleteSession(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.deleteSession, request)
    },
    reconnect(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.reconnect, request)
    },
    authenticate(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.authenticate, request)
    },
    prompt(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.prompt, request)
    },
    cancel(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.cancel, request)
    },
    close(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.close, request)
    },
    setConfigOption(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.setConfigOption, request)
    },
    respondPermission(request) {
      return ipcRenderer.invoke(WORKSPACE_AGENT_CHANNELS.respondPermission, request)
    },
    onCatalogChanged(handler) {
      return onCommand(WORKSPACE_AGENT_CHANNELS.catalogChanged, handler)
    },
    onMcpServersChanged(handler) {
      return onCommand(WORKSPACE_AGENT_CHANNELS.mcpServersChanged, handler)
    },
    onEvent(handler) {
      const listener = (_event: IpcRendererEvent, value: WorkspaceAgentEvent): void => {
        handler(value)
      }
      ipcRenderer.on(WORKSPACE_AGENT_CHANNELS.event, listener)
      return () => ipcRenderer.removeListener(WORKSPACE_AGENT_CHANNELS.event, listener)
    },
    onSetPanelOpen(handler) {
      return onBooleanCommand(WORKSPACE_AGENT_CHANNELS.setPanelOpen, handler)
    },
    onShow(handler) {
      return onCommand(WORKSPACE_AGENT_CHANNELS.show, handler)
    }
  },
  templateGallery: {
    prepareForInsertion(template) {
      return ipcRenderer.invoke(TEMPLATE_GALLERY_CHANNELS.prepareForInsertion, template)
    },
    markUsed(template) {
      return ipcRenderer.invoke(TEMPLATE_GALLERY_CHANNELS.markUsed, template)
    },
    loadCatalog() {
      return ipcRenderer.invoke(TEMPLATE_GALLERY_CHANNELS.loadCatalog)
    },
    loadBundledCatalog() {
      return ipcRenderer.invoke(TEMPLATE_GALLERY_CHANNELS.loadBundledCatalog)
    },
    loadState() {
      return ipcRenderer.invoke(TEMPLATE_GALLERY_CHANNELS.loadState)
    },
    setFavorite(template, isFavorite) {
      return ipcRenderer.invoke(TEMPLATE_GALLERY_CHANNELS.setFavorite, template, isFavorite)
    },
    initializeAsDraft(template) {
      return ipcRenderer.invoke(TEMPLATE_GALLERY_CHANNELS.initializeAsDraft, template)
    },
    initializeInFolder(template) {
      return ipcRenderer.invoke(TEMPLATE_GALLERY_CHANNELS.initializeInFolder, template)
    },
    onShowBrowser(handler) {
      const listener = (_event: IpcRendererEvent, payload: unknown): void => {
        handler((payload as Parameters<typeof handler>[0]) ?? null)
      }
      ipcRenderer.on(TEMPLATE_GALLERY_CHANNELS.showBrowser, listener)
      return () => {
        ipcRenderer.removeListener(TEMPLATE_GALLERY_CHANNELS.showBrowser, listener)
      }
    }
  },
  symbolPalette: {
    onShow(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(SYMBOL_PALETTE_CHANNELS.show, listener)
      return () => ipcRenderer.removeListener(SYMBOL_PALETTE_CHANNELS.show, listener)
    }
  }
}

contextBridge.exposeInMainWorld('tylina', api)

function onTerminalCommand(channel: string, handler: () => void): () => void {
  const listener = (): void => handler()
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

function onCommand(channel: string, handler: () => void): () => void {
  const listener = (): void => handler()
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

function onBooleanCommand(
  channel: string,
  handler: (value: boolean) => void
): () => void {
  const listener = (_event: IpcRendererEvent, value: unknown): void => {
    if (typeof value === 'boolean') handler(value)
  }
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

function onPresenterState(handler: (state: PresenterState | null) => void): () => void {
  const listener = (_event: IpcRendererEvent, value: unknown): void => {
    if (value === null) {
      handler(null)
      return
    }
    const state = normalizePresenterState(value)
    if (state) handler(state)
  }
  ipcRenderer.on(PRESENTER_CHANNELS.state, listener)
  return () => ipcRenderer.removeListener(PRESENTER_CHANNELS.state, listener)
}
