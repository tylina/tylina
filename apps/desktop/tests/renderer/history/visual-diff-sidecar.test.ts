import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'

import { loadWorkspaceHistoryVisualDiff } from '../../../src/renderer/src/history/visual-diff'
import { findRepoRootPath } from '../../repo-root'

const repoRootPath = findRepoRootPath()
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR
  ?? resolve(
    repoRootPath,
    `target/debug/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`
  )
const mainFilePath = '/workspace/main.typ'

describe('Workspace History rendered visual diff with Tinymist', () => {
  test('compiles both snapshots and maps red/green regions onto their real pages', async () => {
    const beforeSource = [
      '#set page(width: 320pt, height: 220pt, margin: 20pt)',
      '',
      '= Before title',
      '',
      'Old paragraph.'
    ].join('\n')
    const afterSource = [
      '#set page(width: 320pt, height: 220pt, margin: 20pt)',
      '',
      '= After title',
      '',
      'New paragraph.'
    ].join('\n')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: afterSource }
    })
    const client = createTinymistSidecarClient({
      command: sidecarCommand,
      args: ['--serve'],
      cwd: repoRootPath
    })

    try {
      const result = await loadWorkspaceHistoryVisualDiff({
        provider: client,
        workspace,
        version: {
          entry: {
            id: '2-bbbbbbbbbbbb',
            createdAt: 2,
            updatedAt: 2,
            sourceRevision: 2,
            mainFilePath,
            contentHash: 'b'.repeat(64),
            changes: [{
              path: mainFilePath,
              kind: 'modified',
              addedLines: 2,
              removedLines: 2
            }]
          },
          previousFiles: { [mainFilePath]: beforeSource },
          files: { [mainFilePath]: afterSource }
        },
        filePath: mainFilePath
      })

      expect(result.status).toBe('available')
      if (result.status !== 'available') return
      expect(result.diff.before.pages).toHaveLength(1)
      expect(result.diff.after.pages).toHaveLength(1)
      expect(result.diff.before.pages[0]?.svg).toContain('<svg')
      expect(result.diff.after.pages[0]?.svg).toContain('<svg')
      expect(result.diff.before.boxes.length).toBeGreaterThan(0)
      expect(result.diff.after.boxes.length).toBeGreaterThan(0)
      expect(result.diff.before.boxes.every((box) =>
        box.pageIndex === 0 &&
        box.width > 0 &&
        box.height > 0
      )).toBe(true)
      expect(result.diff.after.boxes.every((box) =>
        box.pageIndex === 0 &&
        box.width > 0 &&
        box.height > 0
      )).toBe(true)
    } finally {
      client.dispose()
    }
  }, 30_000)

  test('rejects a comment-only source change with no rendered range', async () => {
    const beforeSource = [
      '#set page(width: 320pt, height: 220pt, margin: 20pt)',
      '// Previous private note',
      '',
      '= Stable title',
      '',
      'Stable paragraph.'
    ].join('\n')
    const afterSource = beforeSource.replace(
      '// Previous private note',
      '// Updated private note'
    )
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: afterSource }
    })
    const client = createTinymistSidecarClient({
      command: sidecarCommand,
      args: ['--serve'],
      cwd: repoRootPath
    })

    try {
      const result = await loadWorkspaceHistoryVisualDiff({
        provider: client,
        workspace,
        version: {
          entry: {
            id: '3-cccccccccccc',
            createdAt: 3,
            updatedAt: 3,
            sourceRevision: 3,
            mainFilePath,
            contentHash: 'c'.repeat(64),
            changes: [{
              path: mainFilePath,
              kind: 'modified',
              addedLines: 1,
              removedLines: 1
            }]
          },
          previousFiles: { [mainFilePath]: beforeSource },
          files: { [mainFilePath]: afterSource }
        },
        filePath: mainFilePath
      })

      expect(result).toEqual({
        status: 'unavailable',
        reason: 'no-visible-changes'
      })
    } finally {
      client.dispose()
    }
  }, 30_000)
})
