import type { JSX } from 'react'

import type { EditorState } from '../editor/state'

export function PreviewFallback({
  lines,
  previewKind,
  compileStatus,
  compileError
}: {
  lines: string[]
  previewKind: EditorState['preview']['kind']
  compileStatus: EditorState['compileStatus']
  compileError: string | null
}): JSX.Element | null {
  if (previewKind === 'typst') {
    return null
  }

  if (previewKind === 'loading') {
    return compileStatus === 'first-render-failed' ? (
      <article
        className="previewFirstRenderError"
        data-testid="preview-first-render-error"
        role="status"
      >
        <strong>Preview failed</strong>
        <span>{compileError ?? 'Typst could not render this document.'}</span>
      </article>
    ) : (
      <article className="previewLoading" data-testid="preview-loading" role="status">
        <div className="previewProgress" role="progressbar" aria-label="Loading">
          <span />
        </div>
        <strong>Loading</strong>
      </article>
    )
  }

  return (
    <article className="page">
      {lines.map((line, index) => {
        if (line.startsWith('=')) {
          const depth = line.match(/^=+/)?.[0].length ?? 1
          const text = line.replace(/^=+\s*/, '')
          const Heading = depth > 1 ? 'h2' : 'h1'
          return <Heading key={`${index}-${line}`}>{text}</Heading>
        }

        if (line.startsWith('- ')) {
          return <p key={`${index}-${line}`}>• {line.slice(2)}</p>
        }

        return <p key={`${index}-${line}`}>{line}</p>
      })}
    </article>
  )
}

export function isInteractiveDocumentControl(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest(
      'button, input, textarea, select, [contenteditable="true"], [data-document-interactive="true"]'
    ))
  )
}
