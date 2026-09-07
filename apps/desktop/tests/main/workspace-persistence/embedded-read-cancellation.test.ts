import { expect, test, vi } from 'vitest'
import { createCallbackWorkspaceDatabase } from '../../../../../packages/browser-host/src/workspace/callback-database'
import { createEmbeddedWorkspaceFiles } from '../../../../../packages/browser-host/src/workspace/embedded-files'
import { readEmbeddedWorkspace } from '../../../../../packages/browser-host/src/workspace/embedding'
import type { EmbeddedFileReader } from '@tylina/editor-host/workspace-file-system'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
const root = '/workspaces/cancel'
function setup(reader: EmbeddedFileReader) {
  const initial = readEmbeddedWorkspace({ name: 'Cancellation', mainFile: 'main.typ', files: { 'main.typ': 'Original' } }, root)
  const database = createCallbackWorkspaceDatabase({ ...initial, onSave: async () => undefined })
  const notify = vi.fn()
  return { database, notify, files: createEmbeddedWorkspaceFiles(database, reader, notify) }
}

test('the last cancelled file consumer aborts host I/O and cannot admit late bytes', async () => {
  const response = deferred<{ bytes: Uint8Array; version: string }>()
  const reader = { readFile: vi.fn((_path: string, _signal?: AbortSignal) => response.promise) }
  const { files, database, notify } = setup(reader)
  const controller = new AbortController()
  const pending = files.read(root, [`${root}/part.typ`], controller.signal).catch((error: unknown) => error)
  try {
    await vi.waitFor(() => expect(reader.readFile).toHaveBeenCalledOnce())
    controller.abort()
    expect(reader.readFile.mock.calls[0][1]?.aborted).toBe(true)
    response.resolve({ version: 'one', bytes: new TextEncoder().encode('Late') })
    expect(await pending).toMatchObject({ name: 'AbortError' })
    expect((await database.readWorkspace(root))!.files[`${root}/part.typ`]).toBeUndefined()
    expect(notify).not.toHaveBeenCalled()
  } finally { response.resolve({ version: 'one', bytes: new Uint8Array() }); files.dispose(); database.close() }
})

test('one cancelled consumer preserves a shared read needed by another caller', async () => {
  const response = deferred<{ bytes: Uint8Array; version: string }>()
  const reader = { readFile: vi.fn((_path: string, _signal?: AbortSignal) => response.promise) }
  const { files, database, notify } = setup(reader)
  const first = new AbortController(), second = new AbortController()
  const a = files.read(root, [`${root}/part.typ`], first.signal).catch((error: unknown) => error)
  const b = files.read(root, [`${root}/part.typ`], second.signal)
  try {
    await vi.waitFor(() => expect(reader.readFile).toHaveBeenCalledOnce())
    first.abort()
    expect(reader.readFile.mock.calls[0][1]?.aborted).toBe(false)
    response.resolve({ version: 'one', bytes: new TextEncoder().encode('Shared') })
    expect(await a).toMatchObject({ name: 'AbortError' })
    expect(await b).toHaveLength(1)
    expect(notify).toHaveBeenCalledOnce()
    expect(reader.readFile).toHaveBeenCalledOnce()
  } finally { response.resolve({ version: 'one', bytes: new Uint8Array() }); files.dispose(); database.close() }
})

test('a new caller starts fresh while a cancelled host read is still settling', async () => {
  const old = deferred<{ bytes: Uint8Array; version: string }>()
  const reader = { readFile: vi.fn((_path: string, _signal?: AbortSignal) => old.promise) }
  const { files, database } = setup(reader)
  const controller = new AbortController()
  const pending = files.read(root, [`${root}/part.typ`], controller.signal).catch((error: unknown) => error)
  try {
    await vi.waitFor(() => expect(reader.readFile).toHaveBeenCalledOnce())
    controller.abort()
    reader.readFile.mockImplementationOnce(async () => ({ version: 'one', bytes: new TextEncoder().encode('Fresh') }))
    expect(await files.read(root, [`${root}/part.typ`])).toHaveLength(1)
    old.resolve({ version: 'one', bytes: new TextEncoder().encode('Stale') })
    expect(await pending).toMatchObject({ name: 'AbortError' })
    expect((await database.readWorkspace(root))!.files[`${root}/part.typ`].contents).toBe('Fresh')
  } finally { old.resolve({ version: 'one', bytes: new Uint8Array() }); files.dispose(); database.close() }
})

test('cancelled directory discovery neither publishes metadata nor primes its cache', async () => {
  const response = deferred<[{ name: string; kind: 'file'; version: string }]>()
  const reader = { readFile: vi.fn(async () => null), readDirectory: vi.fn((_path: string, _signal?: AbortSignal) => response.promise) }
  const { files, database, notify } = setup(reader)
  const controller = new AbortController()
  const pending = files.discover!(root, root, controller.signal).catch((error: unknown) => error)
  try {
    await vi.waitFor(() => expect(reader.readDirectory).toHaveBeenCalledOnce())
    controller.abort()
    expect(reader.readDirectory.mock.calls[0][1]?.aborted).toBe(true)
    response.resolve([{ name: 'stale.typ', kind: 'file', version: 'one' }])
    expect(await pending).toMatchObject({ name: 'AbortError' })
    expect(notify).not.toHaveBeenCalled()
    reader.readDirectory.mockImplementationOnce(async () => [{ name: 'fresh.typ', kind: 'file', version: 'two' }])
    await files.discover!(root, root)
    expect(reader.readDirectory).toHaveBeenCalledTimes(2)
    const workspace = (await database.readWorkspace(root))!
    expect(workspace.filePaths).toContain(`${root}/fresh.typ`)
    expect(workspace.filePaths).not.toContain(`${root}/stale.typ`)
  } finally { response.resolve([{ name: 'done.typ', kind: 'file', version: 'one' }]); files.dispose(); database.close() }
})
