import { randomUUID } from 'node:crypto'
import { BrowserWindow, type IpcMain, type WebContents } from 'electron'

import {
  PRESENTER_CHANNELS,
  normalizePresenterCommandRequest,
  normalizePresenterDeck,
  normalizePresenterSessionId,
  type PresenterCommand,
  type PresenterDeck,
  type PresenterSession,
  type PresenterState
} from '@tylina/editor-host/presenter'
import { createPresenterAudienceWindow } from '../application/presenter-window'

export interface PresenterService {
  start(sender: WebContents, value: unknown): PresenterState
  getSession(sender: WebContents): PresenterSession | null
  command(sender: WebContents, value: unknown): PresenterState | null
  stop(sender: WebContents, sessionId: unknown): void
  dispose(): void
}

export function createPresenterService({
  isDev,
  preloadPath,
  rendererHtmlPath,
  rendererUrl
}: {
  isDev: boolean
  preloadPath: string
  rendererHtmlPath: string
  rendererUrl?: string
}): PresenterService {
  let deck: PresenterDeck | null = null
  let state: PresenterState | null = null
  let ownerWindow: BrowserWindow | null = null
  let audienceWindow: BrowserWindow | null = null
  let ownerClosedListener: (() => void) | null = null

  function start(sender: WebContents, value: unknown): PresenterState {
    const nextDeck = normalizePresenterDeck(value)
    const nextOwnerWindow = BrowserWindow.fromWebContents(sender)
    if (!nextDeck || !nextOwnerWindow) {
      throw new Error('Presenter received an invalid deck or owner window')
    }
    clearSession(true)
    deck = nextDeck
    state = {
      sessionId: randomUUID(),
      currentPage: 0,
      pageCount: nextDeck.pages.length,
      audienceFullscreen: true,
      startedAt: Date.now()
    }
    ownerWindow = nextOwnerWindow
    ownerClosedListener = () => clearSession(false)
    ownerWindow.once('closed', ownerClosedListener)
    audienceWindow = createPresenterAudienceWindow({
      ownerWindow,
      isDev,
      preloadPath,
      rendererHtmlPath,
      rendererUrl
    })
    const sessionId = state.sessionId
    audienceWindow.webContents.on('before-input-event', (event, input) => {
      if (
        state?.sessionId === sessionId &&
        input.type === 'keyDown' &&
        input.key === 'Escape' &&
        !input.alt &&
        !input.control &&
        !input.meta &&
        !input.shift
      ) {
        event.preventDefault()
        clearSession(true)
      }
    })
    audienceWindow.on('enter-full-screen', () => updateFullscreen(sessionId, true))
    audienceWindow.on('leave-full-screen', () => updateFullscreen(sessionId, false))
    audienceWindow.once('closed', () => {
      if (state?.sessionId === sessionId) clearSession(false)
    })
    audienceWindow.webContents.once('did-fail-load', () => {
      if (state?.sessionId === sessionId) clearSession(true)
    })
    broadcastState()
    return { ...state }
  }

  function getSession(sender: WebContents): PresenterSession | null {
    if (!state || !deck || !isAuthorized(sender)) return null
    return { deck, state: { ...state } }
  }

  function command(sender: WebContents, value: unknown): PresenterState | null {
    const request = normalizePresenterCommandRequest(value)
    if (!request || !state || request.sessionId !== state.sessionId || !isAuthorized(sender)) {
      return null
    }
    const nextPage = applyPresenterCommand(state, request.command)
    if (request.command.kind === 'toggle-fullscreen') {
      const fullscreen = !state.audienceFullscreen
      state = { ...state, audienceFullscreen: fullscreen }
      audienceWindow?.setFullScreen(fullscreen)
    } else if (nextPage !== state.currentPage) {
      state = { ...state, currentPage: nextPage }
    }
    broadcastState()
    return { ...state }
  }

  function stop(sender: WebContents, value: unknown): void {
    const sessionId = normalizePresenterSessionId(value)
    if (!sessionId || sessionId !== state?.sessionId || !isAuthorized(sender)) return
    clearSession(true)
  }

  function isAuthorized(sender: WebContents): boolean {
    return sender.id === ownerWindow?.webContents.id || sender.id === audienceWindow?.webContents.id
  }

  function updateFullscreen(sessionId: string, fullscreen: boolean): void {
    if (!state || state.sessionId !== sessionId || state.audienceFullscreen === fullscreen) return
    state = { ...state, audienceFullscreen: fullscreen }
    broadcastState()
  }

  function broadcastState(): void {
    sendState(ownerWindow?.webContents, state)
    sendState(audienceWindow?.webContents, state)
  }

  function clearSession(destroyAudience: boolean): void {
    const previousOwner = ownerWindow
    const previousAudience = audienceWindow
    if (previousOwner && ownerClosedListener) {
      previousOwner.removeListener('closed', ownerClosedListener)
    }
    deck = null
    state = null
    ownerWindow = null
    audienceWindow = null
    ownerClosedListener = null
    sendState(previousOwner?.webContents, null)
    if (destroyAudience && previousAudience && !previousAudience.isDestroyed()) {
      previousAudience.destroy()
    }
  }

  return {
    start,
    getSession,
    command,
    stop,
    dispose() {
      clearSession(true)
    }
  }
}

export function registerPresenterIpc(ipcMain: IpcMain, service: PresenterService): void {
  ipcMain.handle(PRESENTER_CHANNELS.start, (event, value: unknown) =>
    service.start(event.sender, value)
  )
  ipcMain.handle(PRESENTER_CHANNELS.getSession, (event) =>
    service.getSession(event.sender)
  )
  ipcMain.handle(PRESENTER_CHANNELS.command, (event, value: unknown) =>
    service.command(event.sender, value)
  )
  ipcMain.handle(PRESENTER_CHANNELS.stop, (event, sessionId: unknown) => {
    service.stop(event.sender, sessionId)
  })
}

export function applyPresenterCommand(
  state: Pick<PresenterState, 'currentPage' | 'pageCount'>,
  command: PresenterCommand
): number {
  const lastPage = Math.max(0, state.pageCount - 1)
  switch (command.kind) {
    case 'next':
      return Math.min(lastPage, state.currentPage + 1)
    case 'previous':
      return Math.max(0, state.currentPage - 1)
    case 'first':
      return 0
    case 'last':
      return lastPage
    case 'jump':
      return Math.max(0, Math.min(lastPage, command.page))
    case 'toggle-fullscreen':
      return state.currentPage
  }
}

function sendState(target: WebContents | undefined, state: PresenterState | null): void {
  if (target && !target.isDestroyed()) {
    target.send(PRESENTER_CHANNELS.state, state)
  }
}
