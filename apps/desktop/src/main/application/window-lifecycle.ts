import type { App, BrowserWindow, IpcMain } from 'electron'
import { extname, resolve } from 'node:path'

import { APPLICATION_LIFECYCLE_CHANNELS } from '@tylina/editor-host/application-lifecycle'

export function collectTypstPathsFromArgv(argv: string[], workingDirectory: string): string[] {
  return argv.flatMap((value) => {
    if (value.startsWith('-') || extname(value).toLowerCase() !== '.typ') return []
    return [resolve(workingDirectory, value)]
  })
}

export class ApplicationWindowLifecycle {
  readonly #app: App
  readonly #ipcMain: IpcMain
  readonly #getWindow: () => BrowserWindow | null
  readonly #prepareToQuit: () => Promise<void>
  readonly #onQuitPreparationError: ((error: unknown) => void) | undefined
  readonly #pendingOpenPaths: string[] = []
  #rendererReady = false
  #approvedWindow: BrowserWindow | null = null
  #pendingClose: { id: number; window: BrowserWindow; quit: boolean } | null = null
  #quitPreparationPromise: Promise<void> | null = null
  #nextCloseId = 1
  #quitApproved = false

  constructor({
    app,
    ipcMain,
    getWindow,
    prepareToQuit = async () => undefined,
    onQuitPreparationError
  }: {
    app: App
    ipcMain: IpcMain
    getWindow(): BrowserWindow | null
    prepareToQuit?(): Promise<void>
    onQuitPreparationError?(error: unknown): void
  }) {
    this.#app = app
    this.#ipcMain = ipcMain
    this.#getWindow = getWindow
    this.#prepareToQuit = prepareToQuit
    this.#onQuitPreparationError = onQuitPreparationError
  }

  register(): void {
    this.#ipcMain.on(
      APPLICATION_LIFECYCLE_CHANNELS.completeClose,
      (event, requestId: unknown, ready: unknown) => {
        const pending = this.#pendingClose
        if (
          !pending ||
          event.sender !== pending.window.webContents ||
          requestId !== pending.id
        ) return
        this.#pendingClose = null
        if (ready !== true) return
        if (pending.quit) {
          this.#prepareAndApproveQuit()
          return
        }
        this.#approvedWindow = pending.window
        pending.window.close()
      }
    )
    this.#ipcMain.on(APPLICATION_LIFECYCLE_CHANNELS.readyForOpenTypstPaths, (event) => {
      const window = this.#getWindow()
      if (!window || event.sender !== window.webContents) return
      this.#rendererReady = true
      this.#flushOpenPaths()
    })
    this.#app.on('before-quit', (event) => {
      if (this.#quitApproved) return
      event.preventDefault()
      if (this.#quitPreparationPromise) return
      const window = this.#getWindow()
      if (!window || !this.#canRequestRendererClose(window)) {
        this.#prepareAndApproveQuit()
        return
      }
      this.#requestClose(window, true)
    })
  }

  attachWindow(window: BrowserWindow): void {
    this.#rendererReady = false
    this.#quitApproved = false
    window.on('close', (event) => {
      if (this.#quitApproved) return
      if (this.#approvedWindow === window) {
        this.#approvedWindow = null
        return
      }
      if (!this.#canRequestRendererClose(window)) return
      event.preventDefault()
      this.#requestClose(window, false)
    })
    window.webContents.on('render-process-gone', () => {
      this.#rendererReady = false
      const pending = this.#pendingClose
      if (!pending || pending.window !== window) return
      this.#pendingClose = null
      if (pending.quit) {
        this.#prepareAndApproveQuit()
        return
      }
      this.#approvedWindow = window
      window.close()
    })
  }

  queueOpenTypstPath(path: string): void {
    const normalizedPath = resolve(path)
    if (this.#pendingOpenPaths.at(-1) !== normalizedPath) {
      this.#pendingOpenPaths.push(normalizedPath)
    }
    const window = this.#getWindow()
    if (window && !window.isDestroyed()) {
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    }
    this.#flushOpenPaths()
  }

  #requestClose(window: BrowserWindow, quit: boolean): void {
    if (this.#pendingClose) {
      if (quit) this.#pendingClose.quit = true
      return
    }
    const request = { id: this.#nextCloseId, window, quit }
    this.#nextCloseId += 1
    this.#pendingClose = request
    window.webContents.send(APPLICATION_LIFECYCLE_CHANNELS.beforeClose, request.id)
  }

  #canRequestRendererClose(window: BrowserWindow): boolean {
    return this.#rendererReady &&
      !window.isDestroyed() &&
      !window.webContents.isDestroyed() &&
      !window.webContents.isCrashed()
  }

  #flushOpenPaths(): void {
    if (!this.#rendererReady) return
    const window = this.#getWindow()
    if (!window || window.isDestroyed()) return
    for (const path of this.#pendingOpenPaths.splice(0)) {
      window.webContents.send(APPLICATION_LIFECYCLE_CHANNELS.openTypstPath, path)
    }
  }

  #prepareAndApproveQuit(): void {
    if (this.#quitPreparationPromise) return
    const preparation = Promise.resolve().then(() => this.#prepareToQuit())
    this.#quitPreparationPromise = preparation
    void preparation
      .catch((error) => {
        try {
          this.#onQuitPreparationError?.(error)
        } catch {
          // A reporter cannot leave the application stuck during shutdown.
        }
      })
      .then(() => {
        this.#quitApproved = true
        this.#app.quit()
      })
  }
}
