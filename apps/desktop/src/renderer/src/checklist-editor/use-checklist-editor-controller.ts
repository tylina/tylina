import { useCallback, useEffect, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type {
  ChecklistEditorModel,
  ChecklistItemStatus
} from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorToolsApi } from '../../../shared/editor-tools'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useSourceToolTransaction } from '../editor-tools/use-source-tool-transaction'

const PREVIEW_DELAY_MS = 180
const MAX_ITEMS = 200

export function createDefaultChecklistModel(): ChecklistEditorModel {
  return {
    items: [
      { status: 'unchecked', text: 'Plan the task' },
      { status: 'inProgress', text: 'Work in progress' },
      { status: 'checked', text: 'Completed item' }
    ],
    light: false
  }
}

export function useChecklistEditorController({
  showApi,
  documentIntelligence,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePrefixFocus
}: {
  showApi: Pick<EditorToolsApi, 'onShowChecklistEditor'> | undefined
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    | 'prepareChecklistInsertion'
    | 'compileToSvgPages'
    | 'renderedSelectionBoxesForSourceRange'
  > | undefined
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePrefixFocus(): void
}) {
  const [model, setModel] = useState<ChecklistEditorModel>(createDefaultChecklistModel)
  const transaction = useSourceToolTransaction({
    owner: 'checklist-editor',
    commandCode: 'tylina.checklist.insert',
    historyLabel: 'Insert checklist',
    documentIntelligence,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePrefixFocus
  })

  const open = useCallback((): void => {
    setModel(createDefaultChecklistModel())
    transaction.open()
  }, [transaction.open])

  useEffect(() => showApi?.onShowChecklistEditor(open), [open, showApi])

  useEffect(() => {
    if (!transaction.isOpen) return
    transaction.clearPreview()
    const timer = window.setTimeout(() => {
      void transaction.preview(({ workspace, session }) => {
        if (!documentIntelligence) {
          return Promise.reject(new Error('Tinymist is not ready'))
        }
        return documentIntelligence.prepareChecklistInsertion({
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
    model,
    transaction.clearPreview,
    transaction.isOpen,
    transaction.preview
  ])

  const updateItem = useCallback((index: number, update: {
    status?: ChecklistItemStatus
    text?: string
  }): void => {
    setModel((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...update } : item
      )
    }))
  }, [])

  const addItem = useCallback((): void => {
    setModel((current) => current.items.length >= MAX_ITEMS ? current : ({
      ...current,
      items: [...current.items, { status: 'unchecked', text: '' }]
    }))
  }, [])

  const removeItem = useCallback((index: number): void => {
    setModel((current) => current.items.length <= 1 ? current : ({
      ...current,
      items: current.items.filter((_item, itemIndex) => itemIndex !== index)
    }))
  }, [])

  const moveItem = useCallback((index: number, direction: -1 | 1): void => {
    setModel((current) => {
      const target = index + direction
      if (target < 0 || target >= current.items.length) return current
      const items = [...current.items]
      ;[items[index], items[target]] = [items[target], items[index]]
      return { ...current, items }
    })
  }, [])

  const setLight = useCallback((light: boolean): void => {
    setModel((current) => ({ ...current, light }))
  }, [])

  return {
    ...transaction,
    model,
    open,
    updateItem,
    addItem,
    removeItem,
    moveItem,
    setLight
  }
}
