import type { Dispatch, JSX, RefObject, SetStateAction } from 'react'
import type { MathConversionMode } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorToolsApi } from '../../../shared/editor-tools'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useQuiverController } from '../quiver/use-quiver-controller'
import { QuiverToolModal } from '../quiver/ui'
import { useMathEditorController } from '../math-editor/use-math-editor-controller'
import { MathEditorModal } from '../math-editor/ui'
import { useTableEditorController } from '../table-editor/use-table-editor-controller'
import { TableEditorModal } from '../table-editor/ui'
import { useMermaidEditorController } from '../mermaid-editor/use-mermaid-editor-controller'
import { MermaidEditorModal } from '../mermaid-editor/ui'
import { useChecklistEditorController } from '../checklist-editor/use-checklist-editor-controller'
import { ChecklistEditorModal } from '../checklist-editor/ui'
import { useDocumentSetupController } from '../document-setup/use-document-setup-controller'
import { DocumentSetupModal } from '../document-setup/ui'

export function useVisualSourceTools({
  showApi,
  documentIntelligence,
  mathConversionMode,
  editorState,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePrefixFocus
}: {
  showApi: EditorToolsApi | undefined
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  mathConversionMode: MathConversionMode
  editorState: EditorState
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePrefixFocus(): void
}) {
  const shared = {
    showApi,
    documentIntelligence,
    editorState,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePrefixFocus
  }
  const quiver = useQuiverController(shared)
  const math = useMathEditorController({ ...shared, mathConversionMode })
  const table = useTableEditorController(shared)
  const mermaid = useMermaidEditorController(shared)
  const checklist = useChecklistEditorController(shared)
  const documentSetup = useDocumentSetupController(shared)

  return {
    quiver,
    math,
    table,
    mermaid,
    checklist,
    documentSetup,
    documentFocusRequest:
      quiver.documentFocusRequest +
      math.documentFocusRequest +
      table.documentFocusRequest +
      mermaid.documentFocusRequest +
      checklist.documentFocusRequest +
      documentSetup.documentFocusRequest
  }
}

export function VisualSourceToolModals({
  tools
}: {
  tools: ReturnType<typeof useVisualSourceTools>
}): JSX.Element {
  const { quiver, math, table, mermaid, checklist, documentSetup } = tools
  return (
    <>
      <QuiverToolModal
        isOpen={quiver.isOpen}
        state={quiver.toolState}
        onClose={quiver.close}
        onPreview={quiver.preview}
        onInsert={quiver.insert}
        onBridgeError={quiver.reportBridgeError}
      />
      <MathEditorModal
        isOpen={math.isOpen}
        state={math.toolState}
        latex={math.latex}
        placement={math.placement}
        mathConversionMode={math.mathConversionMode}
        onLatexChange={math.setLatex}
        onPlacementChange={math.setPlacement}
        onClose={math.close}
        onInsert={math.insert}
      />
      <TableEditorModal
        isOpen={table.isOpen}
        model={table.model}
        inspectionState={table.inspectionState}
        state={table.toolState}
        onCellChange={table.updateCell}
        onAddRow={table.addRow}
        onRemoveRow={table.removeRow}
        onAddColumn={table.addColumn}
        onRemoveColumn={table.removeColumn}
        onHeaderChange={table.setHeader}
        onPresetChange={table.setPreset}
        onClose={table.close}
        onInsert={table.insert}
      />
      <MermaidEditorModal
        isOpen={mermaid.isOpen}
        source={mermaid.model.source}
        inspectionState={mermaid.inspectionState}
        state={mermaid.toolState}
        onSourceChange={mermaid.setSource}
        onClose={mermaid.close}
        onInsert={mermaid.insert}
      />
      <ChecklistEditorModal
        isOpen={checklist.isOpen}
        model={checklist.model}
        state={checklist.toolState}
        onItemChange={checklist.updateItem}
        onAddItem={checklist.addItem}
        onRemoveItem={checklist.removeItem}
        onMoveItem={checklist.moveItem}
        onLightChange={checklist.setLight}
        onClose={checklist.close}
        onInsert={checklist.insert}
      />
      <DocumentSetupModal
        isOpen={documentSetup.isOpen}
        model={documentSetup.model}
        state={documentSetup.toolState}
        onChange={documentSetup.update}
        onPaperChange={documentSetup.applyPaper}
        onClose={documentSetup.close}
        onApply={documentSetup.insert}
      />
    </>
  )
}
