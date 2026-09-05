import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type {
  TheorionBlockKind,
  TheorionVariant
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorToolsApi } from '@tylina/editor-host/editor-tools'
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
  restorePreambleFocus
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
  restorePreambleFocus(): void
}) {
  const [blockKind, setBlockKind] = useState<TheorionBlockKind>('theorem')
  const [numbered, setNumbered] = useState(true)
  const [variant, setVariant] = useState<TheorionVariant>('fancy')
  const [bindingAvailable, setBindingAvailable] = useState<boolean | null>(null)
  const [configurationMode, setConfigurationMode] =
    useState<TheoremConfigurationMode>(null)
  const [isInspecting, setIsInspecting] = useState(false)
  const [inspectionError, setInspectionError] = useState<string | null>(null)
  const requestIdRef = useRef(0)
  const pendingInsertRequestRef = useRef<number | null>(null)
  const variantRef = useRef<TheorionVariant>('fancy')
  const transaction = useSourceToolTransaction({
    owner: 'theorem-insertion',
    commandCode: 'tylina.theorem.insert',
    historyLabel: 'Insert Theorion environment',
    documentIntelligence,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePreambleFocus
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
  const previewRef = useRef(preview)
  previewRef.current = preview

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
    variantRef.current = nextVariant
    pendingInsertRequestRef.current = null
    transaction.clearPreview()
    setIsInspecting(true)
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
      setIsInspecting(false)
      previewRef.current({
        nextBlockKind,
        nextNumbered,
        ...(inspection.bindingAvailable ? {} : { nextVariant: variantRef.current })
      })
    }).catch((error) => {
      if (requestIdRef.current !== requestId) return
      pendingInsertRequestRef.current = null
      setInspectionError(error instanceof Error ? error.message : String(error))
      setConfigurationMode('error')
      setIsInspecting(false)
    })
  }, [
    documentIntelligence,
    transaction.clearPreview,
    transaction.inspect
  ])

  const open = useCallback((): void => {
    const nextBlockKind: TheorionBlockKind = 'theorem'
    const nextNumbered = true
    const nextVariant: TheorionVariant = 'fancy'
    setBlockKind(nextBlockKind)
    setNumbered(nextNumbered)
    setVariant(nextVariant)
    variantRef.current = nextVariant
    pendingInsertRequestRef.current = null
    setBindingAvailable(null)
    setInspectionError(null)
    setConfigurationMode('checking')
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
    variantRef.current = nextVariant
    pendingInsertRequestRef.current = null
    transaction.clearPreview()
    if (isInspecting) return
    if (configurationMode !== 'setup') return
    preview({
      nextBlockKind: blockKind,
      nextNumbered: numbered,
      nextVariant
    })
  }, [
    blockKind,
    configurationMode,
    isInspecting,
    numbered,
    preview,
    transaction.clearPreview
  ])

  const insert = useCallback((): void => {
    if (isInspecting) {
      pendingInsertRequestRef.current = requestIdRef.current
      return
    }
    transaction.insert()
  }, [isInspecting, transaction.insert])

  const updatePreviewOnBlankDocument = useCallback((value: boolean): void => {
    pendingInsertRequestRef.current = null
    transaction.setPreviewOnBlankDocument(value)
  }, [transaction.setPreviewOnBlankDocument])
  const previousPreviewOnBlankDocumentRef = useRef(
    transaction.previewOnBlankDocument
  )
  useEffect(() => {
    if (
      previousPreviewOnBlankDocumentRef.current ===
      transaction.previewOnBlankDocument
    ) {
      return
    }
    previousPreviewOnBlankDocumentRef.current =
      transaction.previewOnBlankDocument
    if (
      !transaction.isOpen ||
      configurationMode === null ||
      configurationMode === 'checking' ||
      configurationMode === 'error' ||
      isInspecting
    ) {
      return
    }
    transaction.clearPreview()
    preview({
      nextBlockKind: blockKind,
      nextNumbered: numbered,
      ...(configurationMode === 'setup' ? { nextVariant: variant } : {})
    })
  }, [
    blockKind,
    configurationMode,
    isInspecting,
    numbered,
    preview,
    transaction.clearPreview,
    transaction.isOpen,
    transaction.previewOnBlankDocument,
    variant
  ])

  useEffect(() => {
    const pendingRequest = pendingInsertRequestRef.current
    if (pendingRequest === null) return
    if (
      pendingRequest !== requestIdRef.current ||
      configurationMode === 'error' ||
      transaction.toolState.stage === 'error'
    ) {
      pendingInsertRequestRef.current = null
      return
    }
    if (isInspecting || transaction.toolState.stage !== 'ready') return
    pendingInsertRequestRef.current = null
    transaction.insert()
  }, [
    configurationMode,
    isInspecting,
    transaction.insert,
    transaction.toolState.stage
  ])

  const close = useCallback((): void => {
    requestIdRef.current += 1
    pendingInsertRequestRef.current = null
    setConfigurationMode(null)
    setIsInspecting(false)
    setBindingAvailable(null)
    setInspectionError(null)
    transaction.close()
  }, [transaction.close])

  return {
    ...transaction,
    isConfigurationOpen: transaction.isOpen && configurationMode !== null,
    configurationMode,
    isInspecting,
    inspectionError,
    bindingAvailable,
    blockKind,
    numbered,
    variant,
    open,
    close,
    insert,
    setPreviewOnBlankDocument: updatePreviewOnBlankDocument,
    updateBlockKind,
    updateNumbered,
    updateVariant
  }
}
