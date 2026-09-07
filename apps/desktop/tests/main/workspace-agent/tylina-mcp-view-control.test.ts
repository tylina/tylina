import { EMPTY_TYLINA_OWNED_VIEWS } from '@tylina/editor-host/view-control'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { createTylinaMcpAppControlClient, createTylinaMcpAppControlServer } from '../../../src/main/workspace-agent/tylina-mcp-app-control'
import type { TylinaMcpRendererControl } from '../../../src/main/workspace-agent/tylina-mcp-renderer-control'

test('authenticated view control stays responsive while a document mutation is pending', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-view-control-'))
  await writeFile(join(rootPath, 'main.typ'), '= Main')
  const state = { ...EMPTY_TYLINA_OWNED_VIEWS, mode: 'document' as const, slides: false, workspace: true, agent: false, terminal: true, templates: false }
  let start!: () => void, finish!: () => void
  const started = { promise: new Promise<void>((resolve) => { start = resolve }), resolve: () => start() }
  const release = { promise: new Promise<void>((resolve) => { finish = resolve }), resolve: () => finish() }
  const request = vi.fn<TylinaMcpRendererControl['request']>(async (request) => {
    if (request.kind === 'set-main-file') {
      started.resolve()
      await release.promise
      return { kind: 'set-main-file', previousMainFile: 'main.typ', mainFile: 'main.typ' }
    }
    if (request.kind === 'presenter-control') return { kind: request.kind, state: { stage: 'idle', operationId: null, page: null, pageCount: null, audienceFullscreen: null, message: null } }
    if (request.kind === 'get-view-state') return { kind: request.kind, state }
    if (request.kind === 'set-view') return { kind: request.kind, state: { ...state, workspace: false } }
    throw new Error('Unexpected request')
  })
  const server = createTylinaMcpAppControlServer({ rendererControl: { request, dispose() {} } })
  try {
    const session = await server.createSession({ rootPath, workspaceIdentityPath: '/drafts/view-control' })
    const client = createTylinaMcpAppControlClient({ ...session, timeoutMs: 2_000 })
    const mutation = client.setMainFile({ mainFile: 'main.typ' })
    try {
      await started.promise
      await expect(client.getViewState()).resolves.toEqual({ kind: 'get-view-state', state })
      await expect(client.setView({ target: 'workspace', value: false })).resolves.toEqual({ kind: 'set-view', state: { ...state, workspace: false } })
      await expect(client.presenterControl({ action: 'state' })).resolves.toMatchObject({ kind: 'presenter-control', state: { stage: 'idle' } })
      expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ workspaceIdentityPath: '/drafts/view-control' }), expect.any(AbortSignal))
      const invalid = await fetch(session.endpoint, { method: 'POST', headers: {
        authorization: `Bearer ${session.token}`, 'content-type': 'application/json'
      }, body: JSON.stringify({ kind: 'set-view', change: { target: 'mode', value: true } }) })
      expect(invalid.status).toBe(400)
      expect(request).toHaveBeenCalledTimes(4)
    } finally { release.resolve(); await mutation }
  } finally { await server.dispose(); await rm(rootPath, { recursive: true, force: true }) }
})

for (const trigger of ['client cancellation', 'server disposal']) {
for (const operation of ['view', 'main', 'export', 'presenter']) {
test(`authenticated ${operation} control forwards ${trigger} to the renderer operation`, async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-cancel-control-'))
  await writeFile(join(rootPath, 'main.typ'), '= Main')
  let start!: (signal: AbortSignal) => void
  const started = new Promise<AbortSignal>((resolve) => { start = resolve })
  const request = vi.fn<TylinaMcpRendererControl['request']>(async (_request, signal) => {
    if (!signal) throw new Error('The HTTP control lost its cancellation signal')
    start(signal)
    await once(signal, 'abort')
    signal.throwIfAborted()
    throw new Error('Unreachable')
  })
  const server = createTylinaMcpAppControlServer({ rendererControl: { request, dispose() {} } })
  const abort = new AbortController()
  try {
    const session = await server.createSession({ rootPath, workspaceIdentityPath: '/drafts/cancel-control' })
    const client = createTylinaMcpAppControlClient({ ...session, timeoutMs: 2_000 })
    const pending = operation === 'presenter' ? client.presenterControl({ action: 'state' }, abort.signal)
      : operation === 'view' ? client.getViewState(abort.signal)
      : operation === 'main' ? client.setMainFile({ mainFile: 'main.typ' }, abort.signal)
      : client.exportDocument({ mainFile: 'main.typ', format: 'pdf', destination: 'out.pdf', overwrite: false, ppi: 144 }, abort.signal)
    const rejected = expect(pending).rejects.toBeDefined()
    const signal = await started
    const cancelled = once(signal, 'abort')
    if (trigger === 'client cancellation') abort.abort(new Error('User cancelled'))
    else await server.dispose()
    await cancelled; await rejected
    expect(signal.aborted).toBe(true)
    expect(request).toHaveBeenCalledOnce()
  } finally { abort.abort(); await server.dispose(); await rm(rootPath, { recursive: true, force: true }) }
})
}
}
