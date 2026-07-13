import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

import { createWorkspaceRecordFromStorageFolder } from '../../../src/main/template-gallery/storage-folder'

describe('template storage folder workspace', () => {
  test('loads editable UTF-8 entries as files and retains binary entries as resources', async () => {
    const storageRootPath = await mkdtemp(join(tmpdir(), 'tylina-template-storage-'))
    const virtualRootPath = '/drafts/template'

    try {
      await mkdir(join(storageRootPath, 'data'), { recursive: true })
      await mkdir(join(storageRootPath, 'images'), { recursive: true })
      await writeFile(join(storageRootPath, 'main.typ'), '= Template\n', 'utf8')
      await writeFile(join(storageRootPath, 'data', 'table.csv'), 'name,value\n中文,1\n', 'utf8')
      await writeFile(join(storageRootPath, 'images', 'pixel.png'), Buffer.from([0, 1, 2, 3]))

      const workspace = await createWorkspaceRecordFromStorageFolder({
        storageRootPath,
        virtualRootPath,
        mainRelativePath: 'main.typ'
      })

      expect(workspace.files[`${virtualRootPath}/data/table.csv`]?.contents)
        .toBe('name,value\n中文,1\n')
      expect(workspace.resources[`${virtualRootPath}/images/pixel.png`]).toEqual({
        path: `${virtualRootPath}/images/pixel.png`,
        kind: 'image',
        contentsBase64: Buffer.from([0, 1, 2, 3]).toString('base64')
      })
    } finally {
      await rm(storageRootPath, { recursive: true, force: true })
    }
  })
})
