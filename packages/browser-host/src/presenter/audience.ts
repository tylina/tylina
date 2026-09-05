import { createRpcPeer, type RpcPeer } from '@tylina/editor-host/message-port-rpc'
import { normalizePresenterDeck, normalizePresenterState, type PresenterAudienceApi,
  type PresenterSession, type PresenterState } from '@tylina/editor-host/presenter'
import { createEvent } from '../events'

/** This window receives only the compiled deck and presenter commands. */
export function createBrowserPresenterAudience(options: {
  onFullscreenChange(fullscreen: boolean): void
  onFullscreenRequired(): void
  onError(error: unknown): void
}) {
  const token = new URLSearchParams(location.hash.slice(1)).get('presenter')
  const state = createEvent<PresenterState | null>()
  let peer: RpcPeer | undefined
  let session: PresenterSession | null = null
  let disposed = false
  let resolveReady!: (peer: RpcPeer) => void
  let rejectReady!: (error: Error) => void
  const ready = new Promise<RpcPeer>((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
  void ready.catch(() => undefined)
  const connect = (event: MessageEvent) => {
    if (peer || disposed || !token || event.origin !== location.origin || !event.source || event.source === window ||
      event.data?.kind !== 'tylina/presenter/probe' || event.data.token !== token) return
    const channel = new MessageChannel()
    peer = createRpcPeer(channel.port1, {
      request() { throw new Error('The audience does not expose editor commands') },
      event(method, params) {
        if (method === 'state') {
          const next = normalizePresenterState(params)
          if (next && session && next.sessionId !== session.state.sessionId) return
          if (session && next) session = { ...session, state: next }
          state.emit(next)
        } else if (method === 'requestFullscreen') options.onFullscreenRequired()
      },
      close() { state.emit(null); window.close() }
    })
    ;(event.source as Window).postMessage({ kind: 'tylina/presenter/ready', token }, event.origin, [channel.port2])
    window.removeEventListener('message', connect)
    clearTimeout(timeout)
    history.replaceState(null, '', location.pathname + location.search)
    resolveReady(peer)
  }
  const timeout = window.setTimeout(() => rejectReady(new Error('Presenter connection timed out')), 45_000)
  window.addEventListener('message', connect)
  const fullscreenChanged = () => {
    const fullscreen = Boolean(document.fullscreenElement)
    options.onFullscreenChange(fullscreen)
    if (peer && session) void peer.request('fullscreen', fullscreen).catch(options.onError)
  }
  document.addEventListener('fullscreenchange', fullscreenChanged)
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch (error) { options.onError(error); options.onFullscreenRequired() }
  }
  const api: PresenterAudienceApi = {
    async getSession() {
      const value = await (await ready).request<PresenterSession | null>('session')
      if (!value) return null
      const deck = normalizePresenterDeck(value.deck)
      const nextState = normalizePresenterState(value.state)
      if (!deck || !nextState) throw new Error('The presentation is invalid')
      session = { deck, state: nextState }
      document.documentElement.lang = deck.locale
      document.title = deck.title
      options.onFullscreenChange(Boolean(document.fullscreenElement))
      return session
    },
    async command(request) {
      if (!session || request.sessionId !== session.state.sessionId) return null
      if (request.command.kind === 'toggle-fullscreen') { await toggleFullscreen(); return session.state }
      return (await ready).request('command', request)
    },
    async stop(id) { await (await ready).request('stop', id).catch(() => undefined) },
    onState: state.subscribe
  }
  const dispose = () => {
    if (disposed) return
    disposed = true
    clearTimeout(timeout)
    window.removeEventListener('message', connect)
    window.removeEventListener('pagehide', dispose)
    document.removeEventListener('fullscreenchange', fullscreenChanged)
    rejectReady(new Error('Presenter is closed'))
    peer?.close(); state.clear()
  }
  window.addEventListener('pagehide', dispose)
  return { api, toggleFullscreen, dispose }
}
