import { expect, test, vi } from 'vitest'
import { createWorkspaceFileTransport } from '../../../../../packages/document-intelligence/src/protocol/workspace-file-transport'
import type { SidecarRequest } from '../../../../../packages/document-intelligence/src/protocol/sidecar-request'

const input = (revision = 1): SidecarRequest => ({
  workspace: { rootPath: '/project', mainFilePath: '/project/main.typ', sourceRevision: revision,
    allowWorkspaceDisk: false, files: [{ path: '/project/main.typ', contents: 'Main' }], resources: [] },
  query: { kind: 'validateWorkspace' }
})
const missing = (path = '/project/data.txt') => ({ workspaceFilesRequired: [path], response: { error: 'Document dependency is missing' } })
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

test('dependency resolution preserves request snapshots and cannot reorder later source revisions', async () => {
  const files = deferred<Array<{ path: string; contentsBase64: string }>>()
  const request = vi.fn(async (value: SidecarRequest) => value.workspace.resources.length || value.workspace.sourceRevision === 2
    ? { revision: value.workspace.sourceRevision } : missing())
  const resolve = vi.fn(() => files.promise)
  const transport = createWorkspaceFileTransport({ request, dispose() {} }, resolve)
  const original = input()
  const first = transport.request(original)
  const next = transport.request(input(2))
  await vi.waitFor(() => expect(resolve).toHaveBeenCalledTimes(1))
  expect(request).toHaveBeenCalledTimes(1)
  expect(original.workspace.resources).toEqual([])
  files.resolve([{ path: '/project/data.txt', contentsBase64: 'SGVsbG8=' }])
  await expect(first).resolves.toEqual({ revision: 1 })
  await expect(next).resolves.toEqual({ revision: 2 })
  expect(request.mock.calls.map(([value]) => value.workspace.sourceRevision)).toEqual([1, 1, 2])
  expect(original.workspace.resources).toEqual([])
  expect(original.workspace.resolveWorkspaceFiles).toBeUndefined()
  transport.dispose?.()
})

test('disposing aborts host reads, rejects queued work, and rejects late dependency results', async () => {
  const files = deferred<Array<{ path: string; contentsBase64: string }>>()
  const request = vi.fn(async () => missing())
  const dispose = vi.fn()
  let signal!: AbortSignal
  const transport = createWorkspaceFileTransport({ request, dispose }, async (_root, _paths, lifetime) => {
    signal = lifetime
    return files.promise
  })
  const first = expect(transport.request(input())).rejects.toMatchObject({ name: 'AbortError' })
  const next = expect(transport.request(input(2))).rejects.toMatchObject({ name: 'AbortError' })
  await vi.waitFor(() => expect(signal).toBeDefined())
  transport.dispose?.()
  await Promise.all([first, next])
  expect(signal.aborted).toBe(true)
  expect(dispose).toHaveBeenCalledTimes(1)
  files.resolve([{ path: '/project/data.txt', contentsBase64: 'SGVsbG8=' }])
  await expect(transport.request(input(3))).rejects.toMatchObject({ name: 'AbortError' })
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(request).toHaveBeenCalledTimes(1)
})

test('unavailable files retain compiler diagnostics without retrying forever', async () => {
  const request = vi.fn(async () => missing())
  const transport = createWorkspaceFileTransport({ request, dispose() {} }, async () => [])
  await expect(transport.request(input())).rejects.toThrow('Document dependency is missing')
  expect(request).toHaveBeenCalledTimes(1)
  transport.dispose?.()
  const validation = { workspaceValidation: { valid: false, diagnostics: [{ message: 'Missing data' }] } }
  const validator = createWorkspaceFileTransport({ dispose() {}, request: async () => ({ ...missing(), response: { result: validation } }) }, async () => [])
  await expect(validator.request(input())).resolves.toBe(validation)
  validator.dispose?.()
})

test('host reads cannot add files outside the compiler request', async () => {
  const transport = createWorkspaceFileTransport({ dispose() {}, request: async () => missing() }, async () => [
    { path: '/project/unrequested.txt', contentsBase64: 'SGVsbG8=' }
  ])
  await expect(transport.request(input())).rejects.toThrow('unrequested workspace file')
  transport.dispose?.()
})

test('a cancelled queued query rejects promptly without cancelling the active dependency read', async () => {
  const files = deferred<Array<{ path: string; contentsBase64: string }>>()
  let activeSignal!: AbortSignal
  const request = vi.fn(async (value: SidecarRequest) => value.workspace.resources.length ? 'ready' : missing())
  const transport = createWorkspaceFileTransport({ request, dispose() {} }, async (_root, _paths, signal) => {
    activeSignal = signal; return files.promise
  })
  const first = transport.request(input())
  await vi.waitFor(() => expect(activeSignal).toBeDefined())
  const controller = new AbortController()
  const queued = expect(transport.request(input(2), controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  controller.abort(); await queued
  expect(activeSignal.aborted).toBe(false)
  files.resolve([{ path: '/project/data.txt', contentsBase64: 'SGVsbG8=' }])
  await expect(first).resolves.toBe('ready')
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(request.mock.calls.map(([value]) => value.workspace.sourceRevision)).toEqual([1, 1])
  transport.dispose()
})

test('cancelling a dependency read aborts its filesystem scope and prevents a late compile retry', async () => {
  const controller = new AbortController()
  const files = deferred<Array<{ path: string; contentsBase64: string }>>()
  let readSignal!: AbortSignal
  const request = vi.fn(async () => missing())
  const transport = createWorkspaceFileTransport({ request, dispose() {} }, async (_root, _paths, signal) => {
    readSignal = signal; return files.promise
  })
  const cancelled = expect(transport.request(input(), controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  await vi.waitFor(() => expect(readSignal).toBeDefined())
  controller.abort(); await cancelled
  expect(readSignal.aborted).toBe(true)
  files.resolve([{ path: '/project/data.txt', contentsBase64: 'SGVsbG8=' }])
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(request).toHaveBeenCalledTimes(1)
  transport.dispose()
})
