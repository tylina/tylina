import { useCallback, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useSourceToolTransaction } from '../editor-tools/use-source-tool-transaction'
import { createTypstFontStyleSetting } from './model'

export function useFontPreambleController({
  documentIntelligence,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePreambleFocus
}: {
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    'preparePreambleInsertion' | 'compileToSvgPages' | 'renderedSelectionBoxesForSourceRange'
  > | undefined
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
}) {
  const [browserOpenRequestId, setBrowserOpenRequestId] = useState(0)
  const [successfulInsertionCount, setSuccessfulInsertionCount] = useState(0)
  const transaction = useSourceToolTransaction({
    owner: 'font-preamble',
    commandCode: 'tylina.fonts.insertPreamble',
    historyLabel: 'Set document font',
    targetMode: 'file',
    documentIntelligence,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePreambleFocus,
    onInserted: () => setSuccessfulInsertionCount((count) => count + 1)
  })

  const insert = useCallback((fontName: string): void => {
    if (!transaction.open()) return
    void transaction.prepareAndInsert(({ workspace, session }) => {
      if (!documentIntelligence) {
        return Promise.reject(new Error('Tinymist is not ready'))
      }
      return documentIntelligence.preparePreambleInsertion({
        workspace,
        filePath: session.target.filePath,
        preamble: createTypstFontStyleSetting(fontName)
      })
    })
  }, [documentIntelligence, transaction.open, transaction.prepareAndInsert])
  const openBrowser = useCallback((): void => {
    setBrowserOpenRequestId((requestId) => requestId + 1)
  }, [])

  return {
    ...transaction,
    browserOpenRequestId,
    insert,
    openBrowser,
    successfulInsertionCount
  }
}
