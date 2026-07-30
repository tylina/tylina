import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'

import {
  createWorkspaceProviderInput
} from '../../../src/renderer/src/editor/state'
import {
  createDocumentSourceDeletionEdit
} from '../../../src/renderer/src/editor/source-repository/document-source-deletion'
import {
  createDocumentDeletionValidationWorkspace
} from '../../../src/renderer/src/document/document-deletion-preflight'
import { findRepoRootPath } from '../../repo-root'

const repoRootPath = findRepoRootPath()
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR
  ?? resolve(
    repoRootPath,
    `target/debug/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`
  )

let diskRootPath: string | null = null

afterEach(async () => {
  if (diskRootPath) {
    await rm(diskRootPath, { recursive: true, force: true })
    diskRootPath = null
  }
})

describe('Document deletion validation with Tinymist', () => {
  test('keeps disk-only diagnostic ranges valid in a Backspace draft', async () => {
    diskRootPath = await mkdtemp(join(tmpdir(), 'tylina-deletion-validation-'))
    const mainFilePath = join(diskRootPath, 'main.typ')
    const chapterFilePath = join(diskRootPath, 'chapter.typ')
    const mainSource = '#include "chapter.typ"\nMain'
    await writeFile(mainFilePath, mainSource, 'utf8')
    await writeFile(chapterFilePath, '<orphan>', 'utf8')

    const canonicalWorkspace = createWorkspaceState({
      rootPath: diskRootPath,
      mainFilePath,
      rootAccess: 'filesystem',
      diskRevision: 'disk-1',
      filePaths: [mainFilePath, chapterFilePath],
      files: { [mainFilePath]: mainSource }
    })
    const providerWorkspace = createWorkspaceProviderInput(canonicalWorkspace)
    const deletionEdit = createDocumentSourceDeletionEdit({
      source: mainSource,
      selection: { start: mainSource.length, end: mainSource.length },
      direction: 'backspace',
      granularity: 'character'
    })
    const validationWorkspace = createDocumentDeletionValidationWorkspace({
      workspace: providerWorkspace,
      filePath: mainFilePath,
      edit: deletionEdit!
    })

    expect(providerWorkspace.filePaths).toBeUndefined()
    expect(deletionEdit).toEqual({
      start: mainSource.length - 1,
      end: mainSource.length
    })
    expect(validationWorkspace).not.toBeNull()
    const client = createTinymistSidecarClient({
      command: sidecarCommand,
      args: ['--serve'],
      cwd: repoRootPath
    })

    try {
      const validation = await client.validateWorkspace({
        workspace: validationWorkspace!
      })
      expect(validation).toMatchObject({
        valid: true,
        diagnostics: [
          expect.objectContaining({
            severity: 'warning',
            range: expect.objectContaining({
              filePath: chapterFilePath
            })
          })
        ]
      })
    } finally {
      client.dispose()
    }
  }, 30_000)
})
