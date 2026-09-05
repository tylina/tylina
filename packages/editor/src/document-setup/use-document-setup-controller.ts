import { useCallback, useEffect, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { DocumentSetupModel, PagePaper } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorToolsApi } from '@tylina/editor-host/editor-tools'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useSourceToolTransaction } from '../editor-tools/use-source-tool-transaction'

const PREVIEW_DELAY_MS = 180

const PAPER_RECOMMENDATIONS: Record<PagePaper, Partial<DocumentSetupModel>> = {
  a4: { marginHorizontalMm: 20, marginVerticalMm: 20, fontSizePt: 11, landscape: false },
  a5: { marginHorizontalMm: 18, marginVerticalMm: 18, fontSizePt: 10.5, landscape: false },
  usLetter: { marginHorizontalMm: 25.4, marginVerticalMm: 25.4, fontSizePt: 11, landscape: false },
  presentation16x9: { marginHorizontalMm: 12, marginVerticalMm: 12, fontSizePt: 22, landscape: true },
  presentation4x3: { marginHorizontalMm: 12, marginVerticalMm: 12, fontSizePt: 20, landscape: true }
}

export function createDefaultDocumentSetupModel(): DocumentSetupModel {
  return {
    includePage: true,
    includeText: true,
    includeParagraph: true,
    paper: 'a4',
    landscape: false,
    marginHorizontalMm: 20,
    marginVerticalMm: 20,
    columns: 1,
    pageNumbering: false,
    fontFamily: 'Libertinus Serif',
    fontSizePt: 11,
    justify: false,
    leadingEm: 0.65,
    paragraphSpacingEm: 1.2,
    firstLineIndentEm: 0
  }
}

export function useDocumentSetupController({
  showApi,
  documentIntelligence,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePreambleFocus
}: {
  showApi: Pick<EditorToolsApi, 'onShowDocumentSetup'> | undefined
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    'prepareDocumentSetup' | 'compileToSvgPages' | 'renderedSelectionBoxesForSourceRange'
  > | undefined
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
}) {
  const [model, setModel] = useState<DocumentSetupModel>(createDefaultDocumentSetupModel)
  const transaction = useSourceToolTransaction({
    owner: 'document-setup',
    commandCode: 'tylina.document.setup',
    historyLabel: 'Configure document',
    documentIntelligence,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePreambleFocus
  })

  const open = useCallback((): void => {
    setModel(createDefaultDocumentSetupModel())
    transaction.open()
  }, [transaction.open])

  useEffect(() => showApi?.onShowDocumentSetup(open), [open, showApi])

  useEffect(() => {
    if (!transaction.isOpen) return
    transaction.clearPreview()
    const timer = window.setTimeout(() => {
      void transaction.preview(({ workspace, session }) => {
        if (!documentIntelligence) return Promise.reject(new Error('Tinymist is not ready'))
        return documentIntelligence.prepareDocumentSetup({
          workspace,
          filePath: session.target.filePath,
          model
        })
      })
    }, PREVIEW_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [
    documentIntelligence,
    model,
    transaction.clearPreview,
    transaction.isOpen,
    transaction.preview
  ])

  const update = useCallback(<K extends keyof DocumentSetupModel>(
    key: K,
    value: DocumentSetupModel[K]
  ): void => {
    setModel((current) => ({ ...current, [key]: value }))
  }, [])

  const applyPaper = useCallback((paper: PagePaper): void => {
    setModel((current) => ({
      ...current,
      paper,
      ...PAPER_RECOMMENDATIONS[paper]
    }))
  }, [])

  return {
    ...transaction,
    model,
    open,
    update,
    applyPaper
  }
}
