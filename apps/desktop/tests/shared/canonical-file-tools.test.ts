import { afterEach, expect, test, vi } from 'vitest'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createCanonicalWorkspaceFileTools, type CanonicalFileOwner } from '../../../../packages/agent-tools/src/canonical-files'
import { createWorkspaceFileToolRegistry } from '../../../../packages/agent-tools/src/files'
import { sha256 } from '../../../../packages/agent-tools/src/crypto'

afterEach(() => vi.restoreAllMocks())
function setup() {
  let identity = {}, record: PersistedWorkspaceRecord = { rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
    activeSourceFilePath: '/workspace/main.typ', files: { '/workspace/main.typ': { path: '/workspace/main.typ', contents: 'Human 👋 text' } },
    resources: {}, filePaths: ['/workspace/main.typ', '/workspace/other.typ'], folders: ['/workspace/chapters'] }
  const owner: CanonicalFileOwner = {
    identity: () => identity, snapshot: () => record,
    materialize: vi.fn(async () => undefined), canEdit: () => true, persist: vi.fn(async () => true),
    commit: vi.fn((changes) => {
      const next = { ...record, files: { ...record.files }, resources: { ...record.resources }, filePaths: [...(record.filePaths ?? [])] }
      for (const change of changes) {
        delete next.files[change.path]; delete next.resources[change.path]
        next.filePaths = next.filePaths.filter((path) => path !== change.path)
        if (change.contents !== null) {
          next.files[change.path] = { path: change.path, contents: change.contents }; next.filePaths.push(change.path)
        }
      }
      record = next
    })
  }
  const tools = createCanonicalWorkspaceFileTools(owner), registry = createWorkspaceFileToolRegistry(tools)
  return { owner, tools, registry, current: () => record, replace: (next: PersistedWorkspaceRecord) => { record = next },
    switchLifetime: () => { identity = {} } }
}
const signal = () => new AbortController().signal

test('reads current unsaved text and lists direct metadata without loading siblings', async () => {
  const { tools, owner } = setup()
  const read = await tools.read('main.typ')
  expect(read.text).toBe('Human 👋 text'); expect(read.sha256).toBe(await sha256('Human 👋 text'))
  expect(await tools.list('', signal())).toEqual([
    { file: 'chapters', kind: 'directory' }, { file: 'main.typ', kind: 'text' }, { file: 'other.typ', kind: 'unloaded' }
  ])
  expect(owner.materialize).not.toHaveBeenCalled()
})

test('exact edits use the shared schema and one canonical commit and save', async () => {
  const { registry, current, owner } = setup()
  const output = await registry.call('tylina_edit_file', { file: 'main.typ', expectedSha256: await sha256('Human 👋 text'),
    edits: [{ start: 6, end: 8, text: '你好' }, { start: 9, end: 13, text: 'document' }] })
  expect(current().files['/workspace/main.typ'].contents).toBe('Human 你好 document')
  expect(output.structuredContent).toMatchObject({ applied: true, saved: true })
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
  await expect(tools.apply([{ file: 'main.typ', bytes: null, expectedSha256: await sha256('Human 👋 text') },
    { file: 'other.typ', bytes: null, expectedSha256: await sha256('Other') }], signal())).rejects.toThrow()
  expect(owner.commit).not.toHaveBeenCalled()
  owner.canEdit = () => false
  await expect(tools.writeText('main.typ', 'Agent', await sha256('Human 👋 text'), signal())).rejects.toThrow('composition or source draft')
  expect(owner.commit).not.toHaveBeenCalled()
})
