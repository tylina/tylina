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

test('a completed review request has a revocable generation distinct from its bearer token and request ID', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-review-revoke-'))
  const rendered: Array<{ generation: string; requestId: string }> = []
  const revokeReviewSession = vi.fn()
  const server = createTylinaMcpAppControlServer({ rendererControl: {
    async request(request) {
      if (request.kind !== 'get-edit-review') throw new Error('Wrong renderer request')
      rendered.push({ generation: request.generation, requestId: request.requestId })
      return { kind: request.kind, status: { state: 'pending' } }
    },
    revokeReviewSession,
    dispose() {}
  } })
  const call = async (grant: { endpoint: string; token: string }) => {
    const response = await fetch(grant.endpoint, { method: 'POST', headers: { authorization: `Bearer ${grant.token}` },
      body: JSON.stringify({ kind: 'get-edit-review', proposalId: '00000000-0000-4000-8000-000000000000', generation: 'client supplied' }) })
    const json = await response.json()
    return { status: response.status, json }
  }
  try {
    const first = await server.createSession({ rootPath, workspaceIdentityPath: rootPath })
    const fresh = await server.createSession({ rootPath, workspaceIdentityPath: rootPath })
    expect((await call(first)).status).toBe(200)
    expect((await call(first)).status).toBe(200)
    expect(rendered[0].generation).toBe(rendered[1].generation)
    expect(rendered[0].generation).not.toBe(first.token)
    expect(rendered[0].generation).not.toBe('client supplied')
    expect(rendered[0].requestId).not.toBe(rendered[1].requestId)
    expect(revokeReviewSession).not.toHaveBeenCalled()
    server.revokeSession(first.token)
    server.revokeSession(first.token)
    expect(revokeReviewSession).toHaveBeenCalledExactlyOnceWith(rendered[0].generation)
    expect((await call(first)).status).toBe(401)
    expect((await call(fresh)).status).toBe(200)
    expect(rendered[2].generation).not.toBe(rendered[0].generation)
    await server.dispose()
    expect(revokeReviewSession).toHaveBeenLastCalledWith(rendered[2].generation)
  } finally {
    await server.dispose()
    await rm(rootPath, { recursive: true, force: true })
  }
})
