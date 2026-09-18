import { afterEach, expect, test, vi } from 'vitest'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createCanonicalWorkspaceFileTools, type CanonicalFileOwner } from '../src/canonical-files'
import { createWorkspaceFileCommandHandler } from '../src/files'
import { sha256 } from '../src/crypto'

afterEach(() => vi.restoreAllMocks())
function setup() {
  let identity = {}, sourceRevision = 7, record: PersistedWorkspaceRecord = { rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
    activeSourceFilePath: '/workspace/main.typ', files: { '/workspace/main.typ': { path: '/workspace/main.typ', contents: 'Human 👋 text' } },
    resources: {}, filePaths: ['/workspace/main.typ', '/workspace/other.typ'], folders: ['/workspace/chapters'] }
  const owner: CanonicalFileOwner & { sourceRevision(): number } = {
    identity: () => identity, snapshot: () => record,
    sourceRevision: () => sourceRevision,
    materialize: vi.fn(async () => undefined), canEdit: () => true, persist: vi.fn(async () => true),
    commit: vi.fn((changes) => {
      const next = { ...record, files: { ...record.files }, resources: { ...record.resources }, filePaths: [...(record.filePaths ?? [])] }
      for (const change of changes) {
        delete next.files[change.path]; delete next.resources[change.path]
        next.filePaths = next.filePaths.filter((path) => path !== change.path)
        if (change.resource) {
          next.resources[change.path] = change.resource; next.filePaths.push(change.path)
        } else if (change.contents !== null) {
          next.files[change.path] = { path: change.path, contents: change.contents }; next.filePaths.push(change.path)
        }
      }
      record = next
    })
  }
  const tools = createCanonicalWorkspaceFileTools(owner), command = createWorkspaceFileCommandHandler(tools, {
    includeResourceWrite: true,
    includeDocumentImport: true
  })
  return { owner, tools, command, current: () => record, replace: (next: PersistedWorkspaceRecord) => { record = next },
    advanceSourceRevision: () => { sourceRevision += 1 }, switchLifetime: () => { identity = {} } }
}
const signal = () => new AbortController().signal

test('reads current unsaved text and lists direct metadata without loading siblings', async () => {
  const { tools, owner } = setup()
  const read = await tools.read('main.typ')
  expect(read.text).toBe('Human 👋 text'); expect(read.version).toBe(await sha256('Human 👋 text'))
  expect(await tools.list('', signal())).toEqual([
    { file: 'chapters', kind: 'directory' }, { file: 'main.typ', kind: 'text' }, { file: 'other.typ', kind: 'unloaded' }
  ])
  expect(owner.materialize).not.toHaveBeenCalled()
})

test('publishes a bounded binary resource through one canonical commit', async () => {
  const { command, current, owner } = setup()
  const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47])
  const output = await command({ kind: 'file-command', operation: 'write-resource', args: {
    file: 'assets/figure.png', contentsBase64: Buffer.from(bytes).toString('base64'),
    expectedVersion: null, resourceKind: 'image'
  } })

  expect(current().resources['/workspace/assets/figure.png']).toEqual({
    path: '/workspace/assets/figure.png',
    kind: 'image',
    contentsBase64: Buffer.from(bytes).toString('base64')
  })
  expect(output).toMatchObject({ applied: true, saved: true })
  expect(owner.commit).toHaveBeenCalledTimes(1)
  expect(owner.persist).toHaveBeenCalledTimes(1)
})

test('publishes imported text and resources through one canonical commit', async () => {
  const { command, current, owner } = setup()
  const output = await command({ kind: 'file-command', operation: 'write-import', args: {
    file: 'notes/import.md',
    contents: '![Evidence](../assets/evidence.png)\n',
    expectedVersion: null,
    resources: [{
      file: 'assets/evidence.png',
      contentsBase64: 'iVBOZw==',
      resourceKind: 'image'
    }]
  } })

  expect(current().files['/workspace/notes/import.md']?.contents)
    .toBe('![Evidence](../assets/evidence.png)\n')
  expect(current().resources['/workspace/assets/evidence.png'])
    .toMatchObject({ kind: 'image', contentsBase64: 'iVBOZw==' })
  expect(output).toMatchObject({ applied: true, saved: true })
  expect(owner.commit).toHaveBeenCalledOnce()
  expect(owner.persist).toHaveBeenCalledOnce()
})

