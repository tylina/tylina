import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

import { afterEach, describe, expect, test } from 'vitest'

import {
  createWorkspaceWatchTarget
} from '../../../src/main/workspace-persistence/watch-target'
import {
  writePersistedDraftFile,
  type PersistedDraftFile
} from '../../../src/main/workspace-persistence/drafts'

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(
    (path) => rm(path, { recursive: true, force: true })
  ))
})

describe('workspace watch targets', () => {
  test('watches a single file through its parent without reporting sibling changes', async () => {
    const rootPath = await createTemporaryDirectory('tylina-file-watch-')
    const filePath = join(rootPath, 'main.typ')
    const siblingPath = join(rootPath, 'notes.typ')
    await writeFile(filePath, '= Main\n', 'utf8')
    const target = await createWorkspaceWatchTarget({
      rootPath: filePath,
      draftsDirPath: join(rootPath, 'drafts')
    })

    expect(target.watchRootPath).toBe(dirname(filePath))
    expect(target.createChangedEvent([siblingPath])).toBeNull()
    expect(target.createChangedEvent([filePath])).toEqual({
      rootPath: filePath,
      changedPaths: [filePath]
    })
  })

  test('maps physical draft changes back to virtual workspace paths', async () => {
    const rootPath = await createTemporaryDirectory('tylina-draft-watch-')
    const draftsDirPath = join(rootPath, 'drafts')
    const target = await createWorkspaceWatchTarget({
      rootPath: '/drafts/review',
      draftsDirPath,
      filePaths: ['/drafts/review/main.typ', '/drafts/another/private.typ']
    })
    const physicalDraftRoot = join(draftsDirPath, 'review')

    expect(target.watchRootPath).toBe(physicalDraftRoot)
    expect(target.filePaths).toEqual([join(physicalDraftRoot, 'main.typ')])
    expect(target.createChangedEvent([join(physicalDraftRoot, 'metadata.json')])).toBeNull()
    expect(target.createChangedEvent([join(physicalDraftRoot, 'main.typ')])).toEqual({
      rootPath: '/drafts/review',
      changedPaths: ['/drafts/review/main.typ']
    })
  })

  test('preserves the watched draft directory while rewriting its contents', async () => {
    const rootPath = await createTemporaryDirectory('tylina-draft-write-')
    const draft = createDraftFixture(join(rootPath, 'drafts', 'review'))
    await writePersistedDraftFile(draft)
    const originalDirectory = await stat(draft.dirPath)
    await writeFile(join(draft.dirPath, 'stale.typ'), 'stale', 'utf8')

    await writePersistedDraftFile({
      ...draft,
      files: [{
        ...draft.files[0]!,
        contents: '= Updated\n'
      }]
    })

    const rewrittenDirectory = await stat(draft.dirPath)
    expect(rewrittenDirectory.ino).toBe(originalDirectory.ino)
    await expect(stat(join(draft.dirPath, 'stale.typ'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
  })
})

async function createTemporaryDirectory(prefix: string): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), prefix))
  temporaryDirectories.push(path)
  return resolve(path)
}

function createDraftFixture(dirPath: string): PersistedDraftFile {
  const rootPath = '/drafts/review'
  return {
    dirPath,
    metadataPath: join(dirPath, 'metadata.json'),
    files: [{
      storagePath: join(dirPath, 'main.typ'),
      contents: '= Main\n'
    }],
    resources: [],
    metadata: {
      version: 1,
      kind: 'untitled',
      rootPath,
      mainFilePath: `${rootPath}/main.typ`,
      activeSourceFilePath: `${rootPath}/main.typ`,
      label: 'Review',
      title: null,
      updatedAt: 1
    }
  }
}
