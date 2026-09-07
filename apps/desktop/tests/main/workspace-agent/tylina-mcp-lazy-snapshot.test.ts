import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { loadTylinaMcpWorkspaceSnapshot } from '@tylina/node-runtime/workspace'

test('standalone inspection avoids nested and Git metadata scans while reading a requested nested source', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-lazy-inspection-'))
  const mainFilePath = join(rootPath, 'main.typ'), chapter = join(rootPath, 'chapters/intro.typ')
  try {
    await mkdir(join(rootPath, 'chapters')); await mkdir(join(rootPath, '.git'))
    await writeFile(mainFilePath, '#include "chapters/intro.typ"')
    await writeFile(chapter, '= Nested')
    await writeFile(join(rootPath, '.git/private'), 'Never part of the document inventory')
    await writeFile(join(rootPath, 'chapters/unrelated.typ'), 'Unrelated source')
    const load = (materializedSourceFilePath?: string) => loadTylinaMcpWorkspaceSnapshot({ rootPath, mainFilePath,
      materializedSourceFilePath, sha256: (value) => createHash('sha256').update(value).digest('hex') })
    expect(await load()).toMatchObject({ sourceFileCount: 1, resourceFileCount: 0 })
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
