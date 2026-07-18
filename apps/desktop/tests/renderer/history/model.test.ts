// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import { EditorSourceRuntime } from '../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import {
  applySelectedSourceRange,
  createInitialEditorStateFromWorkspace,
  createSourceRangeForSelection
} from '../../../src/renderer/src/editor/state'
import {
  createWorkspaceHistoryDiffLines,
  createWorkspaceHistoryRecordRequest,
  createWorkspaceHistoryRestorePlan,
  isWorkspaceHistoryAvailable,
  clearWorkspaceHistoryRestoreFeedback
} from '../../../src/renderer/src/history/model'

describe('workspace history renderer model', () => {
  test('disables Version History for read-only workspaces', () => {
    expect(isWorkspaceHistoryAvailable({
      hasWorkspaceHistoryApi: true,
      hasLoadedWorkspaceSession: true,
      isBrowsingWorkspaceWithoutMain: false,
      isCurrentWorkspaceReadOnly: true
    })).toBe(false)
    expect(isWorkspaceHistoryAvailable({
      hasWorkspaceHistoryApi: true,
      hasLoadedWorkspaceSession: true,
      isBrowsingWorkspaceWithoutMain: false,
      isCurrentWorkspaceReadOnly: false
    })).toBe(true)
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

  test('rejects a version with a different file set', () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': '= Current\n' }
    })
    const runtime = new EditorSourceRuntime({ workspace })
    try {
      expect(createWorkspaceHistoryRestorePlan({
        snapshot: runtime.repository.getSnapshot(),
        version: {
          entry: {
            id: '1-aaaaaaaaaaaa', createdAt: 1, updatedAt: 1, sourceRevision: 0,
            mainFilePath: workspace.mainFilePath, contentHash: 'a', changes: []
          },
          files: {
            '/workspace/main.typ': '= Previous\n',
            '/workspace/removed.typ': 'Removed\n'
          },
          previousFiles: null
        }
      })).toEqual({ status: 'incompatible' })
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

  test('serializes only canonical text files into a record request', () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': '= Main\n',
        '/workspace/data.csv': 'x,y\n'
      }
    })
    expect(createWorkspaceHistoryRecordRequest(workspace)).toEqual({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      sourceRevision: 0,
      files: {
        '/workspace/main.typ': '= Main\n',
        '/workspace/data.csv': 'x,y\n'
      }
    })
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
