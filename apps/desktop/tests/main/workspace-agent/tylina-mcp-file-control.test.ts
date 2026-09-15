import type { TylinaMcpRendererRequest } from '@tylina/editor-host/tylina-mcp-control'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { createTylinaMcpAppControlClient, createTylinaMcpAppControlServer } from '../../../src/main/workspace-agent/tylina-mcp-app-control'

test('file commands preserve editor identity, large bounded text, receipts and authenticated cancellation', async () => {
  const rootPath = await realpath(await mkdtemp(join(tmpdir(), 'tylina-file-control-')))
  let rendererSignal: AbortSignal | undefined
  let entered!: () => void
  const started = new Promise<void>((resolve) => { entered = resolve })
  const request = vi.fn(async (value: TylinaMcpRendererRequest, signal?: AbortSignal) => {
    expect(value.workspaceIdentityPath).toBe('/drafts/file-control')
    expect(value.kind).toBe('file-command')
    if (value.kind !== 'file-command') throw new Error('Unexpected request')
    if (value.tool === 'tylina_read_file') {
      rendererSignal = signal; entered()
      await new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }))
    }
    return { kind: 'file-command' as const, data: { applied: true, saved: false, files: [{ file: value.args.file }] } }
  })
  const server = createTylinaMcpAppControlServer({ rendererControl: { request, dispose: vi.fn() } })
  try {
    const session = await server.createSession({ rootPath, workspaceIdentityPath: '/drafts/file-control' })
    const client = createTylinaMcpAppControlClient(session)
    expect(await client.fileCommand({ kind: 'file-command', tool: 'tylina_write_file',
      args: { file: 'main.typ', contents: '文'.repeat(128 * 1024), expectedSha256: null } })).toMatchObject({ applied: true, saved: false })
    expect(await client.fileCommand({ kind: 'file-command', tool: 'tylina_write_resource',
      args: { file: 'assets/figure.png', contentsBase64: 'iVBORw0KGgo=',
        expectedSha256: null, resourceKind: 'image' } })).toMatchObject({ applied: true, saved: false })
    expect(await client.fileCommand({ kind: 'file-command', tool: 'tylina_write_import',
      args: { file: 'notes/import.md', contents: 'Imported', expectedSha256: null,
        resources: [{ file: 'assets/evidence.png', contentsBase64: 'iVBORw==', resourceKind: 'image' }] } }))
      .toMatchObject({ applied: true, saved: false })
    const abort = new AbortController()
    const pending = client.fileCommand({ kind: 'file-command', tool: 'tylina_read_file', args: { file: 'main.typ' } }, abort.signal)
    const rejected = expect(pending).rejects.toThrow('Cancelled file read')
    await started; abort.abort(new Error('Cancelled file read')); await rejected
    await vi.waitFor(() => expect(rendererSignal?.aborted).toBe(true))
    const unauthorized = createTylinaMcpAppControlClient({ ...session, token: 'invalid-token' })
    await expect(unauthorized.fileCommand({ kind: 'file-command', tool: 'tylina_list_files', args: {} })).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(4)
  } finally { await server.dispose(); await rm(rootPath, { recursive: true, force: true }) }
})
