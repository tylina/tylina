import type { BrowserHostOptions } from '@tylina/browser-host'

/** Only the serving host supplies this bootstrap; ordinary URLs cannot opt into a remote process. */
export async function readHostRuntime(onError: (error: Error) => void): Promise<BrowserHostOptions> {
  const element = document.getElementById('tylina-host-runtime')
  if (!element) return {}
  const config: unknown = JSON.parse(element.textContent ?? '')
  if (!config || typeof config !== 'object' || !('mode' in config)) throw new Error('Invalid host runtime configuration')
  const storageName = 'tylina-dsh-workspaces'
  if (config.mode === 'wasm') return { storageName }
  if (config.mode !== 'native' || !('endpoint' in config) || typeof config.endpoint !== 'string') {
    throw new Error('Unsupported host runtime')
  }
  const endpoint = new URL(config.endpoint, location.href)
  if (endpoint.origin !== location.origin) throw new Error('The native runtime must share the editor origin')
  endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'
  const [{ createWebSocketRuntime }, { createRemoteBrowserRuntime }] = await Promise.all([
    import('@tylina/embed/websocket-runtime'), import('@tylina/browser-host/remote-runtime')
  ])
  return { storageName, runtime: createRemoteBrowserRuntime(createWebSocketRuntime(endpoint, onError)) }
}