test('rejects an import resource conflict before publishing its source', async () => {
  const { command, current, owner, replace } = setup()
  replace({
    ...current(),
    resources: {
      ...current().resources,
      '/workspace/assets/evidence.png': {
        path: '/workspace/assets/evidence.png',
        kind: 'image',
        contentsBase64: 'b2xk'
      }
    },
    filePaths: [...(current().filePaths ?? []), '/workspace/assets/evidence.png']
  })

  await expect(command({ kind: 'file-command', operation: 'write-import', args: {
    file: 'notes/import.md',
    contents: '![Evidence](../assets/evidence.png)\n',
    expectedVersion: null,
    resources: [{
      file: 'assets/evidence.png',
      contentsBase64: 'bmV3',
      resourceKind: 'image'
    }]
  } })).rejects.toThrow('file changed')

  expect(current().files['/workspace/notes/import.md']).toBeUndefined()
  expect(owner.commit).not.toHaveBeenCalled()
  expect(owner.persist).not.toHaveBeenCalled()
})

test('exact edits use the shared schema and one canonical commit and save', async () => {
  const { command, current, owner } = setup()
  const output = await command({ kind: 'file-command', operation: 'edit', args: {
    file: 'main.typ', expectedVersion: await sha256('Human 👋 text'),
    edits: [{ start: 6, end: 8, text: '你好' }, { start: 9, end: 13, text: 'document' }]
  } })
  expect(current().files['/workspace/main.typ'].contents).toBe('Human 你好 document')
  expect(output).toMatchObject({ applied: true, saved: true })
  expect(owner.commit).toHaveBeenCalledTimes(1); expect(owner.persist).toHaveBeenCalledTimes(1)
})

test('rejects stale files and unmaterialized metadata instead of treating them as missing', async () => {
  const { tools, owner } = setup()
  await expect(tools.writeText('main.typ', 'overwrite', await sha256('old'), signal())).rejects.toThrow('file changed')
  await expect(tools.writeText('other.typ', 'create', null, signal())).rejects.toThrow('bytes are unavailable')
  expect(owner.commit).not.toHaveBeenCalled(); expect(owner.persist).not.toHaveBeenCalled()
})

test('rechecks human edits after asynchronous hashing before committing', async () => {
  const { tools, owner, current, replace } = setup()
  const hash = await sha256('Human 👋 text'), digest = crypto.subtle.digest.bind(crypto.subtle)
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => {
    const result = await digest(...args)
    replace({ ...current(), files: { ...current().files, '/workspace/main.typ': { path: '/workspace/main.typ', contents: 'New human input' } } })
    return result
  })
  await expect(tools.writeText('main.typ', 'Agent', hash, signal())).rejects.toThrow('prepared this edit')
  expect(owner.commit).not.toHaveBeenCalled()
  expect(current().files['/workspace/main.typ'].contents).toBe('New human input')
})

test('a preflight workspace revision rejects an edit after an imported dependency changes', async () => {
  const { command, current, replace, advanceSourceRevision, owner } = setup()
  const expectedSourceRevision = owner.sourceRevision()
  replace({
    ...current(),
    files: {
      ...current().files,
      '/workspace/dependency.typ': {
        path: '/workspace/dependency.typ',
        contents: '= Human dependency edit'
      }
    },
    filePaths: [...(current().filePaths ?? []), '/workspace/dependency.typ']
  })
  advanceSourceRevision()

  await expect(command({
    kind: 'file-command',
    operation: 'edit',
    expectedSourceRevision,
    args: {
      file: 'main.typ',
      expectedVersion: await sha256('Human 👋 text'),
      edits: [{ start: 6, end: 8, text: 'Agent' }]
    }
  } as Parameters<typeof command>[0])).rejects.toThrow('workspace changed')

  expect(current().files['/workspace/main.typ'].contents).toBe('Human 👋 text')
  expect(current().files['/workspace/dependency.typ'].contents)
    .toBe('= Human dependency edit')
  expect(owner.commit).not.toHaveBeenCalled()
  expect(owner.persist).not.toHaveBeenCalled()
})

