import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { loadTylinaMcpWorkspaceSnapshot } from '@tylina/node-runtime/workspace'

test('standalone inspection avoids nested and Git metadata scans while reading a requested nested source', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-lazy-inspection-'))
  const mainFilePath = join(rootPath, 'main.typ'), chapter = join(rootPath, 'chapters/intro.typ')
  const sourceDocument = join(rootPath, 'source.pdf')
  try {
    await mkdir(join(rootPath, 'chapters')); await mkdir(join(rootPath, '.git'))
    await writeFile(mainFilePath, '#include "chapters/intro.typ"')
    await writeFile(chapter, '= Nested')
    await writeFile(sourceDocument, new Uint8Array([1, 2, 3]))
    await writeFile(join(rootPath, '.git/private'), 'Never part of the document inventory')
    await writeFile(join(rootPath, 'chapters/unrelated.typ'), 'Unrelated source')
    const load = (materializedSourceFilePath?: string) => loadTylinaMcpWorkspaceSnapshot({ rootPath, mainFilePath,
      materializedSourceFilePath, sha256: (value) => createHash('sha256').update(value).digest('hex') })
    expect(await load()).toMatchObject({ sourceFileCount: 1, resourceFileCount: 0 })
    expect(await loadTylinaMcpWorkspaceSnapshot({
      rootPath,
      mainFilePath: null,
      materializedResourceFilePath: sourceDocument,
      sha256: (value) => createHash('sha256').update(value).digest('hex')
    })).toMatchObject({
      workspace: null,
      sourceFileCount: 0,
      resourceFileCount: 1,
      materializedResource: {
        path: sourceDocument,
        bytes: new Uint8Array([1, 2, 3])
      }
    })
    await truncate(sourceDocument, 32 * 1024 * 1024 + 1)
    await expect(loadTylinaMcpWorkspaceSnapshot({
      rootPath,
      mainFilePath: null,
      materializedResourceFilePath: sourceDocument,
      sha256: (value) => createHash('sha256').update(value).digest('hex')
    })).rejects.toThrow('32 MB input budget')
    const snapshot = await load(chapter)
    expect(snapshot).toMatchObject({ sourceFileCount: 2, resourceFileCount: 0 })
    expect(Object.keys(snapshot.workspace!.files)).toEqual([mainFilePath, chapter])
    // Compilation must not depend on enumerating an unrelated root inventory either.
    for (let offset = 0; offset < 4100; offset += 50) {
      await Promise.all(Array.from({ length: Math.min(50, 4100 - offset) }, (_, index) =>
        writeFile(join(rootPath, `unrelated-${offset + index}.txt`), '')))
    }
    expect(await load()).toMatchObject({ sourceFileCount: 1, resourceFileCount: 0 })
    await symlink(chapter, join(rootPath, 'linked.typ'))
    await expect(load(join(rootPath, 'linked.typ'))).rejects.toThrow('Unsupported project entry')
    await expect(load(join(rootPath, '.git/private.typ'))).rejects.toThrow('metadata')
  } finally { await rm(rootPath, { recursive: true, force: true }) }
})
