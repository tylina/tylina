import type { SourceRange } from '@tylina/document-intelligence'

import { isSameSourceRange } from '../editor/source-range'
import type { SelectedVisualStructure } from './selection-toolbar'

interface TableInspection {
  range?: SourceRange | null
  model: {
    columns: number
    rows: readonly unknown[]
  }
}

interface MermaidInspection {
  range?: SourceRange | null
}

export function createSelectedVisualStructure({
  selectedSourceRange,
  table,
  mermaid
}: {
  selectedSourceRange: SourceRange | null
  table: TableInspection | null
  mermaid: MermaidInspection | null
}): SelectedVisualStructure | null {
  if (table) {
    return {
      kind: 'table',
      tableColumns: table.model.columns,
      tableRows: table.model.rows.length,
      wholeSelection: isSameSourceRange(selectedSourceRange, table.range ?? null)
    }
  }
  return mermaid
    ? {
        kind: 'mermaid',
        wholeSelection: isSameSourceRange(selectedSourceRange, mermaid.range ?? null)
      }
    : null
}
