import { app, BrowserWindow, clipboard, ipcMain, Menu, nativeTheme, shell } from 'electron'
import { join } from 'node:path'

import {
  createDefaultSidecarProcessOptions,
  createDocumentIntelligenceService,
  registerDocumentIntelligenceIpc
} from './document-intelligence/service'
import {
  createSourceEditorLanguageService,
  registerSourceEditorLanguageServiceIpc
} from './source-editor/language-service-ipc'
import {
  createWorkspacePersistenceService,
  registerWorkspacePersistenceIpc
} from './workspace-persistence/service'
import {
  createTylinaUserDataDir,
  createWorkspacePersistencePaths
} from './workspace-persistence/paths'
import {
  createTemplateGalleryService,
  registerTemplateGalleryIpc
} from './template-gallery/service'
import { createTemplateTinymistCommandExecutor } from './template-gallery/tinymist-command'
import { createApplicationMenuTemplate } from './application/menu'
import { EDITOR_COMMAND_CHANNELS } from '../shared/editor-commands'
import type {
  DocumentContextMenuRequest,
  DocumentContextMenuResult
} from '../shared/editor-commands'
import {
  TYLINA_TYPST_SOURCE_MIME,
  MARKDOWN_CLIPBOARD_MIME,
  TEX_CLIPBOARD_MIMES,
  VSCODE_COPY_METADATA_MIME,
  VSCODE_EDITOR_DATA_MIME,
  readCodeEditorLanguage,
  type EditorClipboardPayload
} from '../shared/clipboard'
import { createMainWindow } from './application/window'
import { createHostPathActions } from './application/path-actions'
import { createExportFileService, registerExportIpc } from './export/service'
import {
  selectExportDirectory,
  selectExportFile,
  selectImageFile,
  selectTemplateProjectFolder,
  selectTypstFile,
  selectWorkspaceFolder,
  selectWorkspaceItem
} from './application/dialogs'
import {
  createImageInsertCommandFromBytes,
  readLocalImageInsertCommand
} from './application/image-insertion'
import {
  EDITOR_SETTINGS_CHANNELS,
  normalizeColorThemePreference,
  normalizeWhitespaceHintDisplay,
  type ColorThemePreference,
  type WhitespaceHintDisplay
} from '../shared/editor-settings'
import { TEMPLATE_GALLERY_CHANNELS } from '../shared/template-gallery'
import { EXPORT_CHANNELS } from '../shared/export'
import { SYMBOL_PALETTE_CHANNELS } from '../shared/symbol-palette'
import { EDITOR_TOOLS_CHANNELS } from '../shared/editor-tools'
import {
  createProfilingTraceService,
  registerProfilingTraceIpc
} from './profiling/trace-service'
import {
  normalizeLocalePreference,
  resolveAppLocale,
  translate,
  type AppLocale,
  type LocalePreference
} from '../shared/locale'
import { createWorkspaceHistoryService } from './workspace-history/service'
import { registerWorkspaceHistoryIpc } from './workspace-history/ipc'
import { WORKSPACE_HISTORY_CHANNELS } from '../shared/workspace-history'
import { CONTENT_IMPORT_CHANNELS } from '../shared/content-import'
import {
  createWorkspaceTerminalService,
  registerWorkspaceTerminalIpc
} from './workspace-terminal/service'
import { WORKSPACE_TERMINAL_CHANNELS } from '../shared/workspace-terminal'
import {
  APPLICATION_MENU_CHANNELS,
  DEFAULT_APPLICATION_MENU_DISPLAY_STATE,
  DISPLAY_MENU_ITEM_IDS,
  normalizeApplicationMenuDisplayState,
  type ApplicationMenuDisplayState
} from '../shared/application-menu'
import { createPresenterService, registerPresenterIpc } from './presenter/service'
import { PRESENTER_CHANNELS } from '../shared/presenter'

