import { describe, expect, test } from 'vitest'

import type { SourceRange } from './index'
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

  test('merges consecutive source patch transactions with the same history group', () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': 'abc\n' }
    })
    const first = applySourcePatchTransaction({
      workspace,
      history: createHistoryState(),
      patch: {
        path: '/project/main.typ',
        before: 'abc\n',
        after: 'aXbc\n'
      },
      historyGroup: 'document-text-input',
      viewState: {
        mode: 'document',
        selectedSourceRange: sourceRange('/project/main.typ', 2)
      }
    })

    const second = applySourcePatchTransaction({
      workspace: first.workspace,
      history: first.history,
      patch: {
        path: '/project/main.typ',
        before: 'aXbc\n',
        after: 'aXYbc\n'
      },
      historyGroup: 'document-text-input',
      viewState: {
        mode: 'document',
        selectedSourceRange: sourceRange('/project/main.typ', 3)
      }
    })

    expect(second.workspace.files['/project/main.typ']?.contents).toBe('aXYbc\n')
    expect(second.workspace.sourceRevision).toBe(2)
    expect(second.history.undoStack).toHaveLength(1)
    expect(second.history.redoStack).toHaveLength(0)
    expect(second.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      historyGroup: 'document-text-input',
      patch: {
        path: '/project/main.typ',
        before: 'abc\n',
        after: 'aXYbc\n'
      },
      viewState: {
        mode: 'document',
        selectedSourceRange: sourceRange('/project/main.typ', 3)
      }
    })

    const undone = undoHistoryTransaction(second)

    expect(undone.workspace.files['/project/main.typ']?.contents).toBe('abc\n')
    expect(undone.history.redoStack).toHaveLength(1)
  })

  test('does not merge source patch transactions from different history groups', () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': 'abc\n' }
    })
    const first = applySourcePatchTransaction({
      workspace,
      history: createHistoryState(),
      patch: {
        path: '/project/main.typ',
        before: 'abc\n',
        after: 'aXbc\n'
      },
      historyGroup: 'document-text-input'
    })

    const second = applySourcePatchTransaction({
      workspace: first.workspace,
      history: first.history,
      patch: {
        path: '/project/main.typ',
        before: 'aXbc\n',
        after: 'aX\nbc\n'
      }
    })

    expect(second.history.undoStack).toHaveLength(2)
    expect(second.history.undoStack[0]).toMatchObject({
      historyGroup: 'document-text-input'
    })
    expect(second.history.undoStack[1]).not.toHaveProperty('historyGroup')
  })

  test('does not merge same-group source patches after the caret moves elsewhere', () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': 'abc\n' }
    })
    const first = applySourcePatchTransaction({
      workspace,
      history: createHistoryState(),
      patch: {
        path: '/project/main.typ',
        before: 'abc\n',
        after: 'aXbc\n'
      },
      historyGroup: 'document-text-input',
      viewState: {
        mode: 'document',
        selectedSourceRange: sourceRange('/project/main.typ', 2)
      }
    })

    const second = applySourcePatchTransaction({
      workspace: first.workspace,
      history: first.history,
      patch: {
        path: '/project/main.typ',
        before: 'aXbc\n',
        after: 'YaXbc\n'
      },
      historyGroup: 'document-text-input',
      viewState: {
        mode: 'document',
        selectedSourceRange: sourceRange('/project/main.typ', 1)
      }
    })

    expect(second.history.undoStack).toHaveLength(2)
    expect(second.history.undoStack[0]).toMatchObject({
      historyGroup: 'document-text-input',
      patch: { before: 'abc\n', after: 'aXbc\n' }
    })
    expect(second.history.undoStack[1]).toMatchObject({
      historyGroup: 'document-text-input',
      patch: { before: 'aXbc\n', after: 'YaXbc\n' }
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

function sourceRange(path: string, offset: number): SourceRange {
  const position = { path, offset, line: 0, column: offset }

  return {
    filePath: path,
    start: position,
    end: position
  }
}
