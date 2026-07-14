import { BrowserWindow, screen, shell } from 'electron'

export function createPresenterAudienceWindow({
  ownerWindow,
  isDev,
  preloadPath,
  rendererHtmlPath,
  rendererUrl
}: {
  ownerWindow: BrowserWindow
  isDev: boolean
  preloadPath: string
  rendererHtmlPath: string
  rendererUrl?: string
}): BrowserWindow {
  const ownerDisplay = screen.getDisplayMatching(ownerWindow.getBounds())
  const targetDisplay = screen.getAllDisplays().find(
    (display) => display.id !== ownerDisplay.id
  ) ?? ownerDisplay
  const audienceWindow = new BrowserWindow({
    x: targetDisplay.bounds.x,
    y: targetDisplay.bounds.y,
    width: targetDisplay.bounds.width,
    height: targetDisplay.bounds.height,
    minWidth: 640,
    minHeight: 360,
    title: 'Tylina Presenter',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    fullscreen: true,
    fullscreenable: true,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: false
    }
  })

  audienceWindow.once('ready-to-show', () => audienceWindow.show())
  audienceWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isDev && rendererUrl) {
    const baseUrl = rendererUrl.endsWith('/') ? rendererUrl : `${rendererUrl}/`
    void audienceWindow.loadURL(new URL('presenter.html', baseUrl).toString())
  } else {
    void audienceWindow.loadFile(rendererHtmlPath)
  }

  return audienceWindow
}
