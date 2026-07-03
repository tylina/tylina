import { describe, expect, test } from 'vitest'

import {
  applySourcePatchTransaction,
  createHistoryState,
  createWorkspaceState,
  redoHistoryTransaction,
  undoHistoryTransaction
} from './index'

describe('workspace history', () => {
  test('starts with empty undo and redo stacks', () => {
    const history = createHistoryState()

    expect(history).toEqual({
      undoStack: [],
      redoStack: []
    })
  })

  test('records source patch transactions against the shared workspace', () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': '= Title\n' }
    })

    const result = applySourcePatchTransaction({
      workspace,
      history: createHistoryState(),
      patch: {
        path: '/project/main.typ',
        before: '= Title\n',
        after: '= Changed\n'
      },
      viewState: { mode: 'document' }
    })

    expect(result.workspace.files['/project/main.typ']?.contents).toBe('= Changed\n')
    expect(result.workspace.sourceRevision).toBe(1)
    expect(result.history.undoStack).toHaveLength(1)
    expect(result.history.redoStack).toHaveLength(0)
    expect(result.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        path: '/project/main.typ',
        before: '= Title\n',
        after: '= Changed\n'
      },
      viewState: { mode: 'document' }
    })
  })

  test('undo restores source through a new source revision and moves transaction to redo', () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': '= Title\n' }
    })
    const applied = applySourcePatchTransaction({
      workspace,
      history: createHistoryState(),
      patch: {
        path: '/project/main.typ',
        before: '= Title\n',
        after: '= Changed\n'
      }
    })

    const undone = undoHistoryTransaction(applied)

    expect(undone.workspace.files['/project/main.typ']?.contents).toBe('= Title\n')
    expect(undone.workspace.sourceRevision).toBe(2)
    expect(undone.history.undoStack).toHaveLength(0)
    expect(undone.history.redoStack).toHaveLength(1)
  })

  test('redo reapplies source through a new source revision and moves transaction to undo', () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': '= Title\n' }
    })
    const applied = applySourcePatchTransaction({
      workspace,
      history: createHistoryState(),
      patch: {
        path: '/project/main.typ',
        before: '= Title\n',
        after: '= Changed\n'
      }
    })
    const undone = undoHistoryTransaction(applied)

    const redone = redoHistoryTransaction(undone)

    expect(redone.workspace.files['/project/main.typ']?.contents).toBe('= Changed\n')
    expect(redone.workspace.sourceRevision).toBe(3)
    expect(redone.history.undoStack).toHaveLength(1)
    expect(redone.history.redoStack).toHaveLength(0)
  })
})
