import { describe, expect, test } from 'vitest'

import {
  createTableEditorHistory,
  reduceTableEditorHistory
} from '../../../../../packages/editor/src/table-editor/history'
import type { TableEditorModel } from '@tylina/document-intelligence'

describe('Table editor draft history', () => {
  test('undoes and redoes structural edits as individual steps', () => {
    const initial = createModel()
    const edited = reduceTableEditorHistory(
      createTableEditorHistory(initial),
      {
        type: 'edit',
        timestamp: 10,
        update: (model) => ({
          ...model,
          rows: [...model.rows, ['', '']]
        })
      }
    )

    const undone = reduceTableEditorHistory(edited, { type: 'undo' })
    expect(undone.present).toEqual(initial)
    expect(undone.future).toHaveLength(1)

    const redone = reduceTableEditorHistory(undone, { type: 'redo' })
    expect(redone.present.rows).toHaveLength(3)
    expect(redone.past).toHaveLength(1)
  })

  test('coalesces uninterrupted typing in one cell into one undo step', () => {
    const initial = createModel()
    const first = editCell(
      createTableEditorHistory(initial),
      'A',
      100
    )
    const second = editCell(first, 'AB', 500)

    expect(second.past).toHaveLength(1)
    expect(reduceTableEditorHistory(second, { type: 'undo' }).present)
      .toEqual(initial)
  })

  test('starts a new typing step after a pause or a different field', () => {
    const initial = createModel()
    const first = editCell(
      createTableEditorHistory(initial),
      'A',
      100
    )
    const afterPause = editCell(first, 'AB', 1_000)
    const differentCell = reduceTableEditorHistory(afterPause, {
      type: 'edit',
      groupKey: 'cell:0:1',
      timestamp: 1_100,
      update: (model) => ({
        ...model,
        rows: model.rows.map((row, rowIndex) =>
          rowIndex === 0 ? [row[0], 'B'] : row
        )
      })
    })

    expect(afterPause.past).toHaveLength(2)
    expect(differentCell.past).toHaveLength(3)
    expect(reduceTableEditorHistory(afterPause, { type: 'undo' }).present.rows[0][0])
      .toBe('A')
  })

  test('clears redo after a divergent edit and reset clears both stacks', () => {
    const initial = createModel()
    const edited = editCell(
      createTableEditorHistory(initial),
      'A',
      100
    )
    const undone = reduceTableEditorHistory(edited, { type: 'undo' })
    const divergent = reduceTableEditorHistory(undone, {
      type: 'edit',
      timestamp: 200,
      update: (model) => ({ ...model, preset: 'striped' })
    })

    expect(divergent.future).toEqual([])
    expect(reduceTableEditorHistory(divergent, {
      type: 'reset',
      model: initial
    })).toEqual(createTableEditorHistory(initial))
  })

  test('does not create history for a semantic no-op', () => {
    const initial = createModel()
    const state = reduceTableEditorHistory(
      createTableEditorHistory(initial),
      {
        type: 'edit',
        timestamp: 100,
        update: (model) => ({
          ...model,
          rows: model.rows.map((row) => [...row]),
          spans: []
        })
      }
    )

    expect(state.past).toEqual([])
    expect(state.present).toBe(initial)
  })
})

function editCell(
  state: ReturnType<typeof createTableEditorHistory>,
  value: string,
  timestamp: number
): ReturnType<typeof createTableEditorHistory> {
  return reduceTableEditorHistory(state, {
    type: 'edit',
    groupKey: 'cell:0:0',
    timestamp,
    update: (model) => ({
      ...model,
      rows: model.rows.map((row, rowIndex) =>
        rowIndex === 0 ? [value, row[1]] : row
      )
    })
  })
}

function createModel(): TableEditorModel {
  return {
    columns: 2,
    rows: [['', ''], ['', '']],
    spans: [],
    headerRows: 0,
    preset: 'plain',
    figure: false,
    caption: ''
  }
}
