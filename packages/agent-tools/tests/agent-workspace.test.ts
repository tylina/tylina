import { expect, test } from 'vitest'
import { createMemoryMcpWorkspaceSnapshot } from '@tylina/agent-tools/memory-snapshot'
import { createTylinaMcpDisplayRelativePath, resolveTylinaMcpWorkspaceRelativePath } from '@tylina/agent-tools/workspace-paths'
import { sha256 } from '@tylina/agent-tools/crypto'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createPersistedDraftWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'

test('MCP path boundaries preserve literal punctuation across native and virtual roots', () => {
  for (const root of ['/workspace', 'C:\\Users\\Writer', '\\\\server\\share\\workspace', createPersistedDraftWorkspaceRootPath('agent-paths')]) {
    const relative = '章节 #?%/main.typ', absolute = resolveTylinaMcpWorkspaceRelativePath(root, relative)
    expect(createTylinaMcpDisplayRelativePath(root, absolute)).toBe(relative)
    for (const path of ['../outside.typ', '/outside.typ', 'a/../b.typ']) expect(() => resolveTylinaMcpWorkspaceRelativePath(root, path)).toThrow()
    expect(() => createTylinaMcpDisplayRelativePath(root, '/elsewhere/main.typ')).toThrow()
  }
})

test('memory tools capture exact bytes while retaining the index of dependencies the provider can read on demand', async () => {
  const rootPath = createPersistedDraftWorkspaceRootPath('agent-memory'), path = resolveTylinaMcpWorkspaceRelativePath(rootPath, 'main.typ')
  const image = resolveTylinaMcpWorkspaceRelativePath(rootPath, 'figure.png'), original = '\ufeff= Before\r\n'
  const current: PersistedWorkspaceRecord = { rootPath, rootAccess: 'memory', mainFilePath: path, activeSourceFilePath: path,
    files: { [path]: { path, contents: original } }, resources: { [image]: { path: image, kind: 'image', contentsBase64: 'AA==' } } }
  const pending = createMemoryMcpWorkspaceSnapshot(current, { rootPath, mainFilePath: path })
  current.files[path].contents = '= After'; current.resources[image].contentsBase64 = 'AQ=='
  const captured = await pending
  expect(captured.mainFileSha256).toBe(await sha256(original))
  expect(captured.workspace?.files[path].contents).toBe(original)
  expect(captured.workspace?.resources[image].contentsBase64).toBe('AA==')
  expect(captured).toMatchObject({ mainFileRelativePath: 'main.typ', sourceFileCount: 1, resourceFileCount: 1 })
  expect((await createMemoryMcpWorkspaceSnapshot(current, { rootPath, mainFilePath: path })).workspace?.files[path].contents).toBe('= After')
  expect(await createMemoryMcpWorkspaceSnapshot(current, { rootPath, mainFilePath: null })).toMatchObject({ workspace: null, mainFileSha256: null })
  expect(await createMemoryMcpWorkspaceSnapshot(current, {
    rootPath,
    mainFilePath: null,
    materializedResourceFilePath: image
  })).toMatchObject({
    workspace: null,
    materializedResource: {
      path: image,
      bytes: new Uint8Array([1])
    }
  })
  await expect(createMemoryMcpWorkspaceSnapshot(current, { rootPath: '/other', mainFilePath: path })).rejects.toThrow('no longer open')
  current.filePaths = [...Object.keys(current.files), resolveTylinaMcpWorkspaceRelativePath(rootPath, 'unloaded.typ')]
  const partial = await createMemoryMcpWorkspaceSnapshot(current, { rootPath, mainFilePath: path })
  expect(partial.workspace?.filePaths).toContain(resolveTylinaMcpWorkspaceRelativePath(rootPath, 'unloaded.typ'))
  expect(partial.workspace?.files[resolveTylinaMcpWorkspaceRelativePath(rootPath, 'unloaded.typ')]).toBeUndefined()
  await expect(createMemoryMcpWorkspaceSnapshot(current, { rootPath,
    mainFilePath: path, materializedSourceFilePath: resolveTylinaMcpWorkspaceRelativePath(rootPath, 'unloaded.typ') })).rejects.toThrow('not a workspace file')
})
