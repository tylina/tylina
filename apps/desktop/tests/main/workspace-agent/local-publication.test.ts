import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import * as atomic from '@tylina/node-runtime/atomic-file'
import { createNodeWorkspaceFileCommands } from '@tylina/node-runtime/workspace'

test('independent Node connections cannot interleave publication and overwrite a shared old hash', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-publication-')))
  const first = createNodeWorkspaceFileCommands(root), second = createNodeWorkspaceFileCommands(root)
  await writeFile(join(root, 'main.typ'), 'Original')
  const read = await first.read('main.typ')
  let release!: () => void, started!: () => void
  const writing = new Promise<void>((resolve) => { started = resolve })
  const paused = new Promise<void>((resolve) => { release = resolve })
  const write = atomic.writeAtomicBufferFile
  const publish = vi.spyOn(atomic, 'writeAtomicBufferFile').mockImplementationOnce(async (...args) => {
    started(); await paused; return write(...args)
  })
  try {
    const a = first.writeText('main.typ', 'First', read.version)
    await writing
    const b = second.writeText('main.typ', 'Second', read.version).catch((error) => error)
    // Keep the first publication paused while a competing connection reaches the same disk transaction.
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(publish).toHaveBeenCalledTimes(1)
    release(); await a
    expect(await b).toMatchObject({ name: 'WorkspaceVersionConflict' })
    expect(await readFile(join(root, 'main.typ'), 'utf8')).toBe('First')
  } finally {
    release(); publish.mockRestore(); await first.close(); await second.close()
    await rm(root, { recursive: true, force: true })
  }
})
