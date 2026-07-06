import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join } from 'node:path'

import {
  createDefaultSidecarProcessOptions,
  createDocumentIntelligenceService,
  registerDocumentIntelligenceIpc
} from './document-intelligence-service'
import {
  createSourceEditorLanguageService,
  forwardSourceEditorLanguageServiceNotifications,
  registerSourceEditorLanguageServiceIpc
} from './source-editor-language-service-ipc'
import {
  createWorkspacePersistenceService,
  registerWorkspacePersistenceIpc
} from './workspace-persistence-service'
import {
  createTylinaUserDataDir,
  createWorkspacePersistencePaths
} from './workspace-persistence-paths'

const isDev = !app.isPackaged
const remoteDebuggingPort = process.env.TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT?.trim()
const sourceEditorLanguageService = createSourceEditorLanguageService()
const workspacePersistencePaths = createWorkspacePersistencePaths(
  createTylinaUserDataDir({
    appDataPath: app.getPath('appData'),
    overridePath: process.env.TYLINA_USER_DATA_DIR
  })
)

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
})
