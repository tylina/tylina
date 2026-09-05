import type { Dispatch, JSX, RefObject, SetStateAction } from 'react'
import type { MathConversionMode } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorToolsApi } from '@tylina/editor-host/editor-tools'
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
import { useFontPreambleController } from '../fonts/use-font-preamble-controller'
import { usePackagePrefixController } from '../package-tools/use-package-prefix-controller'
import { useTheoremInsertionController } from '../package-tools/use-theorem-insertion-controller'
import { PackagePrefixModal, TheoremSetupModal } from '../package-tools/ui'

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
  restorePreambleFocus,
  selectionInspectionSuspended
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
  restorePreambleFocus(): void
  selectionInspectionSuspended: boolean
}) {
  const shared = {
    showApi,
    documentIntelligence,
    editorState,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePreambleFocus,
    selectionInspectionSuspended
  }
  const quiver = useQuiverController(shared)
  const math = useMathEditorController({ ...shared, mathConversionMode })
  const table = useTableEditorController(shared)
  const mermaid = useMermaidEditorController(shared)
  const documentSetup = useDocumentSetupController(shared)
  const fontPreamble = useFontPreambleController(shared)
  const packagePrefix = usePackagePrefixController(shared)
  const theorem = useTheoremInsertionController(shared)

  return {
    quiver,
    math,
    table,
    mermaid,
    documentSetup,
    fontPreamble,
    packagePrefix,
    theorem,
    onMathConversionModeChange,
    documentFocusRequest:
      quiver.documentFocusRequest +
      math.documentFocusRequest +
      table.documentFocusRequest +
      mermaid.documentFocusRequest +
      documentSetup.documentFocusRequest +
      fontPreamble.documentFocusRequest +
      packagePrefix.documentFocusRequest +
      theorem.documentFocusRequest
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
    packagePrefix,
    theorem,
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
        onCellModeChange={table.updateCellMode}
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
      <PackagePrefixModal
        isOpen={packagePrefix.isOpen}
        model={packagePrefix.model}
        state={packagePrefix.toolState}
        previewOnBlankDocument={packagePrefix.previewOnBlankDocument}
        onChange={packagePrefix.update}
        onPreviewOnBlankDocumentChange={packagePrefix.setPreviewOnBlankDocument}
        onClose={packagePrefix.close}
        onApply={packagePrefix.insert}
      />
      <TheoremSetupModal
        isOpen={theorem.isConfigurationOpen}
        mode={theorem.configurationMode}
        blockKind={theorem.blockKind}
        numbered={theorem.numbered}
        variant={theorem.variant}
        isInspecting={theorem.isInspecting}
        state={theorem.toolState}
        inspectionError={theorem.inspectionError}
        previewOnBlankDocument={theorem.previewOnBlankDocument}
        onBlockKindChange={theorem.updateBlockKind}
        onNumberedChange={theorem.updateNumbered}
        onVariantChange={theorem.updateVariant}
        onPreviewOnBlankDocumentChange={theorem.setPreviewOnBlankDocument}
        onClose={theorem.close}
        onApply={theorem.insert}
      />
    </>
  )
}