const isDev = !app.isPackaged
const remoteDebuggingPort = process.env.TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT?.trim()
const sourceEditorLanguageService = createSourceEditorLanguageService()
const templateLanguageService = createSourceEditorLanguageService()
const workspacePersistencePaths = createWorkspacePersistencePaths(
  createTylinaUserDataDir({
    appDataPath: app.getPath('appData'),
    overridePath: process.env.TYLINA_USER_DATA_DIR
  })
)
const hostPathActions = createHostPathActions({
  platform: process.platform,
  revealPath: (path) => shell.showItemInFolder(path),
  openPath: async (path) => {
    await shell.openPath(path)
  }
})
const workspaceHistoryService = createWorkspaceHistoryService({
  historyDirPath: workspacePersistencePaths.historyDirPath
})
const workspaceTerminalService = createWorkspaceTerminalService()
const presenterService = createPresenterService({
  isDev,
  preloadPath: join(__dirname, '../preload/presenter.mjs'),
  rendererHtmlPath: join(__dirname, '../renderer/presenter.html'),
  rendererUrl: process.env.ELECTRON_RENDERER_URL
})
let editorWindow: BrowserWindow | null = null
let whitespaceHintDisplay: WhitespaceHintDisplay = 'symbol'
let colorTheme: ColorThemePreference = 'system'
let localePreference: LocalePreference = 'system'
let applicationMenuDisplayState: ApplicationMenuDisplayState = {
  ...DEFAULT_APPLICATION_MENU_DISPLAY_STATE
}

if (isDev && remoteDebuggingPort) {
  app.commandLine.appendSwitch('remote-debugging-port', remoteDebuggingPort)
}

registerDocumentIntelligenceIpc(
  ipcMain,
  createDocumentIntelligenceService(createDefaultSidecarProcessOptions())
)
registerSourceEditorLanguageServiceIpc(ipcMain, sourceEditorLanguageService)
const workspacePersistenceService = createWorkspacePersistenceService({
  settingsFilePath: workspacePersistencePaths.settingsFilePath,
  recentFilePath: workspacePersistencePaths.recentFilePath,
  draftsDirPath: workspacePersistencePaths.draftsDirPath,
  selectWorkspaceItem,
  selectTypstFile,
  selectWorkspaceFolder,
  revealPathInFinder: (path) => shell.showItemInFolder(path),
  showPathInfo: hostPathActions.showPathInfo,
  openPath: hostPathActions.openPath,
  copyText: (text) => clipboard.writeText(text),
  deleteAppWorkspaceData: (rootPath) => workspaceHistoryService.deleteWorkspace(rootPath),
  moveAppWorkspaceData: (fromRootPath, toRootPath) =>
    workspaceHistoryService.moveWorkspace(fromRootPath, toRootPath)
})
registerWorkspacePersistenceIpc(
  ipcMain,
  workspacePersistenceService
)
registerWorkspaceHistoryIpc(ipcMain, workspaceHistoryService)
registerWorkspaceTerminalIpc(ipcMain, workspaceTerminalService)
registerPresenterIpc(ipcMain, presenterService)
ipcMain.on(APPLICATION_MENU_CHANNELS.updateDisplayState, (_event, value: unknown) => {
  const state = normalizeApplicationMenuDisplayState(value)
  if (!state) return
  applicationMenuDisplayState = state
  updateApplicationMenuDisplayChecks(state)
})
const templateGalleryService = createTemplateGalleryService({
  templateStateFilePath: workspacePersistencePaths.templateStateFilePath,
  draftsDirPath: workspacePersistencePaths.draftsDirPath,
  selectTemplateProjectFolder,
  executeTinymistCommand: createTemplateTinymistCommandExecutor({
    service: templateLanguageService,
    rootPath: workspacePersistencePaths.versionDir
  })
})
registerTemplateGalleryIpc(ipcMain, templateGalleryService, () => refreshApplicationMenu())
registerExportIpc(
  ipcMain,
  createExportFileService({
    draftsDirPath: workspacePersistencePaths.draftsDirPath,
    chooseFile: selectExportFile,
    chooseDirectory: selectExportDirectory,
    revealPath: (path) => shell.showItemInFolder(path)
  })
)
registerProfilingTraceIpc(ipcMain, createProfilingTraceService())
ipcMain.handle(
  EDITOR_SETTINGS_CHANNELS.updateWhitespaceHintDisplay,
  (_event, value: unknown) => {
    const display = normalizeWhitespaceHintDisplay(value)
    if (display && display !== whitespaceHintDisplay) {
      whitespaceHintDisplay = display
      void refreshApplicationMenu()
    }
  }
)
ipcMain.handle(
  EDITOR_SETTINGS_CHANNELS.updateColorTheme,
  (_event, value: unknown) => {
    const theme = normalizeColorThemePreference(value)
    if (theme && theme !== colorTheme) {
      colorTheme = theme
      nativeTheme.themeSource = theme
      void refreshApplicationMenu()
    }
  }
)
ipcMain.handle(EDITOR_SETTINGS_CHANNELS.updateLocale, (_event, value: unknown) => {
  const locale = normalizeLocalePreference(value)
  if (locale && locale !== localePreference) {
    localePreference = locale
    void refreshApplicationMenu()
  }
})
ipcMain.handle(CONTENT_IMPORT_CHANNELS.readClipboard, () => readEditorClipboardPayload())
ipcMain.handle(
  EDITOR_COMMAND_CHANNELS.showDocumentContextMenu,
  (event, request: DocumentContextMenuRequest) =>
    new Promise<DocumentContextMenuResult>((resolve) => {
      const selectedText = request.selectedText
      const pastePayload = readEditorClipboardPayload()
      const locale = resolveAppLocale(localePreference, app.getLocale())
      let settled = false
      const settle = (result: DocumentContextMenuResult): void => {
        if (!settled) {
          settled = true
          resolve(result)
        }
      }
      const menu = Menu.buildFromTemplate([
        {
          label: translate(locale, 'menu.cut'),
          accelerator: 'CmdOrCtrl+X',
          enabled: request.canEdit && selectedText.length > 0,
          click: () => {
            clipboard.writeText(selectedText)
            settle({ command: 'cut' })
          }
        },
        {
          label: translate(locale, 'menu.copy'),
          accelerator: 'CmdOrCtrl+C',
          enabled: selectedText.length > 0,
          click: () => {
            clipboard.writeText(selectedText)
            settle({ command: 'copy' })
          }
        },
        {
          label: translate(locale, 'menu.paste'),
          accelerator: 'CmdOrCtrl+V',
          enabled: request.canEdit && hasClipboardText(pastePayload),
          click: () => settle({
            command: 'paste',
            paste: { mode: 'smart', payload: pastePayload }
          })
        },
        {
          label: translate(locale, 'menu.pasteAsPlainText'),
          accelerator: 'CmdOrCtrl+Shift+V',
          enabled: request.canEdit && pastePayload.plainText.length > 0,
          click: () => settle({
            command: 'paste',
            paste: { mode: 'plain-text', payload: pastePayload }
          })
        },
        {
          label: translate(locale, 'menu.pasteRichTextAsTypst'),
          enabled: request.canEdit && pastePayload.html.length > 0,
          click: () => settle({
            command: 'paste',
            paste: { mode: 'rich-text', payload: pastePayload }
          })
        },
        {
          label: translate(locale, 'menu.pasteMarkdownAsTypst'),
          enabled: request.canEdit && pastePayload.plainText.length > 0,
          click: () => settle({
            command: 'paste',
            paste: { mode: 'markdown', payload: pastePayload }
          })
        }
      ])
      menu.popup({
        window: BrowserWindow.fromWebContents(event.sender) ?? undefined,
        callback: () => settle(null)
      })
    })
)

