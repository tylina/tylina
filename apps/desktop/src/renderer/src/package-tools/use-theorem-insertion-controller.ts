import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type {
  TheorionBlockKind,
  TheorionVariant
} from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorToolsApi } from '../../../shared/editor-tools'
import type { EditorState } from '../editor/state'
import type {
  MonacoWorkspaceSourceRepository
} from '../editor/source-repository/monaco-workspace-source-repository'
import { useSourceToolTransaction } from '../editor-tools/use-source-tool-transaction'
import { theorionBlockSupportsNumbering } from './model'

export type TheoremConfigurationMode =
  | 'checking'
  | 'existing'
  | 'setup'
  | 'error'
  | null

export function useTheoremInsertionController({
  showApi,
  documentIntelligence,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePrefixFocus
}: {
  showApi: Pick<EditorToolsApi, 'onShowTheoremInsertion'> | undefined
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    | 'inspectTheoremInsertion'
    | 'prepareTheoremInsertion'
    | 'compileToSvgPages'
    | 'renderedSelectionBoxesForSourceRange'
  > | undefined
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePrefixFocus(): void
}) {
  const [blockKind, setBlockKind] = useState<TheorionBlockKind>('theorem')
  const [numbered, setNumbered] = useState(true)
  const [variant, setVariant] = useState<TheorionVariant>('fancy')
  const [bindingAvailable, setBindingAvailable] = useState<boolean | null>(null)
  const [configurationMode, setConfigurationMode] =
    useState<TheoremConfigurationMode>(null)
  const [inspectionError, setInspectionError] = useState<string | null>(null)
  const requestIdRef = useRef(0)
  const transaction = useSourceToolTransaction({
    owner: 'theorem-insertion',
    commandCode: 'tylina.theorem.insert',
    historyLabel: 'Insert Theorion environment',
    documentIntelligence,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePrefixFocus
  })

  const preview = useCallback(({
    nextBlockKind,
    nextNumbered,
    nextVariant
  }: {
    nextBlockKind: TheorionBlockKind
    nextNumbered: boolean
    nextVariant?: TheorionVariant
  }): void => {
    void transaction.preview(({ workspace, session }) => {
      if (!documentIntelligence) return Promise.reject(new Error('Tinymist is not ready'))
      return documentIntelligence.prepareTheoremInsertion({
        workspace,
        filePath: session.target.filePath,
        startOffset: session.target.startOffset,
        endOffset: session.target.endOffset,
        blockKind: nextBlockKind,
        numbered: nextNumbered,
        ...(nextVariant ? { variant: nextVariant } : {})
      })
    })
  }, [documentIntelligence, transaction.preview])

  const inspectAndPreview = useCallback(({
    nextBlockKind,
    nextNumbered,
    nextVariant
  }: {
    nextBlockKind: TheorionBlockKind
    nextNumbered: boolean
    nextVariant: TheorionVariant
  }): void => {
    const requestId = ++requestIdRef.current
    setConfigurationMode('checking')
    setBindingAvailable(null)
    setInspectionError(null)
    void transaction.inspect(async ({ workspace, session }) => {
      if (!documentIntelligence) throw new Error('Tinymist is not ready')
      return documentIntelligence.inspectTheoremInsertion({
        workspace,
        filePath: session.target.filePath,
        startOffset: session.target.startOffset,
        endOffset: session.target.endOffset,
        blockKind: nextBlockKind,
        numbered: nextNumbered
      })
    }).then((inspection) => {
      if (requestIdRef.current !== requestId) return
      setBindingAvailable(inspection.bindingAvailable)
      setConfigurationMode(inspection.bindingAvailable ? 'existing' : 'setup')
      preview({
        nextBlockKind,
        nextNumbered,
        ...(inspection.bindingAvailable ? {} : { nextVariant })
      })
    }).catch((error) => {
      if (requestIdRef.current !== requestId) return
      setInspectionError(error instanceof Error ? error.message : String(error))
      setConfigurationMode('error')
    })
  }, [documentIntelligence, preview, transaction.inspect])

  const open = useCallback((): void => {
    const nextBlockKind: TheorionBlockKind = 'theorem'
    const nextNumbered = true
    const nextVariant: TheorionVariant = 'fancy'
    setBlockKind(nextBlockKind)
    setNumbered(nextNumbered)
    setVariant(nextVariant)
    setBindingAvailable(null)
    setInspectionError(null)
    transaction.open()
    inspectAndPreview({ nextBlockKind, nextNumbered, nextVariant })
  }, [inspectAndPreview, transaction.open])

  useEffect(() => showApi?.onShowTheoremInsertion(open), [open, showApi])

  const updateBlockKind = useCallback((nextBlockKind: TheorionBlockKind): void => {
    const nextNumbered = theorionBlockSupportsNumbering(nextBlockKind) ? numbered : true
    setBlockKind(nextBlockKind)
    setNumbered(nextNumbered)
    inspectAndPreview({ nextBlockKind, nextNumbered, nextVariant: variant })
  }, [inspectAndPreview, numbered, variant])

  const updateNumbered = useCallback((nextNumbered: boolean): void => {
    if (!theorionBlockSupportsNumbering(blockKind)) return
    setNumbered(nextNumbered)
    inspectAndPreview({ nextBlockKind: blockKind, nextNumbered, nextVariant: variant })
  }, [blockKind, inspectAndPreview, variant])

  const updateVariant = useCallback((nextVariant: TheorionVariant): void => {
    setVariant(nextVariant)
    if (configurationMode !== 'setup') return
    preview({
      nextBlockKind: blockKind,
      nextNumbered: numbered,
      nextVariant
    })
  }, [blockKind, configurationMode, numbered, preview])

  const close = useCallback((): void => {
    requestIdRef.current += 1
    setConfigurationMode(null)
    setBindingAvailable(null)
    setInspectionError(null)
    transaction.close()
  }, [transaction.close])

  return {
    ...transaction,
    isConfigurationOpen: transaction.isOpen && configurationMode !== null,
    configurationMode,
    inspectionError,
    bindingAvailable,
    blockKind,
    numbered,
    variant,
    open,
    close,
    updateBlockKind,
    updateNumbered,
    updateVariant
  }
}
