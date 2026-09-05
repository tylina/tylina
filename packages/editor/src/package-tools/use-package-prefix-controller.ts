import { useCallback, useEffect, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { PackagePrefixModel } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorToolsApi } from '@tylina/editor-host/editor-tools'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useSourceToolTransaction } from '../editor-tools/use-source-tool-transaction'
import { createDefaultPackagePrefixModel } from './model'

const PREVIEW_DELAY_MS = 180

export function usePackagePrefixController({
  showApi,
  documentIntelligence,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePreambleFocus
}: {
  showApi: Pick<EditorToolsApi, 'onShowPackagePrefix'> | undefined
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    'preparePackagePrefix' | 'compileToSvgPages' | 'renderedSelectionBoxesForSourceRange'
  > | undefined
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
}) {
  const [model, setModel] = useState<PackagePrefixModel>(createDefaultPackagePrefixModel)
  const transaction = useSourceToolTransaction({
    owner: 'package-prefix',
    commandCode: 'tylina.packagePrefix.insert',
    historyLabel: 'Add package preamble',
    targetMode: 'file',
    documentIntelligence,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePreambleFocus
  })

  const open = useCallback((): void => {
    setModel(createDefaultPackagePrefixModel())
    transaction.open()
  }, [transaction.open])

  useEffect(() => showApi?.onShowPackagePrefix(open), [open, showApi])

  useEffect(() => {
    if (!transaction.isOpen) return
    transaction.clearPreview()
    const timer = window.setTimeout(() => {
      void transaction.preview(({ workspace, session }) => {
        if (!documentIntelligence) return Promise.reject(new Error('Tinymist is not ready'))
        return documentIntelligence.preparePackagePrefix({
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

  const update = useCallback(<K extends keyof PackagePrefixModel>(
    key: K,
    value: PackagePrefixModel[K]
  ): void => {
    setModel((current) => ({ ...current, [key]: value }))
  }, [])

  return { ...transaction, model, open, update }
}
