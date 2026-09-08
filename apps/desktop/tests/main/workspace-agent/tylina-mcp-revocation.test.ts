import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { createTylinaMcpAppControlServer } from '../../../src/main/workspace-agent/tylina-mcp-app-control'

test('revocation aborts only its grant and rejects reuse without reaching the renderer', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-revoke-'))
  await writeFile(join(rootPath, 'main.typ'), 'Hello')
  const signals: AbortSignal[] = []
  const request = vi.fn(async (_request, signal: AbortSignal) => {
    signals.push(signal)
    if (signals.length === 1) await new Promise<void>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    return { kind: 'get-current-main-file' as const, mainFile: 'main.typ' }
  })
  const server = createTylinaMcpAppControlServer({ rendererControl: { request, dispose() {} } })
  const call = (grant: { endpoint: string; token: string }) => fetch(grant.endpoint, {
    method: 'POST', headers: { Authorization: `Bearer ${grant.token}` },
    body: JSON.stringify({ kind: 'get-current-main-file' })
  })
  try {
    const first = await server.createSession({ rootPath, workspaceIdentityPath: rootPath })
    const second = await server.createSession({ rootPath, workspaceIdentityPath: rootPath })
    const pending = call(first).catch(() => null)
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    server.revokeSession(first.token)
    server.revokeSession(first.token)
    expect(signals[0].aborted).toBe(true)
    await pending
    expect((await call(first)).status).toBe(401)
    expect(request).toHaveBeenCalledTimes(1)
    expect((await call(second)).status).toBe(200)
    expect(signals[1].aborted).toBe(false)
  } finally {
    await server.dispose()
    await rm(rootPath, { recursive: true, force: true })
  }
})