test('cancellation and same-root lifetime switches discard pending reads', async () => {
  const first = setup(), abort = new AbortController()
  first.owner.materialize = vi.fn(async (_path, received) => { expect(received).toBe(abort.signal); abort.abort(new Error('Cancelled read')) })
  await expect(first.tools.read('other.typ', abort.signal)).rejects.toThrow('Cancelled read')
  const second = setup()
  second.owner.materialize = vi.fn(async () => second.switchLifetime())
  await expect(second.tools.read('other.typ')).rejects.toThrow('no longer open')
})

test('does not replay or roll back applied edits when durable saving fails', async () => {
  const { tools, owner, current } = setup()
  owner.persist = vi.fn(async () => { throw new Error('Disk full') })
  const result = await tools.writeText('main.typ', 'Agent', await sha256('Human 👋 text'), signal())
  expect(result).toMatchObject({ applied: true, saved: false, persistenceError: 'Disk full' })
  expect(current().files['/workspace/main.typ'].contents).toBe('Agent')
  expect(owner.commit).toHaveBeenCalledTimes(1)
})

test('checks every deletion hash before one transaction and preserves transient editors', async () => {
  const { tools, owner } = setup()
  await expect(tools.apply([{ file: 'main.typ', bytes: null, expectedVersion: await sha256('Human 👋 text') },
    { file: 'other.typ', bytes: null, expectedVersion: await sha256('Other') }], signal())).rejects.toThrow()
  expect(owner.commit).not.toHaveBeenCalled()
  owner.canEdit = () => false
  await expect(tools.writeText('main.typ', 'Agent', await sha256('Human 👋 text'), signal())).rejects.toThrow('composition or source draft')
  expect(owner.commit).not.toHaveBeenCalled()
})

test('save retry persists current human and Agent edits without replaying an edit', async () => {
  const { command, owner, current, replace } = setup()
  vi.mocked(owner.persist).mockRejectedValueOnce(new Error('Disk full'))
  const edit = await command({ kind: 'file-command', operation: 'edit', args: {
    file: 'main.typ', expectedVersion: await sha256('Human 👋 text'),
    edits: [{ start: 0, end: 5, text: 'Agent' }]
  } })
  expect(edit).toMatchObject({ applied: true, saved: false })
  replace({ ...current(), files: { '/workspace/main.typ': { path: '/workspace/main.typ', contents: 'Agent and new human input' } } })
  owner.persist = vi.fn(async () => {
    expect(current().files['/workspace/main.typ'].contents).toBe('Agent and new human input')
    return true
  })
  expect(await command({ kind: 'file-command', operation: 'save', args: {} }))
    .toEqual({ saved: true })
  expect(owner.persist).toHaveBeenCalledOnce()
  expect(owner.commit).toHaveBeenCalledOnce()
})

test('save receipts preserve failures and reject closed workspace ownership', async () => {
  const { command, owner, switchLifetime } = setup()
  vi.mocked(owner.persist).mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('Disk full'))
  expect(await command({ kind: 'file-command', operation: 'save', args: {} }))
    .toEqual({ saved: false })
  expect(await command({ kind: 'file-command', operation: 'save', args: {} }))
    .toEqual({ saved: false, persistenceError: 'Disk full' })
  vi.mocked(owner.persist).mockImplementationOnce(async () => { switchLifetime(); return true })
  await expect(command({ kind: 'file-command', operation: 'save', args: {} }))
    .rejects.toThrow('no longer open')
  await expect(command({ kind: 'file-command', operation: 'save', args: {} }))
    .rejects.toThrow('no longer open')
  expect(owner.persist).toHaveBeenCalledTimes(3)
  expect(owner.commit).not.toHaveBeenCalled()
})

test('save cancels before persistence and never replays an already started write', async () => {
  const { command, owner } = setup(), abort = new AbortController()
  await expect(command(
    { kind: 'file-command', operation: 'save', args: {} },
    AbortSignal.abort(new Error('Cancelled'))
  )).rejects.toThrow('Cancelled')
  expect(owner.persist).not.toHaveBeenCalled()
  owner.persist = vi.fn(async () => { abort.abort(); return true })
  await command({ kind: 'file-command', operation: 'save', args: {} }, abort.signal)
  expect(owner.persist).toHaveBeenCalledOnce()
  expect(owner.commit).not.toHaveBeenCalled()
})
