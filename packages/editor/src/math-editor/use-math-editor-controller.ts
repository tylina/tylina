import { useCallback, useEffect, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { MathConversionMode, MathPlacement } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorToolsApi } from '@tylina/editor-host/editor-tools'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useSourceToolTransaction } from '../editor-tools/use-source-tool-transaction'

const PREVIEW_DELAY_MS = 220

export function useMathEditorController({
  showApi,
  documentIntelligence,
  mathConversionMode,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePreambleFocus
}: {
  showApi: Pick<EditorToolsApi, 'onShowMathEditor'> | undefined
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    | 'prepareMathInsertion'
    | 'compileToSvgPages'
    | 'renderedSelectionBoxesForSourceRange'
  > | undefined
  mathConversionMode: MathConversionMode
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
}) {
  const [latex, setLatex] = useState('')
  const [placement, setPlacement] = useState<MathPlacement>('inline')
  const transaction = useSourceToolTransaction({
    owner: 'math-editor',
    commandCode: 'tylina.math.insert',
    historyLabel: 'Insert formula',
    documentIntelligence,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePreambleFocus
  })

  const open = useCallback((): void => {
    setLatex('')
    setPlacement('inline')
    transaction.open()
  }, [transaction.open])

  useEffect(() => showApi?.onShowMathEditor(open), [open, showApi])

  useEffect(() => {
    if (!transaction.isOpen) return
    const normalized = latex.trim()
    if (!normalized) {
      transaction.clearPreview()
      return
    }
    transaction.clearPreview()
    const timer = window.setTimeout(() => {
      void transaction.preview(({ workspace, session }) => {
        if (!documentIntelligence) {
          return Promise.reject(new Error('Tinymist is not ready'))
        }
        return documentIntelligence.prepareMathInsertion({
          workspace,
          filePath: session.target.filePath,
          startOffset: session.target.startOffset,
          endOffset: session.target.endOffset,
          latex: normalized,
          placement,
          mathConversionMode
        })
      })
    }, PREVIEW_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [
    documentIntelligence,
    latex,
    mathConversionMode,
    placement,
    transaction.clearPreview,
    transaction.isOpen,
    transaction.preview
  ])

  return {
    ...transaction,
    latex,
    placement,
    mathConversionMode,
    open,
    setLatex,
    setPlacement
  }
}
