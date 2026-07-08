import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  createDefaultSidecarProcessOptions,
  createDocumentIntelligenceService,
  registerDocumentIntelligenceIpc
} from './document-intelligence-service'
import {
  createSourceEditorLanguageService,
  forwardSourceEditorLanguageServiceNotifications,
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
import { createWhitespaceHintDisplaySubmenu } from './editor-settings-menu'
import { createTemplateGallerySubmenu } from './template-gallery/menu'
import {
  EDITOR_SETTINGS_CHANNELS,
  normalizeWhitespaceHintDisplay,
  type WhitespaceHintDisplay
} from '../shared/editor-settings'
import { TEMPLATE_GALLERY_CHANNELS, type TemplateGalleryState } from '../shared/template-gallery'
import { createTinymistClientConfiguration } from '../shared/tinymist-client-config'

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
let whitespaceHintDisplay: WhitespaceHintDisplay = 'symbol'
let templateLanguageServiceInitializePromise: Promise<unknown> | null = null

if (isDev && remoteDebuggingPort) {
  app.commandLine.appendSwitch('remote-debugging-port', remoteDebuggingPort)
}

registerDocumentIntelligenceIpc(
  ipcMain,
  createDocumentIntelligenceService(createDefaultSidecarProcessOptions())
)
registerSourceEditorLanguageServiceIpc(ipcMain, sourceEditorLanguageService)
registerWorkspacePersistenceIpc(
  ipcMain,
  createWorkspacePersistenceService({
    settingsFilePath: workspacePersistencePaths.settingsFilePath,
    recentFilePath: workspacePersistencePaths.recentFilePath,
    draftsDirPath: workspacePersistencePaths.draftsDirPath,
    selectWorkspaceItem: async () => {
      const result = await dialog.showOpenDialog({
        title: 'Open Typst File or Folder',
        properties: ['openFile', 'openDirectory', 'createDirectory'],
        filters: [{ name: 'Typst', extensions: ['typ'] }]
      })
      if (result.canceled) {
        return null
      }
      const path = result.filePaths[0]
      if (!path) {
        return null
      }
      return path.endsWith('.typ') ? { kind: 'file', path } : { kind: 'workspace', path }
    },
    selectTypstFile: async () => {
      const result = await dialog.showOpenDialog({
        title: 'Open Typst File',
        properties: ['openFile'],
        filters: [{ name: 'Typst', extensions: ['typ'] }]
      })
      return result.canceled ? null : result.filePaths[0] ?? null
    },
    selectWorkspaceFolder: async () => {
      const result = await dialog.showOpenDialog({
        title: 'Open Workspace Folder',
        properties: ['openDirectory', 'createDirectory']
      })
      return result.canceled ? null : result.filePaths[0] ?? null
    }
  })
)
const templateGalleryService = createTemplateGalleryService({
  templateStateFilePath: workspacePersistencePaths.templateStateFilePath,
  draftsDirPath: workspacePersistencePaths.draftsDirPath,
  selectTemplateProjectFolder: async () => {
    const result = await dialog.showOpenDialog({
      title: 'Create Typst Project from Template',
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled ? null : result.filePaths[0] ?? null
  },
  executeTinymistCommand: async (command, args) => {
    await ensureTemplateLanguageServiceInitialized()
    return templateLanguageService.request('workspace/executeCommand', {
      command,
      arguments: args
    })
  }
})
registerTemplateGalleryIpc(ipcMain, templateGalleryService, () => refreshApplicationMenu())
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

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 900,
    minHeight: 640,
    title: 'Tylina',
    backgroundColor: '#ffffff',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      contextIsolation: true,
      sandbox: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
  })
  const stopForwardingSourceEditorLanguageService =
    forwardSourceEditorLanguageServiceNotifications({
      service: sourceEditorLanguageService,
      webContents: mainWindow.webContents
    })
  mainWindow.once('closed', stopForwardingSourceEditorLanguageService)

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

void app.whenReady().then(() => {
  void refreshApplicationMenu()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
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
  sourceEditorLanguageService.dispose?.()
  templateLanguageService.dispose?.()
})

async function ensureTemplateLanguageServiceInitialized(): Promise<void> {
  if (!templateLanguageServiceInitializePromise) {
    const rootPath = workspacePersistencePaths.versionDir
    const rootUri = pathToFileURL(`${rootPath}/`).toString()
    templateLanguageServiceInitializePromise = templateLanguageService
      .request('initialize', {
        processId: null,
        rootPath,
        rootUri,
        capabilities: {
          workspace: {
            configuration: true,
            executeCommand: {
              dynamicRegistration: false
            },
            workspaceFolders: true
          }
        },
        initializationOptions: createTinymistClientConfiguration(),
        workspaceFolders: [{ uri: rootUri, name: 'Tylina Templates' }]
      })
      .then(async (result) => {
        await templateLanguageService.notify('initialized', {})
        return result
      })
      .catch((error) => {
        templateLanguageServiceInitializePromise = null
        throw error
      })
  }

  await templateLanguageServiceInitializePromise
}

async function refreshApplicationMenu(): Promise<void> {
  const state = await templateGalleryService.loadMenuState().catch(() => null)
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(createApplicationMenuTemplate(state ?? null))
  )
}

function createApplicationMenuTemplate(state: TemplateGalleryState | null): MenuItemConstructorOptions[] {
  const templatesSubmenu = createTemplateGallerySubmenu({
    favoriteTemplates: state?.favoriteTemplates ?? [],
    recentTemplates: state?.recentTemplates ?? [],
    onOpenGallery: () => showTemplateGallery(null),
    onOpenTemplate: (template) => showTemplateGallery({ spec: template.spec })
  })

  return [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }]
          } satisfies MenuItemConstructorOptions
        ]
      : []),
    {
      label: 'File',
      submenu: [{ role: process.platform === 'darwin' ? 'close' : 'quit' }]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'Templates',
      submenu: templatesSubmenu
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Whitespace Hints',
          submenu: createWhitespaceHintDisplaySubmenu({
            selectedDisplay: whitespaceHintDisplay,
            onSetDisplay: setWhitespaceHintDisplay
          })
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }]
    }
  ]
}

function setWhitespaceHintDisplay(display: WhitespaceHintDisplay): void {
  whitespaceHintDisplay = display
  const targetWindow = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  targetWindow?.webContents.send(
    EDITOR_SETTINGS_CHANNELS.setWhitespaceHintDisplay,
    display
  )
  void refreshApplicationMenu()
}

function showTemplateGallery(payload: { spec?: string } | null): void {
  const targetWindow = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  targetWindow?.webContents.send(TEMPLATE_GALLERY_CHANNELS.showBrowser, payload)
}
