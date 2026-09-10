import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'

import { loadWorkspaceHistoryVisualDiff } from '../../../../../packages/editor/src/history/visual-diff'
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

  test.each([false, true])('maps nested card content without highlighting comments (comment: %s)', async (commentOnly) => {
    const theme = resolve(repoRootPath, 'apps/desktop/resources/skills/_shared/slides/themes/custom-plain/cherry')
    const demo = await readFile(resolve(theme, 'demo.typ'), 'utf8')
    const beforeSource = commentOnly ? demo.replace('  Each spring', '  // Previous private note\n  Each spring') : demo
    const afterSource = commentOnly ? beforeSource.replace('Previous private note', 'Updated private note')
      : beforeSource.replace('under blooming sakura trees', 'beneath the blooming trees')
    const templatePath = '/workspace/template.typ'
    const template = await readFile(resolve(theme, 'template.typ'), 'utf8')
    const files = { [mainFilePath]: afterSource, [templatePath]: template }
    const workspace = createWorkspaceState({ rootPath: '/workspace', mainFilePath, files })
    const client = createTinymistSidecarClient({ command: sidecarCommand, args: ['--serve'], cwd: repoRootPath })
    try {
      const result = await loadWorkspaceHistoryVisualDiff({ provider: client, workspace, filePath: mainFilePath,
        version: { entry: { id: 'card-edit', createdAt: 2, updatedAt: 2, sourceRevision: 2,
          mainFilePath, contentHash: 'e'.repeat(64), changes: [{ path: mainFilePath, kind: 'modified', addedLines: 1, removedLines: 1 }] },
          previousFiles: { ...files, [mainFilePath]: beforeSource }, files } })
      if (commentOnly) {
        expect(result).toEqual({ status: 'unavailable', reason: 'no-visible-changes' })
        return
      }
      expect(result.status).toBe('available')
      if (result.status !== 'available') return
      expect(result.diff.before.boxes.length).toBeGreaterThan(0)
      expect(result.diff.after.boxes.length).toBeGreaterThan(0)
      expect([...new Set(result.diff.before.boxes.map((box) => box.pageIndex))]).toEqual([3])
      expect([...new Set(result.diff.after.boxes.map((box) => box.pageIndex))]).toEqual([3])
    } finally { client.dispose() }
  }, 60_000)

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

  test('maps one changed argument line instead of its coarse call node', async () => {
    const beforeSource = [
      '#set page(width: 360pt, height: 220pt, margin: 20pt)',
      '#let cover(title: [], subtitle: [], author: []) = align(center)[',
      '  #text(size: 20pt, weight: "bold")[#title]',
      '  #linebreak()',
      '  #subtitle',
      '  #linebreak()',
      '  #author',
      ']',
      '#cover(',
      '  title: [Touying],',
      '  subtitle: [Presentations as Source Code],',
      '  author: [A practical technical overview],',
      ')'
    ].join('\n')
    const afterSource = beforeSource.replace(
      'A practical technical overview',
      'A practical source-first walkthrough'
    )
    const beforeWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: beforeSource }
    })
    const afterWorkspace = createWorkspaceState({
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
        workspace: afterWorkspace,
        version: {
          entry: {
            id: '4-dddddddddddd',
            createdAt: 4,
            updatedAt: 4,
            sourceRevision: 4,
            mainFilePath,
            contentHash: 'd'.repeat(64),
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
      const expectedBeforeBoxes = await client.renderedSelectionBoxesForSourceRanges({
        workspace: beforeWorkspace,
        ranges: [changedLineRange(beforeSource, '  author:')]
      })
      const expectedAfterBoxes = await client.renderedSelectionBoxesForSourceRanges({
        workspace: afterWorkspace,
        ranges: [changedLineRange(afterSource, '  author:')]
      })

      expect(result.status).toBe('available')
      if (result.status !== 'available') return
      expect(result.diff.before.boxes).toEqual(expectedBeforeBoxes.flat())
      expect(result.diff.after.boxes).toEqual(expectedAfterBoxes.flat())
      expect(result.diff.before.boxes).toHaveLength(1)
      expect(result.diff.after.boxes).toHaveLength(1)
    } finally {
      client.dispose()
    }
  }, 30_000)
})

function changedLineRange(source: string, prefix: string) {
  const startOffset = source.indexOf(prefix)
  const lineEnd = source.indexOf('\n', startOffset)
  return {
    filePath: mainFilePath,
    startOffset,
    endOffset: lineEnd < 0 ? source.length : lineEnd + 1
  }
}
