import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { writeAtomicTextFile } from '../../../src/main/workspace-persistence/atomic-file'
import { createWorkspaceFolderWatcher } from '../../../src/main/workspace-persistence/watcher'

test('continues receiving external edits after repeated atomic saves replace the admitted inode', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-watch-replacement-')))
  const file = join(root, 'main.typ'), events: Array<string[] | null> = []
  await writeFile(file, 'Original text.')
  const watcher = createWorkspaceFolderWatcher({ rootPath: root, filePaths: [file],
    debounceMs: 20, onInvalidate: paths => events.push(paths) })
  try {
    await watcher.ready
    for (let revision = 0; revision < 3; revision++) {
      events.length = 0
      await writeAtomicTextFile(file, `Saved revision ${revision}.`)
      await vi.waitFor(() => expect(events.some(paths => paths === null || paths.includes(file))).toBe(true))
      // Drain the save's debounced receipts before a single external write. Repeated retry writes
      // would conceal a lost inode subscription or turn a delayed save receipt into a false pass.
      await new Promise(resolve => setTimeout(resolve, 150))
      events.length = 0
      const contents = `External revision ${revision}.`
      await writeFile(file, contents)
      await vi.waitFor(() => expect(events.some(paths => paths === null || paths.includes(file))).toBe(true))
      expect(await readFile(file, 'utf8')).toBe(contents)
    }
  } finally {
    watcher.close()
    await rm(root, { recursive: true, force: true })
  }
})
