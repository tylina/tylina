import { useEffect, useRef } from 'react'
import type { CSSProperties, JSX } from 'react'

import {
  createSourceLensOverlayAnchor,
  type DocumentArrowDirection,
  type EditorState
} from './editor-state'
import {
  applySourceLensTextInput,
  createSourceLensEnterKeyIntent,
  shouldFinishSourceLensOnBoundaryArrow,
  type SourceLensTextSelection
} from './source-lens'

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
  compileError,
  canCommit,
  onChange,
  onCommit,
  onCancel,
  onRequestFinish
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  value: string
  initialSelection?: SourceLensTextSelection
  compileError: string | null
  canCommit: boolean
  onChange: (value: string) => void
  onCommit: () => void
  onCancel: () => void
  onRequestFinish: (direction?: DocumentArrowDirection) => void
}): JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const pendingSelectionRef = useRef<SourceLensTextSelection | null>(null)
  const pointerDownInsideRef = useRef(false)
  const anchor = createSourceLensOverlayAnchor({ box: anchorBox, pageSize })
  const sourceLensLines = value.split('\n')
  const sourceLensRowCount = Math.min(8, Math.max(1, sourceLensLines.length))
  const sourceLensLongestLineLength = Math.max(
    1,
    ...sourceLensLines.map((line) => line.length)
  )
  const sourceLensWidthCh = Math.min(58, Math.max(12, sourceLensLongestLineLength + 2))
  const sourceLensSize = sourceLensRowCount === 1 && !compileError ? 'inline' : 'block'
  const sourceLensStyle: CSSProperties & { '--source-lens-width-ch': string } = {
    left: `${anchor.leftPercent}%`,
    top: `${anchor.topPercent}%`,
    '--source-lens-width-ch': `${sourceLensWidthCh}ch`
  }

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
      data-source-lens-size={sourceLensSize}
      data-source-lens-vertical={anchor.verticalPlacement}
      style={sourceLensStyle}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget
        if (
          pointerDownInsideRef.current ||
          (nextTarget instanceof Node && event.currentTarget.contains(nextTarget))
        ) {
          return
        }

        onRequestFinish()
      }}
      onPointerDown={(event) => {
        pointerDownInsideRef.current = true
        window.setTimeout(() => {
          pointerDownInsideRef.current = false
        }, 0)
        event.stopPropagation()
      }}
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
        rows={sourceLensRowCount}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          const sourceLensEnterIntent = createSourceLensEnterKeyIntent({
            key: event.key,
            altKey: event.altKey,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            shiftKey: event.shiftKey
          })
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
            return
          }

          if (
            (event.key === 'ArrowLeft' ||
              event.key === 'ArrowRight' ||
              event.key === 'ArrowUp' ||
              event.key === 'ArrowDown') &&
            shouldFinishSourceLensOnBoundaryArrow({
              value: event.currentTarget.value,
              selection: {
                start: event.currentTarget.selectionStart,
                end: event.currentTarget.selectionEnd
              },
              key: event.key
            })
          ) {
            event.preventDefault()
            onRequestFinish(createSourceLensBoundaryFinishDirection(event.key))
            return
          }

          if (event.key === 'Enter') {
            event.preventDefault()
          }

          if (sourceLensEnterIntent === 'insert-newline') {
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

          if (sourceLensEnterIntent === 'commit') {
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
          className="sourceLensAction sourceLensActionCommit"
          data-testid="source-lens-commit"
          disabled={!canCommit}
          type="submit"
          title="Commit"
          aria-label="Commit source lens edit"
        >
          <span className="sourceLensActionIcon" aria-hidden="true">
            {'✓'}
          </span>
        </button>
        <button
          className="sourceLensAction sourceLensActionCancel"
          data-testid="source-lens-cancel"
          type="button"
          title="Cancel"
          aria-label="Cancel source lens edit"
          onClick={onCancel}
        >
          <span className="sourceLensActionIcon" aria-hidden="true">
            {'×'}
          </span>
        </button>
      </div>
    </form>
  )
}

function createSourceLensBoundaryFinishDirection(
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
): DocumentArrowDirection {
  switch (key) {
    case 'ArrowLeft':
      return 'left'
    case 'ArrowRight':
      return 'right'
    case 'ArrowUp':
      return 'up'
    case 'ArrowDown':
      return 'down'
  }
}
