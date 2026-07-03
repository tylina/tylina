import { describe, expect, test } from 'vitest'

import {
  createRenderedHitForSnapshot,
  createWorkspaceState,
  recordSuccessfulRender,
  updateWorkspaceFile
} from './index'

describe('workspace state', () => {
  test('starts with a root, main file, source revision, and render generation', () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: {
        '/project/main.typ': '= Title\n'
      }
    })

    expect(workspace).toEqual({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: {
        '/project/main.typ': { path: '/project/main.typ', contents: '= Title\n' }
      },
      resources: {},
      sourceRevision: 0,
      renderGeneration: 0
    })
  })

  test('increments source revision when a file changes without advancing render generation', () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: {
        '/project/main.typ': '= Title\n'
      }
    })

    const nextWorkspace = updateWorkspaceFile(workspace, {
      path: '/project/main.typ',
      contents: '= Changed\n'
    })

    expect(nextWorkspace.sourceRevision).toBe(1)
    expect(nextWorkspace.renderGeneration).toBe(0)
    expect(nextWorkspace.files['/project/main.typ']?.contents).toBe('= Changed\n')
  })

  test('does not increment source revision when file contents are unchanged', () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: {
        '/project/main.typ': '= Title\n'
      }
    })

    const nextWorkspace = updateWorkspaceFile(workspace, {
      path: '/project/main.typ',
      contents: '= Title\n'
    })

    expect(nextWorkspace).toBe(workspace)
  })

  test('records successful renders as snapshots tied to the current source revision', () => {
    const workspace = updateWorkspaceFile(
      createWorkspaceState({
        rootPath: '/project',
        mainFilePath: '/project/main.typ',
        files: {
          '/project/main.typ': '= Title\n'
        }
      }),
      { path: '/project/main.typ', contents: '= Changed\n' }
    )

    const result = recordSuccessfulRender(workspace, {
      pages: [{ pageIndex: 0, pageSize: { width: 595, height: 842 }, pageOffset: { x: 0, y: 0 } }]
    })

    expect(result.workspace.renderGeneration).toBe(1)
    expect(result.snapshot).toEqual({
      renderGeneration: 1,
      sourceRevision: 1,
      pages: [{ pageIndex: 0, pageSize: { width: 595, height: 842 }, pageOffset: { x: 0, y: 0 } }]
    })
  })

  test('creates rendered hits from render snapshots without reading visible text', () => {
    const { snapshot } = recordSuccessfulRender(
      createWorkspaceState({
        rootPath: '/project',
        mainFilePath: '/project/main.typ',
        files: {
          '/project/main.typ': '= Title\n'
        }
      }),
      { pages: [{ pageIndex: 0, pageSize: { width: 595, height: 842 }, pageOffset: { x: 0, y: 0 } }] }
    )

    expect(
      createRenderedHitForSnapshot(snapshot, {
        pageIndex: 0,
        pagePoint: { x: 20, y: 40 }
      })
    ).toEqual({
      pageIndex: 0,
      pagePoint: { x: 20, y: 40 },
      pageSize: { width: 595, height: 842 },
      pageOffset: { x: 0, y: 0 },
      renderGeneration: 1,
      sourceRevision: 0
    })
  })
})
