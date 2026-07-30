import type { JSX } from 'react'

import type { EditorState } from '../editor/state'
import { useI18n } from '../app/locale'

export function PreviewFallback({
  previewKind,
  compileStatus,
  compileError
}: {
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
    <article className="previewLoading" data-testid="preview-loading" role="status">
      <strong>{t('status.loading')}</strong>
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
