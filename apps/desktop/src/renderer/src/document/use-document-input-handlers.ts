import { useRef, type MutableRefObject } from 'react'
import type {
  ClipboardEvent as ReactClipboardEvent,
  CompositionEvent as ReactCompositionEvent,
  FormEvent as ReactFormEvent
} from 'react'

import {
  createSelectedWorkspaceSourceText,
  type EditorState,
  type SourceSelection
} from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  extractDocumentCompositionEndText,
  extractDocumentInputBridgeText,
  resolveDocumentInputBridgeNonComposingInput,
  shouldUpdateDocumentCompositionPreview
} from './input-bridge'
import {
  isPendingAnchoredSourceLensTriggerKey,
  type PendingAnchoredSourceLensTrigger
} from '../source-lens/app-bridge'

export interface DocumentInputHandlers {
  handleDocumentPaste(event: ReactClipboardEvent<HTMLElement>): void
  handleDocumentCopy(event: ReactClipboardEvent<HTMLElement>): void
  handleDocumentCut(event: ReactClipboardEvent<HTMLElement>): void
  handleDocumentCompositionStart(): void
  handleDocumentCompositionUpdate(event: ReactCompositionEvent<HTMLElement>): void
  handleDocumentCompositionEnd(event: ReactCompositionEvent<HTMLElement>): void
  handleDocumentInputBridgeInput(event: ReactFormEvent<HTMLTextAreaElement>): void
}

export function useDocumentInputHandlers({
  editorState,
  sourceSelection,
  sourceCommands,
  insertText = (text) => sourceCommands.insertText(text),
  commitComposition = (text) => sourceCommands.commitComposition(text),
  pendingAnchoredSourceLensTriggerRef
}: {
  editorState: EditorState
  sourceSelection: SourceSelection | null
  sourceCommands: DocumentSourceCommands
  insertText?(text: string): unknown
  commitComposition?(text: string): unknown
  pendingAnchoredSourceLensTriggerRef: MutableRefObject<PendingAnchoredSourceLensTrigger | null>
}): DocumentInputHandlers {
  const documentCompositionActiveRef = useRef(false)
  const documentCompositionCommitTextRef = useRef<string | null>(null)
  const documentCompositionJustEndedRef = useRef(false)

  function handleDocumentPaste(event: ReactClipboardEvent<HTMLElement>): void {
    if (!sourceSelection) {
      return
    }

    const text = event.clipboardData.getData('text/plain')
    if (!text) {
      return
    }

    event.preventDefault()
    sourceCommands.paste(text)
  }

  function handleDocumentCopy(event: ReactClipboardEvent<HTMLElement>): void {
    const text = createSelectedWorkspaceSourceText({
      workspace: editorState.workspace,
      selectedSourceRange: editorState.selectedSourceRange
    })
    if (!text) {
      return
    }

    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
  }

  function handleDocumentCut(event: ReactClipboardEvent<HTMLElement>): void {
    const text = createSelectedWorkspaceSourceText({
      workspace: editorState.workspace,
      selectedSourceRange: editorState.selectedSourceRange
    })
    if (!text) {
      return
    }

    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
    sourceCommands.cut()
  }

  function handleDocumentCompositionStart(): void {
    documentCompositionActiveRef.current = true
    documentCompositionCommitTextRef.current = null
    documentCompositionJustEndedRef.current = false
    sourceCommands.beginComposition()
  }

  function handleDocumentCompositionEnd(event: ReactCompositionEvent<HTMLElement>): void {
    const text = extractDocumentCompositionEndText(event)
    documentCompositionActiveRef.current = false
    documentCompositionJustEndedRef.current = true
    if (!text) {
      documentCompositionCommitTextRef.current = null
      sourceCommands.cancelComposition()
      return
    }

    documentCompositionCommitTextRef.current = text
    commitComposition(text)
  }

  function handleDocumentCompositionUpdate(
    event: ReactCompositionEvent<HTMLElement>
  ): void {
    if (!documentCompositionActiveRef.current || !event.data) {
      return
    }

    sourceCommands.updateComposition(event.data)
  }

  function handleDocumentInputBridgeInput(
    event: ReactFormEvent<HTMLTextAreaElement>
  ): void {
    const nativeEvent = event.nativeEvent as InputEvent
    if (shouldUpdateDocumentCompositionPreview({
      compositionActive: documentCompositionActiveRef.current,
      nativeIsComposing: nativeEvent.isComposing
    })) {
      const text = extractDocumentInputBridgeText(event)
      sourceCommands.updateComposition(text)
      return
    }

    const resolution = resolveDocumentInputBridgeNonComposingInput({
      inputType: typeof nativeEvent.inputType === 'string' ? nativeEvent.inputType : '',
      eventData: typeof nativeEvent.data === 'string' ? nativeEvent.data : '',
      currentValue: event.currentTarget.value,
      compositionActive: documentCompositionActiveRef.current,
      compositionJustEnded: documentCompositionJustEndedRef.current,
      compositionCommitText: documentCompositionCommitTextRef.current,
      hasSourceSelection: Boolean(sourceSelection)
    })

    if (resolution.action === 'ignore-active-composition-input') {
      return
    }

    event.currentTarget.value = ''
    documentCompositionJustEndedRef.current = false
    documentCompositionCommitTextRef.current = null

    const pendingAnchoredTrigger = pendingAnchoredSourceLensTriggerRef.current
    if (
      resolution.action === 'insert-text' &&
      (resolution.text === pendingAnchoredTrigger?.key ||
        isPendingAnchoredSourceLensTriggerKey(resolution.text))
    ) {
      return
    }

    if (resolution.action === 'cancel-composition') {
      sourceCommands.cancelComposition()
      return
    }

    if (
      resolution.action === 'ignore' ||
      resolution.action === 'dedupe-composition-commit'
    ) {
      return
    }

    if (resolution.action === 'commit-composition') {
      commitComposition(resolution.text)
      return
    }
    insertText(resolution.text)
  }

  return {
    handleDocumentPaste,
    handleDocumentCopy,
    handleDocumentCut,
    handleDocumentCompositionStart,
    handleDocumentCompositionUpdate,
    handleDocumentCompositionEnd,
    handleDocumentInputBridgeInput
  }
}
