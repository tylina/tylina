import { createRpcPeer, type RpcPeer } from '@tylina/editor-host/message-port-rpc'
import { translateBrowser as t } from '../locale'

export function reserveAudienceWindow(url: URL, handlers: Parameters<typeof createRpcPeer>[1] & {
  unavailable(error: Error): void
}) {
  const token = crypto.randomUUID()
  url.hash = new URLSearchParams({ presenter: token }).toString()
  const audience = window.open(url, '_blank', 'popup,width=1200,height=800')
  if (!audience) throw new Error(t('presenterPopupBlocked'))
  audience.opener = null
  let peer: RpcPeer | undefined
  let closed = false
  let resolveReady!: (peer: RpcPeer) => void
  let rejectReady!: (error: Error) => void
  const ready = new Promise<RpcPeer>((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
  void ready.catch(() => undefined)
  const close = (error = new Error(t('presenterWindowClosed'))) => {
    if (closed) return
    closed = true
    clearInterval(timer)
    clearTimeout(timeout)
    window.removeEventListener('message', connect)
    window.removeEventListener('pagehide', leave)
    rejectReady(error)
    peer?.close(error)
    audience.close()
    handlers.close?.(error)
  }
  const leave = () => close()
  const connect = (event: MessageEvent) => {
    if (closed || peer || event.source !== audience || event.origin !== url.origin ||
      event.data?.kind !== 'tylina/presenter/ready' || event.data.token !== token || event.ports.length !== 1) return
    window.removeEventListener('message', connect)
    clearTimeout(timeout)
    peer = createRpcPeer(event.ports[0], { ...handlers, close })
    resolveReady(peer)
  }
  window.addEventListener('message', connect)
  window.addEventListener('pagehide', leave)
  const timer = window.setInterval(() => {
    if (audience.closed) { close(); return }
    if (!peer) audience.postMessage({ kind: 'tylina/presenter/probe', token }, url.origin)
  }, 150)
  const timeout = window.setTimeout(() => {
    const error = new Error(t('presenterWindowTimeout'))
    handlers.unavailable(error)
    close(error)
  }, 45_000)
  return { window: audience, ready, close }
}
