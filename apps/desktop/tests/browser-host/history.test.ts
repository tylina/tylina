import { expect, test } from 'vitest'
import { createBrowserHistory } from '../../../../packages/browser-host/src/history'
import { createMemoryHistoryStorage } from '../../../../packages/browser-host/src/history/storage'
import { HISTORY_LIMITS } from '../../../../packages/browser-host/src/history/model'

const root = '/drafts/history-test'
const main = `${root}/main.typ`
const request = (text: string, revision = 0) => ({ rootPath: root, mainFilePath: main,
  sourceRevision: revision, files: { [main]: text, [`${root}/shared.typ`]: 'An unchanged source.' } })

test('closing flushes accepted snapshots and later caller mutations do not change their contents', async () => {
  const storage = createMemoryHistoryStorage()
  const written: string[] = []
  const history = createBrowserHistory({ ...storage, commit(expected, next, objects, limits) {
    written.push(...objects.values())
    return storage.commit(expected, next, objects, limits)
  } })
  const snapshot = request('Accepted before closing.')
  const saved = history.api.record(snapshot)
  snapshot.files[main] = 'Later caller mutation.'
  history.dispose()
  await expect(saved).resolves.not.toBeNull()
  expect(written).toContain('Accepted before closing.')
  expect(written).not.toContain('Later caller mutation.')
  await expect(history.api.record(request('After close.'))).rejects.toThrow('closed')
})

test('history coalesces edits, shares unchanged source objects and keeps an independent initial version', async () => {
  const storage = createMemoryHistoryStorage()
  const history = createBrowserHistory(storage, { now: () => 1 })
  const initial = (await history.api.record(request('Initial.')))!
  await history.api.record(request('Second.', 1))
  const last = (await history.api.record(request('Third.', 2)))!
  expect(await history.api.list(root)).toHaveLength(2)
  expect((await history.api.read({ rootPath: root, id: initial.id }))?.files[main]).toBe('Initial.')
  const version = (await history.api.read({ rootPath: root, id: last.id }))!
  expect(version.files[main]).toBe('Third.')
  expect(version.previousFiles?.[main]).toBe('Initial.')
  const index = (await storage.readIndex(root))!
  expect(index.versions[0].files[`${root}/shared.typ`]).toEqual(index.versions[1].files[`${root}/shared.typ`])
  expect(await history.api.record(request('Initial.', 3))).toBeNull()
  expect(await history.api.list(root)).toHaveLength(1)
  history.dispose()
})

test('checkpoints retain stable identities and view/main-file changes do not create versions', async () => {
  const history = createBrowserHistory(createMemoryHistoryStorage(), { now: () => 5 })
  const first = (await history.api.record(request('First.')))!
  const checkpoint = await history.api.record({ ...request('First.', 1), mode: 'checkpoint' })
  expect(checkpoint?.id).toBe(first.id)
  await history.api.record(request('Next.', 2))
  await history.api.record({ ...request('Checkpoint.', 3), mode: 'checkpoint' })
  await history.api.record(request('Final.', 4))
  expect(await history.api.list(root)).toHaveLength(4)
  expect(await history.api.record({ ...request('Final.', 99), mainFilePath: `${root}/shared.typ` })).toBeNull()
  expect((await history.api.read({ rootPath: root, id: first.id }))?.entry.checkpoint).toBe(true)
  history.dispose()
})

test('concurrent clients retry conflicting indexes without losing either checkpoint', async () => {
  const storage = createMemoryHistoryStorage()
  const first = createBrowserHistory(storage)
  const second = createBrowserHistory(storage)
  await Promise.all([first.api.record({ ...request('First.'), mode: 'checkpoint' }),
    second.api.record({ ...request('Second.'), mode: 'checkpoint' })])
  expect(await first.api.list(root)).toHaveLength(2)
  first.dispose(); second.dispose()
})

test('reads retry if another client prunes source objects after the index was read', async () => {
  const storage = createMemoryHistoryStorage()
  const writer = createBrowserHistory(storage, { limits: { maxEntries: 3 } })
  const initial = (await writer.api.record(request('Initial.')))!
  let changed = false
  const reader = createBrowserHistory({ ...storage, async readObjects(...args) {
    if (!changed) {
      changed = true
      for (let revision = 1; revision < 5; revision++) {
        await writer.api.record({ ...request(`Concurrent ${revision}.`, revision), mode: 'checkpoint' })
      }
    }
    return storage.readObjects(...args)
  } })
  expect((await reader.api.read({ rootPath: root, id: initial.id }))?.files[main]).toBe('Initial.')
  writer.dispose(); reader.dispose()
})

test('retention keeps the earliest and latest versions and rejects out-of-root source', async () => {
  const history = createBrowserHistory(createMemoryHistoryStorage(), { limits: { maxEntries: 3 } })
  const initial = (await history.api.record({ ...request('Initial.'), mode: 'checkpoint' }))!
  for (let revision = 1; revision < 8; revision++) await history.api.record({ ...request(String(revision), revision), mode: 'checkpoint' })
  const entries = await history.api.list(root)
  expect(entries).toHaveLength(3)
  expect(entries.at(-1)?.id).toBe(initial.id)
  expect((await history.api.read({ rootPath: root, id: entries[0].id }))?.files[main]).toBe('7')
  expect(await history.api.record({ ...request('Bad'), files: { [main]: 'Bad', '/outside.typ': 'no' } })).toBeNull()
  expect(await history.api.read({ rootPath: '/another', id: initial.id })).toBeNull()
  history.dispose()
})

test('damaged stored text cannot be shown as a valid historical source', async () => {
  const storage = createMemoryHistoryStorage()
  const history = createBrowserHistory(storage)
  const entry = (await history.api.record(request('Original.')))!
  const index = (await storage.readIndex(root))!
  const hash = index.versions[0].files[main].hash
  await storage.commit(index, { ...index, revision: 'corrupt' }, new Map([[hash, 'Damaged.']]), HISTORY_LIMITS)
  await expect(history.api.read({ rootPath: root, id: entry.id })).rejects.toThrow('integrity check')
  history.dispose()
})

test('failed writes keep the last durable index and can be retried', async () => {
  const storage = createMemoryHistoryStorage()
  let fail = false
  const history = createBrowserHistory({ ...storage, commit(...args) {
    return fail ? Promise.reject(new DOMException('quota', 'QuotaExceededError')) : storage.commit(...args)
  } })
  const initial = (await history.api.record(request('Preserved.')))!
  fail = true
  await expect(history.api.record(request('Pending.', 1))).rejects.toMatchObject({ name: 'QuotaExceededError' })
  expect((await history.api.read({ rootPath: root, id: initial.id }))?.files[main]).toBe('Preserved.')
  await expect(history.api.list(root)).rejects.toMatchObject({ name: 'QuotaExceededError' })
  fail = false
  await history.api.record(request('Pending.', 1))
  expect(await history.api.list(root)).toHaveLength(2)
  history.dispose()
})
