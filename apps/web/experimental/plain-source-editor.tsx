// Opt-in probe UI only. The shared repository owns the Monaco text model;
// this native control does not instantiate a Monaco view or worker.
import { useLayoutEffect, useRef } from 'react'
import type { MonacoSourceEditorProps } from '../../../packages/editor/src/source-editor/monaco/ui'
import { isRedoShortcut, isUndoShortcut } from '../../../packages/editor/src/document/keyboard-shortcuts'
import { sourceEditRange } from '../../../integrations/mcp-app/experimental/source-edit-range.mjs'

export function MonacoSourceEditor({ model, sourceSelection, isActive, onActivate,
  onCompositionStart, onCompositionEnd, onUndo, onRedo, onSelectSourceRange }: MonacoSourceEditorProps) {
  const input = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const callbacks = useRef({ onCompositionEnd, onSelectSourceRange })
  callbacks.current = { onCompositionEnd, onSelectSourceRange }
  const select = () => {
    const textarea = input.current
    if (textarea && !composing.current && textarea.matches(':focus'))
      callbacks.current.onSelectSourceRange({ start: textarea.selectionStart, end: textarea.selectionEnd })
  }
  const applyInput = (next: string) => {
    if (model.isDisposed()) return
    const edit = sourceEditRange(model.getValue(), next)
    if (!edit) return
    const start = model.getPositionAt(edit.start), end = model.getPositionAt(edit.end)
    model.pushEditOperations([], [{ range: {
      startLineNumber: start.lineNumber, startColumn: start.column,
      endLineNumber: end.lineNumber, endColumn: end.column
    }, text: edit.text }], () => null)
  }
  useLayoutEffect(() => {
    if (model.isDisposed()) return
    const textarea = input.current!
    const sync = () => {
      if (composing.current) return
      const value = model.getValue()
      if (textarea.value === value) return
      const { selectionStart, selectionEnd, selectionDirection } = textarea
      textarea.value = value
      textarea.setSelectionRange(selectionStart, selectionEnd, selectionDirection)
    }
    sync()
    const subscription = model.onDidChangeContent(sync)
    return () => {
      subscription.dispose()
      if (composing.current) {
        composing.current = false
        if (!model.isDisposed()) {
          model.pushStackElement()
          callbacks.current.onCompositionEnd()
        }
      }
    }
  }, [model])
  useLayoutEffect(() => {
    // Inactive source follows visual selection without stealing keyboard focus.
    const textarea = input.current
    if (textarea && sourceSelection && !isActive && !composing.current)
      textarea.setSelectionRange(sourceSelection.start, sourceSelection.end)
  }, [sourceSelection, isActive, model])
  return <textarea ref={input} aria-label="Draft source (plain text)" spellCheck={false}
    style={{ width: '100%', height: '100%', resize: 'none', padding: 8, fontFamily: 'monospace' }}
    defaultValue={model.getValue()} onFocus={onActivate} onSelect={select}
    onCompositionStart={() => {
      if (composing.current || model.isDisposed()) return
      model.pushStackElement()
      composing.current = true
      onCompositionStart()
    }}
    onCompositionEnd={() => queueMicrotask(() => {
      // The browser may deliver the final input event at compositionend.
      if (!composing.current || model.isDisposed()) return
      const textarea = input.current
      if (textarea) applyInput(textarea.value)
      composing.current = false
      model.pushStackElement()
      callbacks.current.onCompositionEnd()
      select()
    })}
    onKeyDown={event => {
      if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
      const direction = isUndoShortcut(event) ? 'undo' : isRedoShortcut(event) ? 'redo' : null
      if (!direction) return
      event.preventDefault()
      if (direction === 'redo') onRedo()
      else onUndo()
    }}
    onChange={event => {
      if (model.isDisposed()) return
      // Keep interim IME text solely in the native input. Commit it once,
      // at compositionend, so the remote renderer sees only committed text.
      if (composing.current) return
      model.pushStackElement()
      applyInput(event.currentTarget.value)
      model.pushStackElement()
      select()
    }} />
}
