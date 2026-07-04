import { useEffect, useRef } from 'react'
import type { JSX } from 'react'

import { createSourceLensOverlayAnchor, type EditorState } from './editor-state'
import { applySourceLensTextInput, type SourceLensTextSelection } from './source-lens'

export function SourceLensButton({
  anchorBox,
  pageSize,
  onOpenSourceLens
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  onOpenSourceLens: () => void
}): JSX.Element {
  const anchor = createSourceLensOverlayAnchor({ box: anchorBox, pageSize })

  return (
    <button
      className="sourceLensButton"
      data-testid="source-lens-button"
      data-source-lens-horizontal={anchor.horizontalPlacement}
      data-source-lens-vertical={anchor.verticalPlacement}
      type="button"
      title="Edit source range"
      aria-label="Edit selected source range"
      style={{
        left: `${anchor.leftPercent}%`,
        top: `${anchor.topPercent}%`
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onOpenSourceLens()
      }}
    >
      {'{}'}
    </button>
  )
}

export function SourceLensEditor({
  anchorBox,
  pageSize,
  value,
  initialSelection,
  commitOnEnter,
  compileError,
  canCommit,
  onChange,
  onCommit,
  onCancel
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  value: string
  initialSelection?: SourceLensTextSelection
  commitOnEnter?: boolean
  compileError: string | null
  canCommit: boolean
  onChange: (value: string) => void
  onCommit: () => void
  onCancel: () => void
}): JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const pendingSelectionRef = useRef<SourceLensTextSelection | null>(null)
  const anchor = createSourceLensOverlayAnchor({ box: anchorBox, pageSize })

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) {
      return
    }

    textarea.focus()
    if (initialSelection) {
      textarea.setSelectionRange(initialSelection.start, initialSelection.end)
      return
    }

    textarea.select()
  }, [initialSelection])

  useEffect(() => {
    const selection = pendingSelectionRef.current
    const textarea = textareaRef.current
    if (!selection || !textarea) {
      return
    }

    pendingSelectionRef.current = null
    textarea.setSelectionRange(selection.start, selection.end)
  }, [value])

  return (
    <form
      className="sourceLens"
      data-testid="source-lens"
      data-source-lens-horizontal={anchor.horizontalPlacement}
      data-source-lens-vertical={anchor.verticalPlacement}
      style={{
        left: `${anchor.leftPercent}%`,
        top: `${anchor.topPercent}%`
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onSubmit={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (canCommit) {
          onCommit()
        }
      }}
    >
      <textarea
        className="sourceLensTextarea"
        data-testid="source-lens-textarea"
        ref={textareaRef}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
            return
          }

          if (event.key === 'Enter' && event.metaKey) {
            event.preventDefault()
            const nextInput = applySourceLensTextInput({
              value: event.currentTarget.value,
              selection: {
                start: event.currentTarget.selectionStart,
                end: event.currentTarget.selectionEnd
              },
              text: '\n'
            })
            pendingSelectionRef.current = nextInput.selection
            onChange(nextInput.value)
            return
          }

          if (event.key === 'Enter' && event.shiftKey) {
            return
          }

          if (
            event.key === 'Enter' &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            commitOnEnter
          ) {
            event.preventDefault()
            if (canCommit) {
              onCommit()
            }
            return
          }
        }}
      />
      {compileError ? (
        <p className="sourceLensError" data-testid="source-lens-error">
          {compileError}
        </p>
      ) : null}
      <div className="sourceLensActions">
        <button
          className="sourceLensAction"
          disabled={!canCommit}
          type="submit"
          title="Commit"
          aria-label="Commit source lens edit"
        >
          &gt;
        </button>
        <button
          className="sourceLensAction"
          type="button"
          title="Cancel"
          aria-label="Cancel source lens edit"
          onClick={onCancel}
        >
          x
        </button>
      </div>
    </form>
  )
}
