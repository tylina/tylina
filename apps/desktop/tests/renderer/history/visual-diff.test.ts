import { describe, expect, test, vi } from 'vitest'
import {
  createWorkspaceState,
  type DocumentNode,
  type WorkspaceState
} from '@tylina/document-intelligence'

import {
  createWorkspaceHistoryPreviewWorkspace,
  localizeRenderedSelectionBoxes,
  loadWorkspaceHistoryVisualDiff
} from '../../../../../packages/editor/src/history/visual-diff'
import {
  createVisibleVisualDiffPageIndices
} from '../../../../../packages/editor/src/history/visual-diff-ui'

describe('Workspace History rendered visual diff', () => {
  test('uses provider-mapped changed pages until the user expands all pages', () => {
    const page = (pageIndex: number) => ({
      pageIndex,
      pageSize: { width: 320, height: 220 },
      pageOffset: { x: 0, y: pageIndex * 220 },
      svg: `<svg data-page="${pageIndex}" />`
    })
    const diff = {
      before: {
        pages: [page(0), page(1), page(2)],
        boxes: [{
          pageIndex: 1,
          x: 10,
          y: 20,
          width: 80,
          height: 10
        }],
        absent: false
      },
      after: {
        pages: [page(0), page(1), page(2)],
        boxes: [{
          pageIndex: 2,
          x: 10,
          y: 20,
          width: 80,
          height: 10
        }],
        absent: false
      }
    }

    expect([...createVisibleVisualDiffPageIndices(diff, false)])
      .toEqual([1, 2])
    expect([...createVisibleVisualDiffPageIndices(diff, true)])
      .toEqual([0, 1, 2])
  })

  test('rejects selection boxes when either range anchor is unavailable', () => {
    expect(localizeRenderedSelectionBoxes({
      boxes: [{
        pageIndex: 0,
        x: 10,
        y: 20,
        width: 80,
        height: 10
      }],
      startPositions: [{
        pageIndex: 0,
        x: 10,
        y: 20,
        height: 10,
        kind: 'text'
      }],
      endPositions: []
    })).toEqual([])
  })

  test('rejects provenance boxes that cannot localize to source anchors', () => {
    expect(localizeRenderedSelectionBoxes({
      boxes: [{
        pageIndex: 0,
        x: 10,
        y: 20,
        width: 80,
        height: 10
      }, {
        pageIndex: 1,
        x: 10,
        y: 120,
        width: 80,
        height: 10
      }],
      startPositions: [{
        pageIndex: 0,
        x: 10,
        y: 80,
        height: 10,
        kind: 'text'
      }],
      endPositions: [{
        pageIndex: 0,
        x: 10,
        y: 80,
        height: 10,
        kind: 'text'
      }]
    })).toEqual([])
  })

  test('keeps only boxes between provider-confirmed range anchors', () => {
    expect(localizeRenderedSelectionBoxes({
      boxes: [{
        pageIndex: 0,
        x: 10,
        y: 20,
        width: 80,
        height: 10
      }, {
        pageIndex: 0,
        x: 10,
        y: 80,
        width: 80,
        height: 10
      }, {
        pageIndex: 0,
        x: 10,
        y: 100,
        width: 80,
        height: 10
      }, {
        pageIndex: 1,
        x: 10,
        y: 80,
        width: 80,
        height: 10
      }],
      startPositions: [{
        pageIndex: 0,
        x: 10,
        y: 78,
        height: 10,
        kind: 'text'
      }],
      endPositions: [{
        pageIndex: 0,
        x: 50,
        y: 98,
        height: 10,
        kind: 'text'
      }]
    })).toEqual([{
      pageIndex: 0,
      x: 10,
      y: 80,
      width: 80,
      height: 10
    }, {
      pageIndex: 0,
      x: 10,
      y: 100,
      width: 80,
      height: 10
    }])
  })

  test('uses the local boundary on each page for a spanning range', () => {
    expect(localizeRenderedSelectionBoxes({
      boxes: [{
        pageIndex: 0,
        x: 10,
        y: 40,
        width: 80,
        height: 10
      }, {
        pageIndex: 0,
        x: 10,
        y: 210,
        width: 80,
        height: 10
      }, {
        pageIndex: 1,
        x: 10,
        y: 40,
        width: 80,
        height: 10
      }, {
        pageIndex: 1,
        x: 10,
        y: 210,
        width: 80,
        height: 10
      }],
      startPositions: [{
        pageIndex: 0,
        x: 10,
        y: 200,
        height: 10,
        kind: 'text'
      }],
      endPositions: [{
        pageIndex: 1,
        x: 10,
        y: 50,
        height: 10,
        kind: 'text'
      }]
    })).toEqual([{
      pageIndex: 0,
      x: 10,
      y: 210,
      width: 80,
      height: 10
    }, {
      pageIndex: 1,
      x: 10,
      y: 40,
      width: 80,
      height: 10
    }])
  })

  test('creates an isolated historical workspace without changing canonical state', () => {
    const baseWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      rootAccess: 'filesystem',
      diskRevision: 'disk-1',
      filePaths: ['/workspace/main.typ', '/workspace/image.png'],
      files: { '/workspace/main.typ': '= Current\n' },
      resources: {
        '/workspace/image.png': {
          path: '/workspace/image.png',
          kind: 'image'
        }
      }
    })
    const historical = createWorkspaceHistoryPreviewWorkspace({
      baseWorkspace,
      files: {
        '/workspace/main.typ': '= Historical\n',
        '/workspace/chapter.typ': 'Old chapter\n'
      },
      preferredMainFilePath: '/workspace/main.typ',
      selectedFilePath: '/workspace/chapter.typ',
      sourceRevision: 7
    })

    expect(historical).toMatchObject({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      rootAccess: 'filesystem',
      diskRevision: 'disk-1',
      sourceRevision: 7,
      files: {
        '/workspace/main.typ': { contents: '= Historical\n' },
        '/workspace/chapter.typ': { contents: 'Old chapter\n' }
      },
      resources: {
        '/workspace/image.png': { kind: 'image' }
      }
    })
    expect(baseWorkspace.files['/workspace/main.typ']?.contents).toBe('= Current\n')
    expect(baseWorkspace.files['/workspace/chapter.typ']).toBeUndefined()
  })

  test('does not compile a source-only change with no provider-confirmed visible ranges', async () => {
    const path = '/workspace/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: path,
      files: { [path]: '#set text(size: 12pt)\n' }
    })
    const compileToSvgPages = vi.fn()
    const result = await loadWorkspaceHistoryVisualDiff({
      provider: {
        compileToSvgPages,
        documentNodes: vi.fn().mockResolvedValue([]),
        renderedSelectionBoxesForSourceRanges: vi.fn()
      },
      workspace,
      version: {
        entry: {
          id: '1-aaaaaaaaaaaa',
          createdAt: 1,
          updatedAt: 1,
          sourceRevision: 1,
          mainFilePath: path,
          contentHash: 'a'.repeat(64),
          changes: [{
            path,
            kind: 'modified',
            addedLines: 1,
            removedLines: 1
          }]
        },
        previousFiles: { [path]: '#set text(size: 10pt)\n' },
        files: { [path]: '#set text(size: 12pt)\n' }
      },
      filePath: path
    })

    expect(result).toEqual({
      status: 'unavailable',
      reason: 'no-visible-changes'
    })
    expect(compileToSvgPages).not.toHaveBeenCalled()
  })

  test('renders a deleted file as absent instead of compiling another Typst file', async () => {
    const path = '/workspace/main.typ'
    const otherPath = '/workspace/other.typ'
    const beforeSource = '= Deleted document\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: otherPath,
      files: { [otherPath]: '= Current other document\n' }
    })
    const compileToSvgPages = vi.fn(async (
      { workspace: historical }: { workspace: WorkspaceState }
    ) => [{
      pageIndex: 0,
      pageSize: { width: 320, height: 220 },
      pageOffset: { x: 0, y: 0 },
      svg:
        '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220">' +
        `<text>${historical.mainFilePath}</text></svg>`
    }])
    const result = await loadWorkspaceHistoryVisualDiff({
      provider: {
        compileToSvgPages,
        documentNodes: vi.fn(async ({ workspace: historical, filePath }) => {
          const source = historical.files[filePath]?.contents
          return source ? [createDocumentNode(source, filePath)] : []
        }),
        renderedSelectionBoxesForSourceRanges: vi.fn(async () => [[{
          pageIndex: 0,
          x: 20,
          y: 30,
          width: 120,
          height: 20
        }]])
      },
      workspace,
      version: {
        entry: {
          id: '2-bbbbbbbbbbbb',
          createdAt: 2,
          updatedAt: 2,
          sourceRevision: 2,
          mainFilePath: path,
          contentHash: 'b'.repeat(64),
          changes: [{
            path,
            kind: 'deleted',
            addedLines: 0,
            removedLines: 1
          }]
        },
        previousFiles: {
          [path]: beforeSource,
          [otherPath]: '= Historical other document\n'
        },
        files: { [otherPath]: '= Historical other document\n' }
      },
      filePath: path
    })

    expect(result.status).toBe('available')
    if (result.status !== 'available') return
    expect(result.diff.before).toMatchObject({
      absent: false,
      boxes: [{ pageIndex: 0 }]
    })
    expect(result.diff.after).toEqual({
      absent: true,
      boxes: [],
      pages: []
    })
    expect(compileToSvgPages).toHaveBeenCalledOnce()
    expect(compileToSvgPages.mock.calls[0]?.[0].workspace.mainFilePath).toBe(path)
  })
})

function createDocumentNode(source: string, filePath: string): DocumentNode {
  return {
    id: `paragraph:${source.length}`,
    sourceRevision: 0,
    moveScope: 'root',
    kind: 'paragraph',
    preview: source.trim(),
    range: {
      filePath,
      start: { path: filePath, offset: 0, line: 0, column: 0 },
      end: {
        path: filePath,
        offset: source.length,
        line: source.split('\n').length - 1,
        column: 0
      }
    },
    movable: true,
    duplicable: true,
    insertableBelow: true,
    children: []
  }
}
