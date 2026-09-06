// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import {
  applySelectedSourceRange,
  createInitialEditorStateFromWorkspace,
  createSourceRangeForSelection
} from '../../../../../packages/editor/src/editor/state'
import {
  createWorkspaceHistoryDiffLines,
  createWorkspaceHistoryRecordRequest,
  createWorkspaceHistoryRestorePlan,
  isWorkspaceHistoryAvailable,
  clearWorkspaceHistoryRestoreFeedback
} from '../../../../../packages/editor/src/history/model'
import { WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES } from '@tylina/editor-host/workspace-history'

describe('workspace history renderer model', () => {
  test('offers Version History for every loaded workspace with a main file', () => {
    expect(isWorkspaceHistoryAvailable({
      hasWorkspaceHistoryApi: true,
      hasLoadedWorkspaceSession: true,
      isBrowsingWorkspaceWithoutMain: false
    })).toBe(true)
    expect(isWorkspaceHistoryAvailable({
      hasWorkspaceHistoryApi: true,
      hasLoadedWorkspaceSession: true,
      isBrowsingWorkspaceWithoutMain: true
    })).toBe(false)
  })

  test('does not send an oversized text snapshot across IPC', () => {
    const contents = 'x'.repeat(WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES + 1)
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': contents }
    })
    expect(createWorkspaceHistoryRecordRequest(workspace)).toBeNull()
  })

  test('restores through one atomic command that Monaco can undo across files', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': '= Current\n',
        '/workspace/chapter.typ': 'Current chapter\n'
      }
    })
    const runtime = new EditorSourceRuntime({ workspace })
    const version = {
      entry: {
        id: '1-aaaaaaaaaaaa',
        createdAt: 1,
        updatedAt: 1,
        sourceRevision: 0,
        mainFilePath: workspace.mainFilePath,
        contentHash: 'a',
        changes: []
      },
      files: {
        '/workspace/main.typ': '= Previous\n',
        '/workspace/chapter.typ': 'Current chapter\n'
      },
      previousFiles: null
    }

    try {
      const plan = createWorkspaceHistoryRestorePlan({
        snapshot: runtime.repository.getSnapshot(),
        version
      })
      expect(plan).toMatchObject({
        status: 'ready',
        command: {
          code: 'tylina.workspaceHistory.restore',
          files: [{
            filePath: '/workspace/main.typ',
            fileVersion: 0,
            edits: [{ start: 0, end: '= Current\n'.length, insert: '= Previous\n' }]
          }]
        }
      })
      if (plan.status !== 'ready') throw new Error('expected a restore command')
      expect(runtime.repository.applyWorkspaceTextEdit(plan.command).status).toBe('applied')
      expect(runtime.repository.getModel('/workspace/main.typ').getValue()).toBe('= Previous\n')

      await expect(runtime.repository.undo('/workspace/main.typ')).resolves.toMatchObject({
        status: 'applied'
      })
      expect(runtime.repository.getModel('/workspace/main.typ').getValue()).toBe('= Current\n')
    } finally {
      runtime.dispose()
    }
  })

  test('restores a different text file set and keeps the whole restore undoable', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': '= Current\n',
        '/workspace/current.typ': 'Current file\n'
      }
    })
    const runtime = new EditorSourceRuntime({ workspace })
    try {
      const plan = createWorkspaceHistoryRestorePlan({
        snapshot: runtime.repository.getSnapshot(),
        version: {
          entry: {
            id: '1-aaaaaaaaaaaa', createdAt: 1, updatedAt: 1, sourceRevision: 0,
            mainFilePath: workspace.mainFilePath, contentHash: 'a', changes: []
          },
          files: {
            '/workspace/main.typ': '= Previous\n',
            '/workspace/previous.typ': 'Previous file\n'
          },
          previousFiles: null
        }
      })
      expect(plan).toMatchObject({
        status: 'ready',
        command: {
          createFiles: [{ filePath: '/workspace/previous.typ', contents: 'Previous file\n' }],
          deleteFiles: [{ filePath: '/workspace/current.typ', fileVersion: 0 }]
        }
      })
      if (plan.status !== 'ready') throw new Error('expected a restore command')

      expect(runtime.repository.applyWorkspaceTextEdit(plan.command).status).toBe('applied')
      expect([...runtime.repository.getSnapshot().files.keys()].sort()).toEqual([
        '/workspace/main.typ',
        '/workspace/previous.typ'
      ])

      await expect(runtime.repository.undo('/workspace/main.typ')).resolves.toMatchObject({
        status: 'applied'
      })
      expect([...runtime.repository.getSnapshot().files.keys()].sort()).toEqual([
        '/workspace/current.typ',
        '/workspace/main.typ'
      ])
      expect(runtime.repository.getSnapshot().files.get('/workspace/main.typ')?.text.getText())
        .toBe('= Current\n')

      await expect(runtime.repository.redo('/workspace/main.typ')).resolves.toMatchObject({
        status: 'applied'
      })
      expect([...runtime.repository.getSnapshot().files.keys()].sort()).toEqual([
        '/workspace/main.typ',
        '/workspace/previous.typ'
      ])
    } finally {
      runtime.dispose()
    }
  })

  test('uses the recorded main file when restoring removes the current main', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/current.typ',
      files: { '/workspace/current.typ': '= Current\n' }
    })
    const runtime = new EditorSourceRuntime({ workspace })
    try {
      const plan = createWorkspaceHistoryRestorePlan({
        snapshot: runtime.repository.getSnapshot(),
        version: {
          entry: {
            id: '1-bbbbbbbbbbbb', createdAt: 1, updatedAt: 1, sourceRevision: 0,
            mainFilePath: '/workspace/previous.typ', contentHash: 'b', changes: []
          },
          files: { '/workspace/previous.typ': '= Previous\n' },
          previousFiles: null
        }
      })
      expect(plan).toMatchObject({
        status: 'ready',
        command: { mainFilePath: '/workspace/previous.typ' }
      })
      if (plan.status !== 'ready') throw new Error('expected a restore command')
      expect(runtime.repository.applyWorkspaceTextEdit(plan.command).status).toBe('applied')
      expect(runtime.repository.getSnapshot().mainFilePath).toBe('/workspace/previous.typ')

      await runtime.repository.undo('/workspace/previous.typ')
      expect(runtime.repository.getSnapshot().mainFilePath).toBe('/workspace/current.typ')
      await runtime.repository.redo('/workspace/current.typ')
      expect(runtime.repository.getSnapshot().mainFilePath).toBe('/workspace/previous.typ')
    } finally {
      runtime.dispose()
    }
  })

  test('builds an exact bounded line preview around the changed block', () => {
    expect(createWorkspaceHistoryDiffLines(
      'Before\nOld\nAfter\n',
      'Before\nNew\nExtra\nAfter\n'
    )).toEqual([
      { kind: 'context', text: 'Before', previousLine: 1, currentLine: 1 },
      { kind: 'removed', text: 'Old', previousLine: 2, currentLine: null },
      { kind: 'added', text: 'New', previousLine: null, currentLine: 2 },
      { kind: 'added', text: 'Extra', previousLine: null, currentLine: 3 },
      { kind: 'context', text: 'After', previousLine: 3, currentLine: 4 }
    ])
  })

  test('can expand a source diff to the complete file', () => {
    const previous = Array.from(
      { length: 12 },
      (_, index) => `Previous ${index + 1}`
    ).join('\n')
    const current = previous.replace('Previous 7', 'Current 7')
    const lines = createWorkspaceHistoryDiffLines(previous, current, {
      fullFile: true
    })

    expect(lines[0]).toEqual({
      kind: 'context',
      text: 'Previous 1',
      previousLine: 1,
      currentLine: 1
    })
    expect(lines).toContainEqual({
      kind: 'removed',
      text: 'Previous 7',
      previousLine: 7,
      currentLine: null
    })
    expect(lines).toContainEqual({
      kind: 'added',
      text: 'Current 7',
      previousLine: null,
      currentLine: 7
    })
    expect(lines.at(-1)).toEqual({
      kind: 'context',
      text: 'Previous 12',
      previousLine: 12,
      currentLine: 12,
      ending: 'none'
    })
  })

  test('serializes only canonical text files into a record request', () => {
    const diskOnlyPaths = Array.from(
      { length: 6_000 },
      (_, index) => `/workspace/assets/image-${index}.png`
    )
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      rootAccess: 'filesystem',
      filePaths: [
        '/workspace/main.typ',
        '/workspace/data.csv',
        ...diskOnlyPaths
      ],
      files: {
        '/workspace/main.typ': '= Main\n',
        '/workspace/data.csv': 'x,y\n'
      },
      resources: Object.fromEntries(diskOnlyPaths.map((path) => [
        path,
        { path, kind: 'image' as const }
      ]))
    })
    const request = createWorkspaceHistoryRecordRequest(workspace)
    expect(request).toEqual({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      sourceRevision: 0,
      files: {
        '/workspace/main.typ': '= Main\n',
        '/workspace/data.csv': 'x,y\n'
      }
    })
    expect(JSON.stringify(request)).not.toContain('/workspace/assets/')
  })

  test('clears stale Document feedback after a version restore', () => {
    const state = createInitialStateWithSelectedRange()
    const cleared = clearWorkspaceHistoryRestoreFeedback({
      ...state,
      selectionLadderStack: [state.selectedSourceRange!],
      selectedRenderedPositions: [{ pageIndex: 0, x: 1, y: 2, height: 4, kind: 'text' }],
      selectedRenderedSelectionBoxes: [{
        pageIndex: 0, x: 1, y: 2, width: 3, height: 4
      }]
    })

    expect(cleared.selectedSourceRange).toBeNull()
    expect(cleared.selectionLadderStack).toEqual([])
    expect(cleared.selectedRenderedPositions).toEqual([])
    expect(cleared.selectedRenderedSelectionBoxes).toEqual([])
  })
})

function createInitialStateWithSelectedRange() {
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': '= Main\n' }
  })
  const state = createInitialEditorStateFromWorkspace(workspace)
  return applySelectedSourceRange(
    state,
    createSourceRangeForSelection({
      source: '= Main\n',
      mainFilePath: '/workspace/main.typ',
      selection: { start: 0, end: 1 }
    })
  )
}
