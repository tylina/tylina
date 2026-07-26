import type { SourceSelection } from '../editor/state'
import type { SourceEditorInsertionRequest } from '../source-editor/model'
import type { useVisualSourceTools } from './visual-source-tools'

type VisualSourceTools = ReturnType<typeof useVisualSourceTools>

export function getVisualSourceToolInsertionRequest(
  tools: VisualSourceTools
): SourceEditorInsertionRequest | null {
  return tools.fontPreamble.sourceInsertionRequest ??
    tools.documentSetup.sourceInsertionRequest ??
    tools.packagePrefix.sourceInsertionRequest ??
    tools.theorem.sourceInsertionRequest ??
    tools.mermaid.sourceInsertionRequest ??
    tools.table.sourceInsertionRequest ??
    tools.math.sourceInsertionRequest ??
    tools.quiver.sourceInsertionRequest
}

export function acknowledgeVisualSourceToolInsertion(
  tools: VisualSourceTools,
  request: SourceEditorInsertionRequest
): boolean {
  switch (request.owner) {
    case 'quiver':
      tools.quiver.acknowledgeSourceInsertion(request.id)
      return true
    case 'math-editor':
      tools.math.acknowledgeSourceInsertion(request.id)
      return true
    case 'table-editor':
      tools.table.acknowledgeSourceInsertion(request.id)
      return true
    case 'mermaid-editor':
      tools.mermaid.acknowledgeSourceInsertion(request.id)
      return true
    case 'document-setup':
      tools.documentSetup.acknowledgeSourceInsertion(request.id)
      return true
    case 'font-preamble':
      tools.fontPreamble.acknowledgeSourceInsertion(request.id)
      return true
    case 'package-prefix':
      tools.packagePrefix.acknowledgeSourceInsertion(request.id)
      return true
    case 'theorem-insertion':
      tools.theorem.acknowledgeSourceInsertion(request.id)
      return true
    default:
      return false
  }
}

export function recordVisualSourceToolSelection(
  tools: VisualSourceTools,
  filePath: string,
  selection: SourceSelection
): void {
  tools.quiver.recordSourceSelection(filePath, selection)
  tools.math.recordSourceSelection(filePath, selection)
  tools.table.recordSourceSelection(filePath, selection)
  tools.mermaid.recordSourceSelection(filePath, selection)
  tools.fontPreamble.recordSourceSelection(filePath, selection)
  tools.documentSetup.recordSourceSelection(filePath, selection)
  tools.packagePrefix.recordSourceSelection(filePath, selection)
  tools.theorem.recordSourceSelection(filePath, selection)
}
