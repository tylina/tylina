// Opt-in probe UI only. The shared repository still owns the Monaco text model;
// this accessible native control does not instantiate a Monaco view or worker.
import { useEffect, useRef, useState } from 'react'
import type { MonacoSourceEditorProps } from '../../../packages/editor/src/source-editor/monaco/ui'
import { sourceEditRange } from '../../../integrations/mcp-app/experimental/source-edit-range.mjs'

export function MonacoSourceEditor({ model, onActivate, onCompositionStart,
  onCompositionEnd, onUndo, onRedo, onSelectSourceRange }: MonacoSourceEditorProps) {
  const input = useRef<HTMLTextAreaElement>(null)
  const [value, setValue] = useState(() => model.getValue())
  useEffect(() => {
    if (model.isDisposed()) return
    setValue(model.getValue())
    const subscription = model.onDidChangeContent(() => setValue(model.getValue()))
    return () => subscription.dispose()
  }, [model])
  const select = () => {
    const textarea = input.current
    if (textarea) onSelectSourceRange({ start: textarea.selectionStart, end: textarea.selectionEnd })
  }
  return <textarea ref={input} aria-label="Draft source (plain text)" spellCheck={false}
    style={{ width: '100%', height: '100%', resize: 'none', padding: 8, fontFamily: 'monospace' }}
    value={value} onFocus={onActivate} onSelect={select}
    onCompositionStart={onCompositionStart} onCompositionEnd={onCompositionEnd}
    onKeyDown={event => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z') return
      event.preventDefault()
      if (event.shiftKey) onRedo()
      else onUndo()
    }}
    onChange={event => {
      if (model.isDisposed()) return
      const next = event.currentTarget.value
      const edit = sourceEditRange(model.getValue(), next)
      if (!edit) return
      const start = model.getPositionAt(edit.start), end = model.getPositionAt(edit.end)
      model.pushStackElement()
      model.pushEditOperations([], [{ range: {
        startLineNumber: start.lineNumber, startColumn: start.column,
        endLineNumber: end.lineNumber, endColumn: end.column
      }, text: edit.text }], () => null)
      model.pushStackElement()
      setValue(model.getValue())
      select()
    }} />
}
