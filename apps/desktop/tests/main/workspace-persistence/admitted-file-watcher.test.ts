import { mkdtemp, writeFile, link, rm, rename, mkdir, symlink, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { createAdmittedFileWatcher } from '../../../src/main/workspace-persistence/admitted-file-watcher'

const cleanups: Array<() => void | Promise<void>> = []
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close() })
async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-admitted-watch-')))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  return root
}

test('observes deletion of a hard-link-published file and its replacement', async () => {
  const root = await fixture(), path = join(root, 'main.typ'), events: string[] = []
  await writeFile(join(root, 'temporary'), 'original')
  await link(join(root, 'temporary'), path)
  await rm(join(root, 'temporary'))
  const watcher = createAdmittedFileWatcher({ rootPath: root, paths: [path], onInvalidate: path => events.push(path) })
  cleanups.push(() => watcher.close())
  await watcher.ready
  await rm(path)
  await vi.waitFor(() => expect(events).toContain(path))
  await writeFile(path, 'replacement')
  watcher.refresh(path)
  // A real write receipt proves the replacement inode subscription is installed.
  await vi.waitFor(async () => {
    const before = events.length
    await writeFile(path, 'updated')
    await vi.waitFor(() => expect(events.length).toBeGreaterThan(before), { timeout: 250 })
  })
  const beforeDelete = events.length
  await rm(path)
  await vi.waitFor(() => expect(events.length).toBeGreaterThan(beforeDelete))
})

test('closes subscriptions even while initialization is pending', async () => {
  const root = await fixture(), path = join(root, 'main.typ'), onInvalidate = vi.fn()
  await writeFile(path, '')
  const watcher = createAdmittedFileWatcher({ rootPath: root, paths: [path], onInvalidate })
  watcher.close()
  await watcher.ready
  await rm(path)
  await new Promise(resolve => setTimeout(resolve, 100))
  expect(onInvalidate).not.toHaveBeenCalled()
})

test('does not follow an admitted path through an outside symlink or watch unrelated files', async () => {
  const root = await fixture(), outside = await fixture(), onInvalidate = vi.fn()
  await writeFile(join(outside, 'secret'), '')
  await symlink(outside, join(root, 'external'), 'junction')
  await mkdir(join(root, '.git'))
  await writeFile(join(root, '.git', 'index'), '')
  const watcher = createAdmittedFileWatcher({ rootPath: root,
    paths: [join(root, 'external', 'secret'), join(outside, 'secret')], onInvalidate })
  cleanups.push(() => watcher.close())
  await watcher.ready
  await writeFile(join(outside, 'secret'), 'new')
  await writeFile(join(root, '.git', 'index'), 'new')
  await new Promise(resolve => setTimeout(resolve, 100))
  expect(onInvalidate).not.toHaveBeenCalled()
})

test('retains the requested path across atomic replacement without retaining the old inode', async () => {
  const root = await fixture(), path = join(root, 'main.typ'), onInvalidate = vi.fn()
  await writeFile(path, 'original')
  const watcher = createAdmittedFileWatcher({ rootPath: root, paths: [path], onInvalidate })
  cleanups.push(() => watcher.close())
  await watcher.ready
  await writeFile(join(root, 'temp'), 'replaced')
  await rename(join(root, 'temp'), path)
  await vi.waitFor(() => expect(onInvalidate).toHaveBeenCalledWith(path))
  onInvalidate.mockClear()
  await vi.waitFor(async () => {
    await writeFile(path, 'another external edit')
    await vi.waitFor(() => expect(onInvalidate).toHaveBeenCalledWith(path), { timeout: 250 })
  })
})
