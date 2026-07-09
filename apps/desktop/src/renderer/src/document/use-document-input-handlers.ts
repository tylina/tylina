import { useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type {
  ClipboardEvent as ReactClipboardEvent,
  CompositionEvent as ReactCompositionEvent,
  FormEvent as ReactFormEvent
} from 'react'

import {
  applyDocumentCompositionCancel,
  applyDocumentCompositionCommit,
  applyDocumentCompositionPreview,
  applyDocumentCut,
  applyDocumentPaste,
  applyDocumentTextInput,
  createSelectedSourceText,
  type EditorState,
  type SourceSelection
} from '../editor/state'
import {
  extractDocumentCompositionEndText,
  extractDocumentInputBridgeText,
  resolveDocumentInputBridgeNonComposingInput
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
  handleDocumentCompositionEnd(event: ReactCompositionEvent<HTMLElement>): void
  handleDocumentInputBridgeInput(event: ReactFormEvent<HTMLTextAreaElement>): void
}

export function useDocumentInputHandlers({
  editorState,
  setEditorState,
  sourceSelection,
  pendingAnchoredSourceLensTriggerRef
}: {
  editorState: EditorState
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceSelection: SourceSelection | null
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
    setEditorState((currentState) => applyDocumentPaste(currentState, text))
  }

  function handleDocumentCopy(event: ReactClipboardEvent<HTMLElement>): void {
    const text = createSelectedSourceText({
      source: editorState.source,
      mainFilePath: editorState.workspace.mainFilePath,
      selectedSourceRange: editorState.selectedSourceRange
    })
    if (!text) {
      return
    }

    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
  }

  function handleDocumentCut(event: ReactClipboardEvent<HTMLElement>): void {
    const text = createSelectedSourceText({
      source: editorState.source,
      mainFilePath: editorState.workspace.mainFilePath,
      selectedSourceRange: editorState.selectedSourceRange
    })
    if (!text) {
      return
    }

    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
    setEditorState((currentState) => applyDocumentCut(currentState))
  }

  function handleDocumentCompositionStart(): void {
    documentCompositionActiveRef.current = true
    documentCompositionCommitTextRef.current = null
    documentCompositionJustEndedRef.current = false
  }

  function handleDocumentCompositionEnd(event: ReactCompositionEvent<HTMLElement>): void {
    const text = extractDocumentCompositionEndText(event)
    documentCompositionActiveRef.current = false
    documentCompositionJustEndedRef.current = true
    if (!text) {
      documentCompositionCommitTextRef.current = null
      setEditorState((currentState) => applyDocumentCompositionCancel(currentState))
      return
    }

    documentCompositionCommitTextRef.current = text
    setEditorState((currentState) => applyDocumentCompositionCommit(currentState, text))
  }

  function handleDocumentInputBridgeInput(
    event: ReactFormEvent<HTMLTextAreaElement>
  ): void {
    const nativeEvent = event.nativeEvent as InputEvent
    if (nativeEvent.isComposing) {
      const text = extractDocumentInputBridgeText(event)
      setEditorState((currentState) => applyDocumentCompositionPreview(currentState, text))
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
      setEditorState((currentState) => applyDocumentCompositionCancel(currentState))
      return
    }

    if (
      resolution.action === 'ignore' ||
      resolution.action === 'dedupe-composition-commit'
    ) {
      return
    }

    setEditorState((currentState) => {
      if (resolution.action === 'commit-composition') {
        return applyDocumentCompositionCommit(currentState, resolution.text)
      }

      return applyDocumentTextInput(currentState, resolution.text)
    })
  }

  return {
    handleDocumentPaste,
    handleDocumentCopy,
    handleDocumentCut,
    handleDocumentCompositionStart,
    handleDocumentCompositionEnd,
    handleDocumentInputBridgeInput
  }
}
