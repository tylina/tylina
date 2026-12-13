import { useId, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useDialogFocus } from '../app/use-dialog-focus'
import { useI18n } from '../app/locale'
import { SourceDiffView } from '../versioning/source-diff-view'
import { createSourceDiffLines } from '../versioning/source-diff'
import type { createTypstReviewSession } from './review-session'
import './review-dialog.css'

type ReviewOwner = ReturnType<typeof createTypstReviewSession>['owner']
type Offer = NonNullable<ReturnType<ReviewOwner['review']>>

type ReviewDialogProps = {
  offer: Offer
  workspaceLabel: string
  onDecision(id: string, approved: boolean): void
}

/** Only mount in the trusted Tylina editor chrome, never in a remote app's frame. */
export function ExternalEditReviewDialog(props: ReviewDialogProps) {
  return <ReviewDialog key={props.offer.id} {...props} />
}

function ReviewDialog({ offer, workspaceLabel, onDecision }: ReviewDialogProps) {
  const zh = useI18n().locale === 'zh-CN'
  const title = useId(), target = useId()
  const dialog = useRef<HTMLElement>(null)
  const decision = useRef(false)
  const lines = useMemo(() => createSourceDiffLines(offer.before, offer.after), [offer.before, offer.after])
  const canApply = lines.some((line) => line.kind === 'added' || line.kind === 'removed') &&
    !lines.some((line) => line.kind === 'unavailable')
  const resolve = (approved: boolean) => {
    if (decision.current || (approved && !canApply)) return
    decision.current = true
    onDecision(offer.id, approved)
  }
  useDialogFocus(true, dialog, () => resolve(false))

  return createPortal(<div className="editorToolOverlay">
    <section className="editorToolWindow externalEditReview" ref={dialog} role="dialog" aria-modal="true"
      aria-labelledby={title} aria-describedby={target}>
      <header>
        <h2 id={title} tabIndex={-1} data-dialog-autofocus>{zh ? '审阅外部 Agent 的修改' : 'Review external agent edit'}</h2>
        <p id={target}><bdi>{workspaceLabel}</bdi>{' / '}<bdi>{offer.file}</bdi></p>
      </header>
      <div className="externalEditReviewBody"><SourceDiffView lines={lines} /></div>
      <footer>
        <button type="button" onClick={() => resolve(false)}>{zh ? '不应用' : 'Decline'}</button>
        <button type="button" disabled={!canApply} onClick={() => resolve(true)}>{zh ? '应用修改' : 'Apply edit'}</button>
      </footer>
    </section>
  </div>, document.body)
}
