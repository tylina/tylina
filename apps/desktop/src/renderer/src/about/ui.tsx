import type { JSX } from 'react'
import IconInfoCircle from '@tabler/icons-react/dist/esm/icons/IconInfoCircle.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import appIconUrl from '../../../../resources/icons/app.svg?url'
import { HELP_EXTERNAL_URLS } from '../../../shared/help-documents'
import type { ApplicationUpdateApi } from '../../../shared/application-update'
import { useI18n } from '../app/locale'
import { AboutUpdateControl } from '../application-update/ui'

export function AboutModal({
  version,
  updateApi,
  onClose
}: {
  version: string | null
  updateApi?: ApplicationUpdateApi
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
          <img className="aboutIcon" src={appIconUrl} alt="" aria-hidden="true" />
          <div className="aboutDetails">
            <strong>Tylina</strong>
            <p>{t('about.description')}</p>
            <p className="aboutTypstVersion">
              {t('about.typstVersion', { version: __TYLINA_TYPST_VERSION__ })}
            </p>
            <p className="aboutCopyright">{t('about.copyright')}</p>
            <nav className="aboutLinks" aria-label={t('menu.about')}>
              <a href={HELP_EXTERNAL_URLS.website} target="_blank" rel="noreferrer">
                {t('help.website')}
              </a>
              <a href={HELP_EXTERNAL_URLS.feedback} target="_blank" rel="noreferrer">
                {t('help.feedback')}
              </a>
            </nav>
            <AboutUpdateControl api={updateApi} />
          </div>
        </div>
      </section>
    </div>
  )
}
