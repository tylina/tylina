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
import { useDocumentSetupController } from '../document-setup/use-document-setup-controller'
import { DocumentSetupModal } from '../document-setup/ui'

export function useVisualSourceTools({
  showApi,
  documentIntelligence,
  mathConversionMode,
  onMathConversionModeChange,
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
  onMathConversionModeChange(mode: MathConversionMode): void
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
  const documentSetup = useDocumentSetupController(shared)

  return {
    quiver,
    math,
    table,
    mermaid,
    documentSetup,
    onMathConversionModeChange,
    documentFocusRequest:
      quiver.documentFocusRequest +
      math.documentFocusRequest +
      table.documentFocusRequest +
      mermaid.documentFocusRequest +
      documentSetup.documentFocusRequest
  }
}

export function VisualSourceToolModals({
  tools
}: {
  tools: ReturnType<typeof useVisualSourceTools>
}): JSX.Element {
  const {
    quiver,
    math,
    table,
    mermaid,
    documentSetup,
    onMathConversionModeChange
  } = tools
  return (
    <>
      <QuiverToolModal
        isOpen={quiver.isOpen}
        state={quiver.toolState}
        previewOnBlankDocument={quiver.previewOnBlankDocument}
        onClose={quiver.close}
        onPreview={quiver.preview}
        onPreviewOnBlankDocumentChange={quiver.setPreviewOnBlankDocument}
        onInsert={quiver.insert}
        onBridgeError={quiver.reportBridgeError}
      />
      <MathEditorModal
        isOpen={math.isOpen}
        state={math.toolState}
        latex={math.latex}
        placement={math.placement}
        mathConversionMode={math.mathConversionMode}
        previewOnBlankDocument={math.previewOnBlankDocument}
        onLatexChange={math.setLatex}
        onPlacementChange={math.setPlacement}
        onMathConversionModeChange={onMathConversionModeChange}
        onPreviewOnBlankDocumentChange={math.setPreviewOnBlankDocument}
        onClose={math.close}
        onInsert={math.insert}
      />
      <TableEditorModal
        isOpen={table.isOpen}
        model={table.model}
        inspectionState={table.inspectionState}
        state={table.toolState}
        previewOnBlankDocument={table.previewOnBlankDocument}
        canUndo={table.canUndo}
        canRedo={table.canRedo}
        onCellChange={table.updateCell}
        onAddRow={table.addRow}
        onRemoveRow={table.removeRow}
        onAddColumn={table.addColumn}
        onRemoveColumn={table.removeColumn}
        onHeaderChange={table.setHeader}
        onPresetChange={table.setPreset}
        onFigureChange={table.setFigure}
        onCaptionChange={table.setCaption}
        onPasteCells={table.pasteCells}
        onClearCells={table.clearCells}
        onFillCells={table.fillCells}
        onMergeCells={table.mergeCells}
        onSplitCell={table.splitCell}
        onUndo={table.undo}
        onRedo={table.redo}
        onCompositionChange={table.setCompositionActive}
        onPreviewOnBlankDocumentChange={table.setPreviewOnBlankDocument}
        onClose={table.close}
        onInsert={table.insert}
      />
      <MermaidEditorModal
        isOpen={mermaid.isOpen}
        source={mermaid.model.source}
        inspectionState={mermaid.inspectionState}
        state={mermaid.toolState}
        previewOnBlankDocument={mermaid.previewOnBlankDocument}
        onSourceChange={mermaid.setSource}
        onPreviewOnBlankDocumentChange={mermaid.setPreviewOnBlankDocument}
        onClose={mermaid.close}
        onInsert={mermaid.insert}
      />
      <DocumentSetupModal
        isOpen={documentSetup.isOpen}
        model={documentSetup.model}
        state={documentSetup.toolState}
        previewOnBlankDocument={documentSetup.previewOnBlankDocument}
        onChange={documentSetup.update}
        onPaperChange={documentSetup.applyPaper}
        onPreviewOnBlankDocumentChange={documentSetup.setPreviewOnBlankDocument}
        onClose={documentSetup.close}
        onApply={documentSetup.insert}
      />
    </>
  )
}
