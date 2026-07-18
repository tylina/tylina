import type { JSX } from 'react'

import type { EditorState } from '../editor/state'
import { useI18n } from '../app/locale'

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
  const { t } = useI18n()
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
        <strong>{t('status.previewFailed')}</strong>
        <span>{compileError ?? t('status.previewFailedDetail')}</span>
      </article>
    ) : (
      <article className="previewLoading" data-testid="preview-loading" role="status">
        <div className="previewProgress" role="progressbar" aria-label={t('status.loading')}>
          <span />
        </div>
        <strong>{t('status.loading')}</strong>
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
