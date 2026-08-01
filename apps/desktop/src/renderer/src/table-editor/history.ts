import type { TableEditorModel } from '@tylina/document-intelligence'

export const TABLE_EDITOR_HISTORY_LIMIT = 100
export const TABLE_EDITOR_HISTORY_GROUP_MS = 800

interface TableEditorHistoryGroup {
  key: string
  updatedAt: number
}

export interface TableEditorHistoryState {
  present: TableEditorModel
  past: TableEditorModel[]
  future: TableEditorModel[]
  group: TableEditorHistoryGroup | null
}

export type TableEditorHistoryAction =
  | { type: 'reset'; model: TableEditorModel }
  | {
    type: 'edit'
    update(model: TableEditorModel): TableEditorModel
    groupKey?: string
    timestamp: number
  }
  | { type: 'undo' }
  | { type: 'redo' }

export function createTableEditorHistory(
  model: TableEditorModel
): TableEditorHistoryState {
  return {
    present: model,
    past: [],
    future: [],
    group: null
  }
}

export function reduceTableEditorHistory(
  state: TableEditorHistoryState,
  action: TableEditorHistoryAction
): TableEditorHistoryState {
  if (action.type === 'reset') return createTableEditorHistory(action.model)
  if (action.type === 'undo') {
    const previous = state.past.at(-1)
    if (!previous) return { ...state, group: null }
    return {
      present: previous,
      past: state.past.slice(0, -1),
      future: appendSnapshot(state.future, state.present),
      group: null
    }
  }
  if (action.type === 'redo') {
    const next = state.future.at(-1)
    if (!next) return { ...state, group: null }
    return {
      present: next,
      past: appendSnapshot(state.past, state.present),
      future: state.future.slice(0, -1),
      group: null
    }
  }

  const next = action.update(state.present)
  if (tableEditorModelsEqual(next, state.present)) return state
  const continuesGroup = Boolean(
    action.groupKey &&
    state.group?.key === action.groupKey &&
    action.timestamp >= state.group.updatedAt &&
    action.timestamp - state.group.updatedAt <= TABLE_EDITOR_HISTORY_GROUP_MS
  )
  return {
    present: next,
    past: continuesGroup
      ? state.past
      : appendSnapshot(state.past, state.present),
    future: [],
    group: action.groupKey
      ? { key: action.groupKey, updatedAt: action.timestamp }
      : null
  }
}

function appendSnapshot(
  snapshots: TableEditorModel[],
  model: TableEditorModel
): TableEditorModel[] {
  return [...snapshots, model].slice(-TABLE_EDITOR_HISTORY_LIMIT)
}

function tableEditorModelsEqual(
  left: TableEditorModel,
  right: TableEditorModel
): boolean {
  if (
    left.columns !== right.columns ||
    left.headerRows !== right.headerRows ||
    left.preset !== right.preset ||
    left.figure !== right.figure ||
    left.caption !== right.caption ||
    left.rows.length !== right.rows.length
  ) {
    return false
  }
  for (let row = 0; row < left.rows.length; row += 1) {
    if (left.rows[row].length !== right.rows[row].length) return false
    for (let column = 0; column < left.rows[row].length; column += 1) {
      if (left.rows[row][column] !== right.rows[row][column]) return false
    }
  }
  const leftSpans = left.spans ?? []
  const rightSpans = right.spans ?? []
  const leftOrigins = left.columnTrackOrigins ?? []
  const rightOrigins = right.columnTrackOrigins ?? []
  if (
    leftOrigins.length !== rightOrigins.length ||
    leftOrigins.some((origin, index) => origin !== rightOrigins[index])
  ) return false
  if (leftSpans.length !== rightSpans.length) return false
  return leftSpans.every((span, index) => {
    const other = rightSpans[index]
    return span.row === other.row &&
      span.column === other.column &&
      span.rowspan === other.rowspan &&
      span.colspan === other.colspan
  })
}
