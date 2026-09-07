import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test, vi } from 'vitest'
import { WORKSPACE_PERSISTENCE_CHANNELS } from '@tylina/editor-host/workspace-persistence'
import { registerWorkspacePersistenceIpc } from '../../../src/main/workspace-persistence/service'
import { refreshWorkspaceRecordFromDisk } from '../../../src/main/workspace-persistence/workspace-snapshot'
import { materializedWorkspaceFilePaths } from '@tylina/editor-host/workspace-materialized-files'

test('the real IPC boundary preserves enrolled and materialized paths for refresh', async () => {
  const handlers = new Map<string, (...args: any[]) => any>()
  const refreshWorkspaceFolder = vi.fn()
  registerWorkspacePersistenceIpc({ handle: (channel, listener) => { handlers.set(channel, listener) } },
    { refreshWorkspaceFolder } as unknown as Parameters<typeof registerWorkspacePersistenceIpc>[1])
  const request = { rootPath: '/workspace', currentMainFilePath: '/workspace/main.typ', scope: 'file',
    loadedFilePaths: ['/workspace/main.typ', '/workspace/assets/used.png'],
    filePaths: ['/workspace/main.typ', '/workspace/unloaded.txt'], resourcePaths: ['/workspace/assets/used.png'] }
  await handlers.get(WORKSPACE_PERSISTENCE_CHANNELS.refreshWorkspaceFolder)!({}, request)
  expect(refreshWorkspaceFolder).toHaveBeenCalledWith(request)
})

for (const scope of ['file', 'workspace'] as const) {
  test(`${scope} refresh reads admitted resources but leaves huge unused resources unloaded`, async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-lazy-refresh-'))
    const main = join(rootPath, 'main.typ'), used = join(rootPath, 'used.png'), empty = join(rootPath, 'empty.png')
    const unused = join(rootPath, 'unused.ttf')
    try {
      await writeFile(main, '= Document')
      await writeFile(used, Buffer.from([0, 255, 123]))
      await writeFile(empty, '')
      const handle = await open(unused, 'w')
      try { await handle.truncate(65 * 1024 * 1024) } finally { await handle.close() }
      const loadedFilePaths = materializedWorkspaceFilePaths({ files: { [main]: {} }, resources: {
        [used]: { contentsBase64: 'AP97' }, [empty]: { contentsBase64: '' }, [unused]: {} } })
      expect(loadedFilePaths).toEqual([main, used, empty])
      const request = { rootPath, currentMainFilePath: main, scope, loadedFilePaths,
        resourcePaths: [used, empty, unused] }
      const result = await refreshWorkspaceRecordFromDisk(request)
      expect(result.status).toBe('available')
      if (result.status !== 'available') throw new Error('Workspace did not refresh')
      expect(result.workspace.resources[used].contentsBase64).toBe('AP97')
      expect(result.workspace.resources[empty].contentsBase64).toBe('')
      expect(result.workspace.resources[unused].contentsBase64).toBeUndefined()
      expect((await refreshWorkspaceRecordFromDisk({ ...request, loadedFilePaths: [...loadedFilePaths, unused] })).status).toBe('unavailable')
    } finally { await rm(rootPath, { recursive: true, force: true }) }
  })
}