function createWindow(): void {
  const window = createMainWindow({
    isDev,
    preloadPath: join(__dirname, '../preload/index.mjs'),
    rendererHtmlPath: join(__dirname, '../renderer/index.html'),
    rendererUrl: process.env.ELECTRON_RENDERER_URL,
    sourceEditorLanguageService
  })
  editorWindow = window
  window.once('closed', () => {
    if (editorWindow === window) editorWindow = null
  })
}

void app.whenReady().then(() => {
  void refreshApplicationMenu()
  createWindow()

  app.on('activate', () => {
    if (!editorWindow || editorWindow.isDestroyed()) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  workspacePersistenceService.dispose()
  workspaceTerminalService.dispose()
  presenterService.dispose()
  sourceEditorLanguageService.dispose?.()
  templateLanguageService.dispose?.()
})

async function refreshApplicationMenu(): Promise<void> {
  const state = await templateGalleryService.loadMenuState().catch(() => null)
  const locale = resolveAppLocale(localePreference, app.getLocale())
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      createApplicationMenuTemplate({
        appName: app.name,
        platform: process.platform,
        templateState: state ?? null,
        whitespaceHintDisplay,
        colorTheme,
        locale,
        localePreference,
        displayState: applicationMenuDisplayState,
        onSetWhitespaceHintDisplay: setWhitespaceHintDisplay,
        onSetColorTheme: setColorTheme,
        onSetLocale: setLocalePreference,
        onOpenTemplateGallery: () => showTemplateGallery(null),
        onOpenTemplate: (template) => showTemplateGallery({ spec: template.spec }),
        onOpenQuiver: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showQuiver),
        onInsertContent: (command) => showRendererAction(
          EDITOR_COMMAND_CHANNELS.insertMarkup,
          command
        ),
        onPasteClipboardImage: insertClipboardImage,
        onInsertLocalImage: () => void insertLocalImage(locale),
        onOpenSymbolPalette: () => showRendererAction(SYMBOL_PALETTE_CHANNELS.show),
        onOpenFonts: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showFonts),
        onOpenStatistics: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showStatistics),
        onOpenProfiling: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showProfiling),
        onQuickExportPdf: () => showExportAction(EXPORT_CHANNELS.quickPdf),
        onOpenExportTool: () => showExportAction(EXPORT_CHANNELS.showTool),
        onOpenImportTool: () => showRendererAction(CONTENT_IMPORT_CHANNELS.showTool),
        onTogglePrefixArea: () => showRendererAction(
          EDITOR_COMMAND_CHANNELS.togglePrefixArea
        ),
        onSetSplitView: (visible) => showRendererAction(
          APPLICATION_MENU_CHANNELS.setSplitView,
          visible
        ),
        onSetSidebarVisible: (visible) => showRendererAction(
          APPLICATION_MENU_CHANNELS.setSidebarVisible,
          visible
        ),
        onSetTerminalVisible: (visible) => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.setPanelOpen,
          visible
        ),
        onOpenPresenter: () => showRendererAction(PRESENTER_CHANNELS.show),
        onUndo: () => showRendererAction(EDITOR_COMMAND_CHANNELS.undo),
        onRedo: () => showRendererAction(EDITOR_COMMAND_CHANNELS.redo),
        onPaste: (mode) => showRendererAction(
          EDITOR_COMMAND_CHANNELS.paste,
          { mode, payload: readEditorClipboardPayload() }
        ),
        onFormat: (command) => showRendererAction(
          EDITOR_COMMAND_CHANNELS.format,
          command
        ),
        onFormatDocument: () => showRendererAction(
          EDITOR_COMMAND_CHANNELS.formatDocument
        ),
        onOpenHistory: () => showRendererAction(WORKSPACE_HISTORY_CHANNELS.show),
        onToggleTerminalMaximized: () => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.toggleMaximized
        ),
        onNewTerminal: () => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.newSession
        ),
        onCloseActiveTerminal: () => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.closeActiveSession
        ),
        onNextTerminal: () => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.nextSession
        ),
        onPreviousTerminal: () => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.previousSession
        ),
        onOpenAbout: () => showRendererAction(
          EDITOR_TOOLS_CHANNELS.showAbout,
          { version: app.getVersion() }
        )
      })
    )
  )
}

