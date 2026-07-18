import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import type { PersistedWorkspaceRecord } from '../../../src/shared/workspace-persistence'
import {
  isReadOnlyFileSystemError,
  writeExternalWorkspaceChanges,
  writeWorkspaceAs
} from '../../../src/main/workspace-persistence/durability'

describe('workspace durability', () => {
  test('recognizes only filesystem permission failures as read-only', () => {
    for (const code of ['EACCES', 'EPERM', 'EROFS']) {
      expect(isReadOnlyFileSystemError(Object.assign(new Error(code), { code }))).toBe(true)
    }
    expect(isReadOnlyFileSystemError(Object.assign(new Error('full'), { code: 'ENOSPC' })))
      .toBe(false)
  })

  test('atomically writes external source changes against the disk baseline', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-save-'))
    const mainFilePath = join(rootPath, 'main.typ')
    await writeFile(mainFilePath, '= Before\n', 'utf8')
    const baseline = createWorkspace(rootPath, mainFilePath, '= Before\n')
    const workspace = createWorkspace(rootPath, mainFilePath, '= After\n')

    try {
      await expect(writeExternalWorkspaceChanges({ workspace, baseline })).resolves.toMatchObject({
        status: 'saved',
        workspace: { files: { [mainFilePath]: { contents: '= After\n' } } }
      })
      await expect(readFile(mainFilePath, 'utf8')).resolves.toBe('= After\n')
    } finally {
      await rm(rootPath, { recursive: true, force: true })
    }
  })

  test('does not overwrite a file changed after the baseline was read', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-save-conflict-'))
    const mainFilePath = join(rootPath, 'main.typ')
    await writeFile(mainFilePath, '= Outside\n', 'utf8')
    const baseline = createWorkspace(rootPath, mainFilePath, '= Before\n')
    const workspace = createWorkspace(rootPath, mainFilePath, '= Tylina\n')

    try {
      await expect(writeExternalWorkspaceChanges({ workspace, baseline })).resolves.toEqual({
        status: 'conflict',
        paths: [mainFilePath]
      })
      await expect(readFile(mainFilePath, 'utf8')).resolves.toBe('= Outside\n')
    } finally {
      await rm(rootPath, { recursive: true, force: true })
    }
  })

  test('reports a filesystem read-only file without replacing it atomically', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-save-read-only-'))
    const mainFilePath = join(rootPath, 'main.typ')
    await writeFile(mainFilePath, '= Before\n', 'utf8')
    const baseline = createWorkspace(rootPath, mainFilePath, '= Before\n')
    const workspace = createWorkspace(rootPath, mainFilePath, '= After\n')

    try {
      await chmod(mainFilePath, 0o444)
      await expect(writeExternalWorkspaceChanges({ workspace, baseline })).resolves.toEqual({
        status: 'read-only',
        paths: [mainFilePath]
      })
      await expect(readFile(mainFilePath, 'utf8')).resolves.toBe('= Before\n')
    } finally {
      await chmod(mainFilePath, 0o644).catch(() => undefined)
      await rm(rootPath, { recursive: true, force: true })
    }
  })

  test('saves a Draft with its related files and resources beside the chosen Typst file', async () => {
    const destinationRootPath = await mkdtemp(join(tmpdir(), 'tylina-save-draft-'))
    const destinationPath = join(destinationRootPath, 'paper.typ')
    const rootPath = '/drafts/20260718-120000'
    const mainFilePath = `${rootPath}/main.typ`
    const workspace: PersistedWorkspaceRecord = {
      rootPath,
      mainFilePath,
      activeSourceFilePath: mainFilePath,
      files: {
        [mainFilePath]: { path: mainFilePath, contents: '= Paper\n' },
        [`${rootPath}/sections/intro.typ`]: {
          path: `${rootPath}/sections/intro.typ`,
          contents: 'Introduction\n'
        }
      },
      resources: {
        [`${rootPath}/images/logo.bin`]: {
          path: `${rootPath}/images/logo.bin`,
          kind: 'other',
          contentsBase64: Buffer.from([1, 2, 3]).toString('base64')
        }
      }
    }

    try {
      const saved = await writeWorkspaceAs({ workspace, destinationPath, now: 123 })
      expect(saved.status).toBe('saved')
      expect(saved.result?.recentEntry).toMatchObject({
        kind: 'file',
        rootPath: destinationPath,
        mainFilePath: destinationPath
      })
      await expect(readFile(destinationPath, 'utf8')).resolves.toBe('= Paper\n')
      await expect(
        readFile(join(destinationRootPath, 'sections', 'intro.typ'), 'utf8')
      ).resolves.toBe('Introduction\n')
      await expect(
        readFile(join(destinationRootPath, 'images', 'logo.bin'))
      ).resolves.toEqual(Buffer.from([1, 2, 3]))
    } finally {
      await rm(destinationRootPath, { recursive: true, force: true })
    }
  })
})

function createWorkspace(
  rootPath: string,
  mainFilePath: string,
  contents: string
): PersistedWorkspaceRecord {
  return {
    rootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    files: { [mainFilePath]: { path: mainFilePath, contents } },
    resources: {}
  }
}
