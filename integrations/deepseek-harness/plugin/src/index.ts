import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { LspProcessOptions } from '@tylina/node-runtime/lsp-transport'
import { createAssetHandler } from './assets'
import { createRuntimeSocket } from './socket'
import { registerTylinaSkills } from './skills'

export interface Config {
  mode?: 'wasm' | 'native'
  sidecar?: LspProcessOptions
  languageServer?: LspProcessOptions
}
export const inject = ['webServer', 'connection', 'skills']

export async function apply(ctx: Context, config: Config = {}): Promise<void> {
  const mode = config.mode ?? 'wasm'
  if (mode !== 'wasm' && mode !== 'native') throw new Error('Tylina runtime must be wasm or native')
  if (mode === 'native' && (!config.sidecar || !config.languageServer)) throw new Error('The native bundle must supply both Tinymist executables')
  registerTylinaSkills(ctx, fileURLToPath(new URL('./skills/', import.meta.url)))
  const assets = await createAssetHandler(fileURLToPath(new URL('./web/', import.meta.url)), {
    mode, ...(mode === 'native' ? { endpoint: '/tylina/runtime' } : {})
  })
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/tylina', async handler(request, response) {
    const rejection = ctx.connection.requestRejection(request)
    if (rejection !== undefined) { response.writeHead(rejection); response.end(); return }
    try { await assets(request, response) }
    catch { if (!response.headersSent) response.writeHead(400); response.end() }
  } }))
  if (mode === 'native') {
    ctx.effect(() => {
      const runtime = createRuntimeSocket({ authorize: (request) => ctx.connection.requestRejection(request), sidecar: config.sidecar!, languageServer: config.languageServer! })
      const unregister = ctx.webServer.registerUpgrade({ path: '/tylina/runtime', handler: runtime.upgrade })
      return () => { unregister(); runtime.dispose() }
    })
  }
}
