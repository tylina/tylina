import {
  BrowserWindow,
  shell,
  type BrowserWindowConstructorOptions
} from 'electron'

import { forwardSourceEditorLanguageServiceNotifications } from '../source-editor/language-service-ipc'
import { type SourceEditorLanguageService } from '@tylina/node-runtime/language-service'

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
  const mainWindow = new BrowserWindow(createMainWindowOptions({ preloadPath }))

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

export function createMainWindowOptions({
  preloadPath
}: {
  preloadPath: string
}): BrowserWindowConstructorOptions {
  return {
    width: 1280,
    height: 900,
    minWidth: 900,
    minHeight: 640,
    title: 'Tylina',
    backgroundColor: '#ffffff',
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: false,
      backgroundThrottling: false
    }
  }
}