function readEditorClipboardPayload(): EditorClipboardPayload {
  const plainText = clipboard.readText()
  const html = clipboard.readHTML()
  const typstSource = readClipboardCustomText(TYLINA_TYPST_SOURCE_MIME)
  const markdownText = readClipboardCustomText(MARKDOWN_CLIPBOARD_MIME)
  let texRepresentation: { mimeType: string; text: string } | undefined
  for (const mimeType of TEX_CLIPBOARD_MIMES) {
    const text = readClipboardCustomText(mimeType)
    if (text === undefined) continue
    texRepresentation = { mimeType, text }
    break
  }
  const editorData = readClipboardCustomText(VSCODE_EDITOR_DATA_MIME)
  const copyMetadata = readClipboardCustomText(VSCODE_COPY_METADATA_MIME)
  const codeEditorLanguage = readCodeEditorLanguage(editorData ?? '')
  const representations = [
    ...(clipboardHas('text/plain') || plainText
      ? [{ mimeType: 'text/plain', text: plainText }]
      : []),
    ...(clipboardHas('text/html') || html
      ? [{ mimeType: 'text/html', text: html }]
      : []),
    ...(typstSource !== undefined
      ? [{ mimeType: TYLINA_TYPST_SOURCE_MIME, text: typstSource }]
      : []),
    ...(markdownText !== undefined
      ? [{ mimeType: MARKDOWN_CLIPBOARD_MIME, text: markdownText }]
      : []),
    ...(texRepresentation ? [{
      mimeType: texRepresentation.mimeType,
      text: texRepresentation.text
    }] : []),
    ...(copyMetadata !== undefined
      ? [{ mimeType: VSCODE_COPY_METADATA_MIME, text: copyMetadata }]
      : []),
    ...(editorData !== undefined
      ? [{ mimeType: VSCODE_EDITOR_DATA_MIME, text: editorData }]
      : [])
  ]
  return {
    plainText,
    html,
    ...(typstSource !== undefined ? { typstSource } : {}),
    ...(markdownText !== undefined ? { markdownText } : {}),
    ...(texRepresentation ? { texSource: texRepresentation.text } : {}),
    ...(editorData !== undefined || copyMetadata !== undefined ? { codeEditor: true } : {}),
    ...(codeEditorLanguage ? { codeEditorLanguage } : {}),
    representations
  }
}

