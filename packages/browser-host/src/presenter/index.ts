import { normalizePresenterDeck, normalizePresenterCommandRequest, type PresenterApi,
  type PresenterSession, type PresenterState } from '@tylina/editor-host/presenter'
import type { RpcPeer } from '@tylina/editor-host/message-port-rpc'
import { createEvent } from '../events'
import { reserveAudienceWindow } from './window'

export function createBrowserPresenter(audienceUrl = new URL('presenter.html', document.baseURI).href) {
  const show = createEvent()
  const stateChanged = createEvent<PresenterState | null>()
  const error = createEvent<string>()
  let session: PresenterSession | null = null
  let audience: ReturnType<typeof reserveAudienceWindow> | undefined
  let connection: RpcPeer | undefined
  let disposed = false
  const waiting = new Set<(value: PresenterSession | null) => void>()
  const publish = () => {
    const state = session ? { ...session.state } : null
    stateChanged.emit(state)
    connection?.emit('state', state)
  }
  const clear = () => {
    const previous = audience
    audience = undefined; connection = undefined; session = null
    waiting.forEach((resolve) => resolve(null)); waiting.clear()
    previous?.close()
    if (previous) stateChanged.emit(null)
  }
  const prepare = () => {
    if (disposed) throw new Error('Presenter is closed')
    clear()
    const url = new URL(audienceUrl, document.baseURI)
    if (url.origin !== location.origin) throw new Error('The audience window must use the editor origin')
    const reserved = reserveAudienceWindow(url, {
      request(method, params) {
        if (audience !== reserved) return null
        if (method === 'session') return session ?? new Promise<PresenterSession | null>((resolve) => waiting.add(resolve))
        if (method === 'command') return api.command(params as Parameters<PresenterApi['command']>[0])
        if (method === 'stop') return api.stop(String(params))
        if (method === 'fullscreen' && session && typeof params === 'boolean') {
          session.state = { ...session.state, audienceFullscreen: params }; publish(); return session.state
        }
        throw new Error(`Unknown presenter command: ${method}`)
      },
      close() { if (audience === reserved) clear() },
      unavailable(reason) { if (audience === reserved) error.emit(reason.message) }
    })
    audience = reserved
    return { reserved, cancel() { if (audience === reserved && !session) clear() } }
  }
  const api: PresenterApi = {
    requiresUserActivation: true,
    prepare,
    async start(value) {
      const deck = normalizePresenterDeck(value)
      if (!deck) throw new Error('Presenter received an invalid deck')
      const reserved = audience ?? prepare().reserved
      const peer = await reserved.ready
      if (audience !== reserved || disposed) throw new Error('Presentation was cancelled')
      connection = peer
      session = { deck, state: { sessionId: crypto.randomUUID(), currentPage: 0, pageCount: deck.pages.length,
        startedAt: Date.now(), audienceFullscreen: Boolean(reserved.window.document.fullscreenElement) } }
      waiting.forEach((resolve) => resolve(session)); waiting.clear()
      publish()
      return { ...session.state }
    },
    async command(value) {
      const request = normalizePresenterCommandRequest(value)
      if (!request || !session || request.sessionId !== session.state.sessionId) return null
      const { command } = request
      if (command.kind === 'toggle-fullscreen') {
        const target = audience
        if (!target) return null
        try {
          const doc = target.window.document
          if (doc.fullscreenElement) await doc.exitFullscreen()
          else await doc.documentElement.requestFullscreen()
        } catch {
          // The audience can grant its own transient activation with a click or F.
          if (audience === target) { target.window.focus(); connection?.emit('requestFullscreen') }
        }
        return session?.state ?? null
      }
      const previous = session.state.currentPage
      const page = command.kind === 'next' ? previous + 1 : command.kind === 'previous' ? previous - 1
        : command.kind === 'first' ? 0 : command.kind === 'last' ? session.state.pageCount - 1 : command.page
      session.state = { ...session.state, currentPage: Math.max(0, Math.min(session.state.pageCount - 1, page)) }
      publish()
      return { ...session.state }
    },
    async stop(id) { if (session?.state.sessionId === id) clear() },
    onShow: show.subscribe,
    onState: stateChanged.subscribe,
    onError: error.subscribe
  }
  return { api, show: show.emit, dispose() { disposed = true; clear(); show.clear(); stateChanged.clear(); error.clear() } }
}
