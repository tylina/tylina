import type { JSX } from 'react'
import { IconInfoCircle, IconX } from '@tabler/icons-react'

import { useI18n } from '../app/locale'

export function AboutModal({
  version,
  onClose
}: {
  version: string | null
  onClose: () => void
}): JSX.Element | null {
  const { t } = useI18n()
  if (version === null) return null

  return (
    <div className="editorToolOverlay" role="presentation" onMouseDown={onClose}>
      <section
        className="editorToolWindow aboutTool"
        role="dialog"
        aria-modal="true"
        aria-label={t('menu.about')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="editorToolHeader">
          <span><IconInfoCircle size={18} stroke={1.7} aria-hidden="true" /></span>
          <div><h2>{t('menu.about')}</h2><p>{t('about.version', { version })}</p></div>
          <button type="button" aria-label={t('common.close')} onClick={onClose}>
            <IconX size={17} stroke={1.8} />
          </button>
        </header>
        <div className="aboutBody">
          <div className="aboutMark" aria-hidden="true">T</div>
          <div><strong>Tylina</strong><p>{t('about.description')}</p></div>
        </div>
      </section>
    </div>
  )
}