function readClipboardCustomText(mime: string): string | undefined {
  try {
    if (!clipboardHas(mime)) return undefined
    return clipboard.readBuffer(mime).toString('utf8')
  } catch {
    return undefined
  }
}

function clipboardHas(mime: string): boolean {
  try {
    return clipboard.has(mime)
  } catch {
    return false
  }
}

function hasClipboardText(payload: EditorClipboardPayload): boolean {
  return payload.typstSource !== undefined ||
    payload.markdownText !== undefined ||
    payload.texSource !== undefined ||
    Boolean(payload.plainText || payload.html)
}

function updateApplicationMenuDisplayChecks(state: ApplicationMenuDisplayState): void {
  const menu = Menu.getApplicationMenu()
  const splitView = menu?.getMenuItemById(DISPLAY_MENU_ITEM_IDS.splitView)
  const sidebar = menu?.getMenuItemById(DISPLAY_MENU_ITEM_IDS.sidebar)
  const terminal = menu?.getMenuItemById(DISPLAY_MENU_ITEM_IDS.terminal)
  if (splitView) splitView.checked = state.splitView
  if (sidebar) sidebar.checked = state.sidebarVisible
  if (terminal) terminal.checked = state.terminalVisible
}

function insertClipboardImage(): void {
  const image = clipboard.readImage()
  const command = image.isEmpty()
    ? { kind: 'error', reason: 'empty-clipboard' } as const
    : createImageInsertCommandFromBytes({
        contents: image.toPNG(),
        mimeType: 'image/png',
        suggestedName: 'image.png',
        emptyReason: 'empty-clipboard'
      })
  showRendererAction(EDITOR_COMMAND_CHANNELS.insertImage, command)
}

async function insertLocalImage(locale: AppLocale): Promise<void> {
  const path = await selectImageFile({ title: translate(locale, 'menu.insertLocalImage') })
  if (!path) return
  showRendererAction(
    EDITOR_COMMAND_CHANNELS.insertImage,
    await readLocalImageInsertCommand({ path })
  )
}

function setLocalePreference(locale: LocalePreference): void {
  localePreference = locale
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(EDITOR_SETTINGS_CHANNELS.setLocale, locale)
  void refreshApplicationMenu()
}

function setColorTheme(theme: ColorThemePreference): void {
  colorTheme = theme
  nativeTheme.themeSource = theme
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(EDITOR_SETTINGS_CHANNELS.setColorTheme, theme)
  void refreshApplicationMenu()
}

function setWhitespaceHintDisplay(display: WhitespaceHintDisplay): void {
  whitespaceHintDisplay = display
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(
    EDITOR_SETTINGS_CHANNELS.setWhitespaceHintDisplay,
    display
  )
  void refreshApplicationMenu()
}

function showTemplateGallery(payload: { spec?: string } | null): void {
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(TEMPLATE_GALLERY_CHANNELS.showBrowser, payload)
}

function showExportAction(channel: string): void {
  showRendererAction(channel)
}

function showRendererAction(channel: string, payload?: unknown): void {
  const targetWindow = getEditorWindow()
  if (payload === undefined) {
    targetWindow?.webContents.send(channel)
  } else {
    targetWindow?.webContents.send(channel, payload)
  }
}

function getEditorWindow(): BrowserWindow | null {
  return editorWindow && !editorWindow.isDestroyed() ? editorWindow : null
}
