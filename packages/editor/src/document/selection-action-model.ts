import type { DocumentContext } from '@tylina/document-intelligence'

import type {
  SelectedVisualStructure,
  SelectionFormatCommand
} from './selection-toolbar'

const INLINE_FORMAT_COMMANDS = [
  'toggleStrong',
  'toggleEmphasis',
  'toggleUnderline',
  'toggleRaw',
  'toggleStrikethrough',
  'toggleHighlight'
] as const satisfies readonly SelectionFormatCommand[]

export interface DocumentSelectionActionModel {
  contextKind: DocumentContext['kind'] | 'unknown'
  showBlockType: boolean
  formatCommands: readonly SelectionFormatCommand[]
  showTextColor: boolean
  visualTool: SelectedVisualStructure['kind'] | null
}

export function createDocumentSelectionActionModel({
  context,
  selectedVisualStructure,
  hasTextColorAction
}: {
  context: DocumentContext | null
  selectedVisualStructure: SelectedVisualStructure | null
  hasTextColorAction: boolean
}): DocumentSelectionActionModel {
  const contextKind = context?.kind ?? 'unknown'
  const wholeVisualStructure = Boolean(
    selectedVisualStructure &&
    (selectedVisualStructure.kind === 'mermaid' || selectedVisualStructure.wholeSelection)
  )
  const supportsMarkupActions = Boolean(
    context &&
    context.kind !== 'raw' &&
    context.kind !== 'math' &&
    context.kind !== 'mixed' &&
    !wholeVisualStructure
  )

  return {
    contextKind,
    showBlockType: supportsMarkupActions,
    formatCommands: supportsMarkupActions ? INLINE_FORMAT_COMMANDS : [],
    showTextColor: supportsMarkupActions && hasTextColorAction,
    visualTool: selectedVisualStructure?.kind ?? null
  }
}
