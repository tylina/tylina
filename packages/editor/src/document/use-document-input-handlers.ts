import { useRef, useState, type MutableRefObject } from 'react'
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
  compositionActive: boolean
  hasPendingComposition(): boolean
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
  insertSourceLensText = () => false,
  scheduleDocumentInput = (action) => action(),
  pendingAnchoredSourceLensTriggerRef,
  hasSourceLensInput = () => false
}: {
  sourceSelection: SourceSelection | null
  sourceCommands: DocumentSourceCommands
  onDocumentKeyDown?(event: ReactKeyboardEvent<HTMLElement>): void
  insertText?(text: string): unknown
  commitComposition?(text: string): unknown
  insertSourceLensText?(text: string): boolean
  scheduleDocumentInput?(
    action: () => unknown,
    onSourceLens?: () => unknown
  ): void
  pendingAnchoredSourceLensTriggerRef: MutableRefObject<PendingAnchoredSourceLensTrigger | null>
  hasSourceLensInput?(): boolean
}): DocumentInputHandlers {
  const [compositionActive, setCompositionActive] = useState(false)
  const documentCompositionActiveRef = useRef(false)
  const documentCompositionCommitTextRef = useRef<string | null>(null)
  const documentCompositionJustEndedRef = useRef(false)
  const documentCompositionSequenceRef = useRef(0)
  const documentCompositionSessionRef = useRef<ScheduledDocumentComposition | null>(null)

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
    documentCompositionActiveRef.current = true
    setCompositionActive(true)
    documentCompositionCommitTextRef.current = null
    documentCompositionJustEndedRef.current = false
    const session: ScheduledDocumentComposition = {
      id: ++documentCompositionSequenceRef.current,
      started: false,
      owner: 'unresolved',
      latestText: '',
      ended: false,
      commitText: null
    }
    documentCompositionSessionRef.current = session
    scheduleDocumentInput(() => {
      session.owner = 'document'
      session.started = sourceCommands.beginComposition() !== false
      if (!session.started) return
      if (session.latestText) {
        sourceCommands.updateComposition(session.latestText)
      }
      if (session.ended) {
        finishDocumentCompositionSession(session)
      }
    }, () => {
      session.owner = 'source-lens'
      session.started = true
      if (session.ended) finishDocumentCompositionSession(session)
    })
  }

  function handleDocumentCompositionEnd(event: ReactCompositionEvent<HTMLElement>): void {
    const text = extractDocumentCompositionEndText(event)
    documentCompositionActiveRef.current = false
    setCompositionActive(false)
    documentCompositionJustEndedRef.current = true
    const session = documentCompositionSessionRef.current
    if (session) {
      session.ended = true
      session.commitText = text || null
    }
    if (!text) {
      documentCompositionCommitTextRef.current = null
      if (session?.started) finishDocumentCompositionSession(session)
      else if (!session) sourceCommands.cancelComposition()
      return
    }

    documentCompositionCommitTextRef.current = text
    if (session?.started) finishDocumentCompositionSession(session)
    else if (!session) {
      scheduleDocumentInput(
        () => commitComposition(text),
        () => insertSourceLensText(text)
      )
    }
  }

  function handleDocumentCompositionUpdate(
    event: ReactCompositionEvent<HTMLElement>
  ): void {
    if (
      !documentCompositionActiveRef.current ||
      !event.data
    ) {
      return
    }

    updateDocumentCompositionSession(event.data)
  }

  function handleDocumentInputBridgeInput(
    event: ReactFormEvent<HTMLTextAreaElement>
  ): void {
    const nativeEvent = event.nativeEvent as InputEvent
    const inputType = typeof nativeEvent.inputType === 'string' ? nativeEvent.inputType : ''
    if (shouldUpdateDocumentCompositionPreview({
      compositionActive: documentCompositionActiveRef.current,
      nativeIsComposing: nativeEvent.isComposing
    })) {
      const text = extractDocumentInputBridgeText(event)
      updateDocumentCompositionSession(text)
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
        (!hasSourceLensInput() && isPendingAnchoredSourceLensTriggerKey(resolution.text)))
    ) {
      return
    }

    if (resolution.action === 'cancel-composition') {
      documentCompositionActiveRef.current = false
      setCompositionActive(false)
      const session = documentCompositionSessionRef.current
      if (session) {
        session.ended = true
        session.commitText = null
        if (session.started) finishDocumentCompositionSession(session)
      } else {
        sourceCommands.cancelComposition()
      }
      return
    }

    if (
      resolution.action === 'ignore' ||
      resolution.action === 'dedupe-composition-commit'
    ) {
      return
    }

    if (resolution.action === 'commit-composition') {
      documentCompositionActiveRef.current = false
      setCompositionActive(false)
      const session = documentCompositionSessionRef.current
      if (session) {
        session.ended = true
        session.commitText = resolution.text
        if (session.started) finishDocumentCompositionSession(session)
      } else {
        scheduleDocumentInput(
          () => commitComposition(resolution.text),
          () => insertSourceLensText(resolution.text)
        )
      }
      return
    }
    scheduleDocumentInput(
      () => insertText(resolution.text),
      () => insertSourceLensText(resolution.text)
    )
  }

  function updateDocumentCompositionSession(text: string): void {
    const session = documentCompositionSessionRef.current
    if (session) {
      session.latestText = text
      if (session.started && session.owner === 'document') {
        sourceCommands.updateComposition(text)
      }
      return
    }
    sourceCommands.updateComposition(text)
  }

  function finishDocumentCompositionSession(
    session: ScheduledDocumentComposition
  ): void {
    if (!session.started || !session.ended) return
    session.started = false
    if (documentCompositionSessionRef.current === session) {
      documentCompositionSessionRef.current = null
    }
    if (session.owner === 'source-lens') {
      if (session.commitText) insertSourceLensText(session.commitText)
      return
    }
    if (session.commitText) {
      commitComposition(session.commitText)
    } else {
      sourceCommands.cancelComposition()
    }
  }

  return {
    compositionActive,
    hasPendingComposition: () => documentCompositionActiveRef.current || documentCompositionSessionRef.current !== null,
    handleDocumentKeyDown,
    handleDocumentCompositionStart,
    handleDocumentCompositionUpdate,
    handleDocumentCompositionEnd,
    handleDocumentInputBridgeInput
  }
}

interface ScheduledDocumentComposition {
  id: number
  started: boolean
  owner: 'unresolved' | 'document' | 'source-lens'
  latestText: string
  ended: boolean
  commitText: string | null
}
