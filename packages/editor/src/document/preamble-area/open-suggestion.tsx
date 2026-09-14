import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import type { JSX } from 'react'

import { useI18n } from '../../app/locale'
import { SuggestionNotice } from '../../app/suggestion-notice'

export function DocumentPreambleOpenSuggestion({
  visible,
  onOpen,
  onStay
}: {
  visible: boolean
  onOpen(): void
  onStay(): void
}): JSX.Element | null {
  const { t } = useI18n()
  if (!visible) return null

  return (
    <SuggestionNotice
      data-preamble-open-suggestion
      icon={<IconCode size={17} stroke={1.8} aria-hidden="true" />}
      message={t('preamble.openPrompt.message')}
    >
      <button
        data-primary
        data-preamble-open-suggestion-action="open"
        type="button"
        onClick={onOpen}
      >
        {t('preamble.openPrompt.open')}
      </button>
      <button
        data-preamble-open-suggestion-action="stay"
        type="button"
        onClick={onStay}
      >
        {t('preamble.openPrompt.stay')}
      </button>
    </SuggestionNotice>
  )
}
