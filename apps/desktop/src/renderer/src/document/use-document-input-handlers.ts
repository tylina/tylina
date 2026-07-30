import { useRef, type MutableRefObject } from 'react'
import type {
  CompositionEvent as ReactCompositionEvent,
  FormEvent as ReactFormEvent,
  KeyboardEvent as ReactKeyboardEvent
} from 'react'

import {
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
import { isNativeProcessKeyEvent } from './keyboard-shortcuts'

export interface DocumentInputHandlers {
  handleDocumentKeyDown(event: ReactKeyboardEvent<HTMLElement>): void
  handleDocumentCompositionStart(): void
  handleDocumentCompositionUpdate(event: ReactCompositionEvent<HTMLElement>): void
  handleDocumentCompositionEnd(event: ReactCompositionEvent<HTMLElement>): void
  handleDocumentInputBridgeInput(event: ReactFormEvent<HTMLTextAreaElement>): void
}

export function useDocumentInputHandlers({
  sourceSelection,
  sourceCommands,
  onDocumentKeyDown,
  insertText = (text) => sourceCommands.insertText(text),
  commitComposition = (text) => sourceCommands.commitComposition(text),
  pendingAnchoredSourceLensTriggerRef,
  isDocumentInputBlocked = () => false
}: {
  sourceSelection: SourceSelection | null
  sourceCommands: DocumentSourceCommands
  onDocumentKeyDown?(event: ReactKeyboardEvent<HTMLElement>): void
  insertText?(text: string): unknown
  commitComposition?(text: string): unknown
  pendingAnchoredSourceLensTriggerRef: MutableRefObject<PendingAnchoredSourceLensTrigger | null>
  isDocumentInputBlocked?(): boolean
}): DocumentInputHandlers {
  const documentCompositionActiveRef = useRef(false)
  const documentCompositionCommitTextRef = useRef<string | null>(null)
  const documentCompositionJustEndedRef = useRef(false)

  function handleDocumentKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    if (
      isNativeProcessKeyEvent(event) &&
      (documentCompositionActiveRef.current || documentCompositionJustEndedRef.current)
    ) {
      return
    }
    onDocumentKeyDown?.(event)
  }

  function handleDocumentCompositionStart(): void {
    if (isDocumentInputBlocked()) {
      return
    }
    documentCompositionActiveRef.current = true
    documentCompositionCommitTextRef.current = null
    documentCompositionJustEndedRef.current = false
    sourceCommands.beginComposition()
  }

  function handleDocumentCompositionEnd(event: ReactCompositionEvent<HTMLElement>): void {
    if (isDocumentInputBlocked()) {
      documentCompositionActiveRef.current = false
      documentCompositionCommitTextRef.current = null
      documentCompositionJustEndedRef.current = false
      return
    }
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
    if (
      isDocumentInputBlocked() ||
      !documentCompositionActiveRef.current ||
      !event.data
    ) {
      return
    }

    sourceCommands.updateComposition(event.data)
  }

  function handleDocumentInputBridgeInput(
    event: ReactFormEvent<HTMLTextAreaElement>
  ): void {
    if (isDocumentInputBlocked()) {
      event.currentTarget.value = ''
      return
    }
    const nativeEvent = event.nativeEvent as InputEvent
    const inputType = typeof nativeEvent.inputType === 'string' ? nativeEvent.inputType : ''
    if (shouldUpdateDocumentCompositionPreview({
      compositionActive: documentCompositionActiveRef.current,
      nativeIsComposing: nativeEvent.isComposing
    })) {
      const text = extractDocumentInputBridgeText(event)
      sourceCommands.updateComposition(text)
      return
    }

    const resolution = resolveDocumentInputBridgeNonComposingInput({
      inputType,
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
    handleDocumentKeyDown,
    handleDocumentCompositionStart,
    handleDocumentCompositionUpdate,
    handleDocumentCompositionEnd,
    handleDocumentInputBridgeInput
  }
}
