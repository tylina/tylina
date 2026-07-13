import {
  createSourceInsertionTarget,
  type SourceInsertionTarget
} from '../editor/source-insertion-target'

export type SymbolInsertionTarget = SourceInsertionTarget

export const createSymbolInsertionTarget = createSourceInsertionTarget
