import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import type { JSX } from 'react'

import { useI18n } from '../app/locale'
import type { ExternalEditTransitionPreviewPatch } from '../editor/state'

export function ExternalEditTransitionStatus({
  transition
}: {
  transition: ExternalEditTransitionPreviewPatch
}): JSX.Element {
  const { t } = useI18n()
  const progress = transition.phaseCount > 0
    ? `${Math.min(transition.phaseIndex + 1, transition.phaseCount)}/${transition.phaseCount}`
    : null
  const phaseLabel = transition.phase === 'preparing'
    ? t('externalEdit.preparing')
    : transition.phase === 'remove'
      ? t('externalEdit.removing')
      : transition.typing
        ? t('externalEdit.typing')
        : t('externalEdit.adding')

  return (
    <div
      className="externalEditTransitionShield"
      data-phase={transition.phase}
      data-testid="external-edit-transition"
    >
      <div className="externalEditTransitionStatus" role="status" aria-live="polite">
        <IconSparkles size={16} stroke={1.8} aria-hidden="true" />
        <span>{phaseLabel}</span>
        {progress ? <span className="externalEditTransitionProgress">{progress}</span> : null}
      </div>
    </div>
  )
}
