import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { useDialogFocus } from '../app/use-dialog-focus'
import { useGitLocale } from './locale'

export function GitPullPreparing({ returnFocus, onCancel }: {
  returnFocus: HTMLElement | null
  onCancel(): void
}) {
  const t = useGitLocale()
  const ref = useRef<HTMLElement>(null)
  useDialogFocus(true, ref, onCancel, returnFocus)
  return createPortal(<div className="editorToolOverlay">
    <section className="editorToolWindow gitPullPreparing gitModal" ref={ref}
      role="dialog" aria-modal="true" aria-label={t.preparingPull}>
      <header><strong>{t.preparingPull}</strong></header>
      <div className="gitPullPreparingBody" role="status">
        <span aria-hidden="true" className="gitProgress" />
        <p>{t.preparingPullHint}</p>
      </div>
      <footer><span />
        <button type="button" data-dialog-autofocus onClick={onCancel}>{t.cancel}</button>
      </footer>
    </section>
  </div>, document.body)
}
