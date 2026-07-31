import { useCallback, useEffect, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { MermaidEditorInspection, MermaidEditorModel } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorToolsApi } from '../../../shared/editor-tools'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useSourceToolTransaction } from '../editor-tools/use-source-tool-transaction'
import { useSelectedSourceStructureInspection } from '../editor-tools/use-selected-source-structure-inspection'
import {
  createDefaultMermaidFlowchart,
  serializeMermaidFlowchart
} from './flowchart-model'

const PREVIEW_DELAY_MS = 260

export type MermaidInspectionState =
  | { stage: 'idle' | 'loading' }
  | { stage: 'ready'; inspection: MermaidEditorInspection }
  | { stage: 'error'; detail: string }

export function createDefaultMermaidModel(): MermaidEditorModel {
  return { source: serializeMermaidFlowchart(createDefaultMermaidFlowchart()) }
}

export function useMermaidEditorController({
  showApi,
  documentIntelligence,
  editorState,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePreambleFocus,
  selectionInspectionSuspended = false
}: {
  showApi: Pick<EditorToolsApi, 'onShowMermaidEditor'> | undefined
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    | 'inspectMermaid'
    | 'prepareMermaidEdit'
    | 'compileToSvgPages'
    | 'renderedSelectionBoxesForSourceRange'
  > | undefined
  editorState: EditorState
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
  selectionInspectionSuspended?: boolean
}) {
  const selectedMermaidInspection = useSelectedSourceStructureInspection({
    kind: 'mermaid',
    documentIntelligence,
    editorState,
    editorStateRef,
    sourceRepository,
    selectionInspectionSuspended
  }) as MermaidEditorInspection | null
  const [model, setModel] = useState<MermaidEditorModel>(createDefaultMermaidModel)
  const [inspectionState, setInspectionState] = useState<MermaidInspectionState>({ stage: 'idle' })
  const [openGeneration, setOpenGeneration] = useState(0)
  const transaction = useSourceToolTransaction({
    owner: 'mermaid-editor',
    commandCode: 'tylina.mermaid.edit',
    historyLabel: 'Edit Mermaid diagram',
    documentIntelligence,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePreambleFocus
  })

  const open = useCallback((): void => {
    setModel(createDefaultMermaidModel())
    setInspectionState({ stage: 'loading' })
    setOpenGeneration((generation) => generation + 1)
    transaction.open()
  }, [transaction.open])

  useEffect(() => showApi?.onShowMermaidEditor(open), [open, showApi])

  useEffect(() => {
    if (!transaction.isOpen || inspectionState.stage !== 'loading') return
    let disposed = false
    void transaction.inspect(async ({ workspace, session }) => {
      if (!documentIntelligence) throw new Error('Tinymist is not ready')
      return documentIntelligence.inspectMermaid({
        workspace,
        filePath: session.target.filePath,
        startOffset: session.target.startOffset,
        endOffset: session.target.endOffset
      })
    }).then((inspection) => {
      if (disposed) return
      setModel(inspection.model)
      setInspectionState({ stage: 'ready', inspection })
    }).catch((error) => {
      if (disposed) return
      setInspectionState({
        stage: 'error',
        detail: error instanceof Error ? error.message : String(error)
      })
    })
    return () => { disposed = true }
  }, [
    documentIntelligence,
    inspectionState.stage,
    openGeneration,
    transaction.inspect,
    transaction.isOpen
  ])

  useEffect(() => {
    if (inspectionState.stage !== 'ready' || !transaction.isOpen) return
    transaction.clearPreview()
    if (!model.source.trim()) return
    const timer = window.setTimeout(() => {
      void transaction.preview(({ workspace, session }) => {
        if (!documentIntelligence) return Promise.reject(new Error('Tinymist is not ready'))
        return documentIntelligence.prepareMermaidEdit({
          workspace,
          filePath: session.target.filePath,
          startOffset: session.target.startOffset,
          endOffset: session.target.endOffset,
          model
        })
      })
    }, PREVIEW_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [
    documentIntelligence,
    inspectionState,
    model,
    transaction.clearPreview,
    transaction.isOpen,
    transaction.preview
  ])

  const setSource = useCallback((source: string): void => {
    setModel({ source })
  }, [])

  return {
    ...transaction,
    model,
    inspectionState,
    selectedMermaidInspection,
    open,
    setSource
  }
}
