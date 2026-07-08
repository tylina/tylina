import { BrowserWindow, shell } from 'electron'

import {
  forwardSourceEditorLanguageServiceNotifications,
  type SourceEditorLanguageService
} from '../source-editor/language-service-ipc'

export function createMainWindow({
  isDev,
  preloadPath,
  rendererHtmlPath,
  rendererUrl,
  sourceEditorLanguageService
}: {
  isDev: boolean
  preloadPath: string
  rendererHtmlPath: string
  rendererUrl?: string
  sourceEditorLanguageService: SourceEditorLanguageService
}): BrowserWindow {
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
      preload: preloadPath,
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

  if (isDev && rendererUrl) {
    void mainWindow.loadURL(rendererUrl)
  } else {
    void mainWindow.loadFile(rendererHtmlPath)
  }

  return mainWindow
}
