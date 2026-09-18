import type { TylinaMcpRendererRequest } from '@tylina/editor-host/tylina-mcp-control'
import { normalizeWorkspaceInspectionSnapshot, normalizeWorkspaceInspectionRequest } from '@tylina/editor-host/workspace-inspection'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { createTylinaMcpAppControlClient, createTylinaMcpAppControlServer } from '../../../src/main/workspace-agent/tylina-mcp-app-control'

test('canonical snapshot transport uses the authenticated editor scope and preserves Unicode source', async () => {
  const rootPath = await realpath(await mkdtemp(join(tmpdir(), 'tylina-snapshot-control-')))
  const snapshot = { mainFile: 'main.typ', sourceRevision: 7,
    files: { 'main.typ': '= 中文 😀' }, resources: {},
    sourceFileCount: 1, resourceFileCount: 0 }
  const request = vi.fn(async (value: TylinaMcpRendererRequest) => {
    expect(value).toMatchObject({ kind: 'get-workspace-snapshot', workspaceIdentityPath: '/drafts/test', mainFile: 'main.typ', sourceFile: 'main.typ' })
    return { kind: 'get-workspace-snapshot' as const, snapshot }
  })
  const server = createTylinaMcpAppControlServer({ rendererControl: { request, dispose: vi.fn() } })
  try {
    const session = await server.createSession({ rootPath, workspaceIdentityPath: '/drafts/test' })
    expect(await createTylinaMcpAppControlClient(session).getWorkspaceSnapshot({ kind: 'get-workspace-snapshot', mainFile: 'main.typ', sourceFile: 'main.typ' })).toEqual(snapshot)
    await expect(createTylinaMcpAppControlClient({ ...session, token: 'invalid' }).getWorkspaceSnapshot({ kind: 'get-workspace-snapshot', mainFile: 'main.typ' })).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(1)
  } finally { await server.dispose(); await rm(rootPath, { recursive: true, force: true }) }
})

test('snapshot normalization rejects paths outside the session and malformed resource data', () => {
  expect(normalizeWorkspaceInspectionRequest({ kind: 'get-workspace-snapshot', mainFile: '../main.typ' })).toBeNull()
  expect(normalizeWorkspaceInspectionRequest({ kind: 'get-workspace-snapshot', mainFile: null,
    resourceFile: 'imports/source.pdf' })).toEqual({ kind: 'get-workspace-snapshot', mainFile: null,
    resourceFile: 'imports/source.pdf' })
  expect(normalizeWorkspaceInspectionRequest({ kind: 'get-workspace-snapshot', mainFile: null,
    resourceFile: '../source.pdf' })).toBeNull()
  const snapshot = { mainFile: 'main.typ', files: {}, resources: {}, sourceFileCount: 1, resourceFileCount: 0 }
  expect(normalizeWorkspaceInspectionSnapshot({ ...snapshot, files: { '../secret': 'text' } })).toBeNull()
  expect(normalizeWorkspaceInspectionSnapshot({ ...snapshot, resources: { 'asset.png': { kind: 'image' } } })).toBeNull()
  expect(normalizeWorkspaceInspectionSnapshot({ ...snapshot,
    resources: { 'source.pdf': { kind: 'other', contentsBase64: 12 } } })).toBeNull()
  expect(normalizeWorkspaceInspectionSnapshot({ ...snapshot, sourceFileCount: -1 })).toBeNull()
  expect(normalizeWorkspaceInspectionSnapshot({ ...snapshot, sourceRevision: -1 })).toBeNull()
})
