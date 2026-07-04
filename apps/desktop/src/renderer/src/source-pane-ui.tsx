import { useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'

import { createSourcePaneSelectionScrollTop, type SourceSelection } from './editor-state'
import type { SourceEditorDocument } from './source-editor-model'

export function SourcePane({
  sourceDocument,
  source,
  sourceSelection,
  isActive,
  onActivate,
  onChange,
  onSelectSourceRange
}: {
  sourceDocument: SourceEditorDocument
  source: string
  sourceSelection: SourceSelection | null
  isActive: boolean
  onActivate: () => void
  onChange: (nextSource: string) => void
  onSelectSourceRange: (selection: SourceSelection) => void
}): JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [sourcePaneScroll, setSourcePaneScroll] = useState({ scrollLeft: 0, scrollTop: 0 })

  function emitSourceSelection(textarea: HTMLTextAreaElement): void {
    onSelectSourceRange({
      start: textarea.selectionStart,
      end: textarea.selectionEnd
    })
  }

  function emitSourceSelectionAfterNativeUpdate(textarea: HTMLTextAreaElement): void {
    window.requestAnimationFrame(() => emitSourceSelection(textarea))
  }

  function updateSourcePaneScroll(textarea: HTMLTextAreaElement): void {
    setSourcePaneScroll((currentScroll) => {
      if (
        currentScroll.scrollLeft === textarea.scrollLeft &&
        currentScroll.scrollTop === textarea.scrollTop
      ) {
        return currentScroll
      }

      return {
        scrollLeft: textarea.scrollLeft,
        scrollTop: textarea.scrollTop
      }
    })
  }

  useEffect(() => {
    if (!sourceSelection) {
      return
    }

    const textarea = textareaRef.current
    if (!textarea) {
      return
    }

    if (isActive) {
      textarea.focus()
    }
    textarea.setSelectionRange(sourceSelection.start, sourceSelection.end)
    textarea.scrollTop = createSourcePaneSelectionScrollTop({
      source,
      selection: sourceSelection,
      ...createSourcePaneScrollMetrics(textarea)
    })
    updateSourcePaneScroll(textarea)
  }, [isActive, source, sourceSelection?.start, sourceSelection?.end])

  return (
    <div
      className="sourcePaneShell"
      data-active={isActive ? 'true' : 'false'}
      data-source-uri={sourceDocument.uri}
      data-source-language={sourceDocument.languageId}
      data-source-version={sourceDocument.version}
    >
      <div className="sourcePaneMirrorViewport" aria-hidden="true">
        <pre
          className="sourcePaneMirror"
          style={{
            transform: `translate(${-sourcePaneScroll.scrollLeft}px, ${-sourcePaneScroll.scrollTop}px)`
          }}
        >
          {renderSourcePaneMirrorContent({ source, sourceSelection })}
        </pre>
      </div>
      <textarea
        className="sourcePane"
        ref={textareaRef}
        spellCheck={false}
        value={source}
        onFocus={onActivate}
        onPointerDown={onActivate}
        onPointerMove={(event) => {
          if ((event.buttons & 1) !== 1) {
            return
          }

          onActivate()
          emitSourceSelectionAfterNativeUpdate(event.currentTarget)
        }}
        onScroll={(event) => updateSourcePaneScroll(event.currentTarget)}
        onChange={(event) => {
          onActivate()
          onChange(event.currentTarget.value)
        }}
        onKeyDown={(event) => {
          onActivate()
          emitSourceSelectionAfterNativeUpdate(event.currentTarget)
        }}
        onKeyUp={(event) => {
          onActivate()
          emitSourceSelection(event.currentTarget)
        }}
        onMouseUp={(event) => {
          onActivate()
          emitSourceSelection(event.currentTarget)
        }}
        onSelect={(event) => emitSourceSelection(event.currentTarget)}
      />
    </div>
  )
}

function renderSourcePaneMirrorContent({
  source,
  sourceSelection
}: {
  source: string
  sourceSelection: SourceSelection | null
}): JSX.Element | string {
  if (!sourceSelection) {
    return source
  }

  const start = Math.max(0, Math.min(sourceSelection.start, source.length))
  const end = Math.max(start, Math.min(sourceSelection.end, source.length))
  if (start === end) {
    return (
      <>
        {source.slice(0, start)}
        <span className="sourcePaneMirrorCaret" aria-hidden="true" />
        {source.slice(start)}
      </>
    )
  }

  return (
    <>
      {source.slice(0, start)}
      <mark>{source.slice(start, end)}</mark>
      {source.slice(end)}
    </>
  )
}

function createSourcePaneScrollMetrics(textarea: HTMLTextAreaElement): {
  currentScrollTop: number
  clientHeight: number
  lineHeight: number
  paddingTop: number
  paddingBottom: number
} {
  const styles = window.getComputedStyle(textarea)
  const fontSize = parseCssPixels(styles.fontSize, 14)
  const lineHeight = parseCssPixels(styles.lineHeight, fontSize * 1.62)

  return {
    currentScrollTop: textarea.scrollTop,
    clientHeight: textarea.clientHeight,
    lineHeight,
    paddingTop: parseCssPixels(styles.paddingTop, 0),
    paddingBottom: parseCssPixels(styles.paddingBottom, 0)
  }
}

function parseCssPixels(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : fallback
}
