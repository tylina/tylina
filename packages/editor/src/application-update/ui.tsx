import IconDownload from '@tabler/icons-react/dist/esm/icons/IconDownload.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import { useState, type JSX } from 'react'

import type {
  ApplicationUpdateApi,
  ApplicationUpdateRelease
} from '@tylina/editor-host/application-update'
import { useI18n } from '../app/locale'

export function ApplicationUpdateNotice({
  api,
  release,
  onDismiss
}: {
  api: ApplicationUpdateApi
  release: ApplicationUpdateRelease
  onDismiss(): void
}): JSX.Element {
  const { locale, t } = useI18n()
  const [isSkipping, setIsSkipping] = useState(false)
  const [skipFailed, setSkipFailed] = useState(false)

  return (
    <aside
      className="applicationUpdateNotice"
      role="status"
      aria-label={t('update.availableTitle')}
    >
      <span className="applicationUpdateNoticeIcon" aria-hidden="true">
        <IconDownload size={17} stroke={1.8} />
      </span>
      <span className="applicationUpdateNoticeText">
        <strong>
          {t('update.availableTitle')} · {release.version}
        </strong>
        <small>
          {skipFailed
            ? t('update.skipFailed')
            : release.highlights[locale][0]}
        </small>
      </span>
      <button
        type="button"
        className="applicationUpdateNoticeClose"
        aria-label={t('common.close')}
        onClick={onDismiss}
      >
        <IconX size={15} stroke={1.8} aria-hidden="true" />
      </button>
      <span className="applicationUpdateNoticeActions">
        <a href={release.releaseNotesUrl} target="_blank" rel="noreferrer">
          {t('update.releaseNotes')}
        </a>
        <a href={release.downloadUrl} target="_blank" rel="noreferrer">
          {t('update.openWebsite')}
        </a>
        <button
          type="button"
          className="applicationUpdateNoticeSkip"
          disabled={isSkipping}
          onClick={() => {
            setIsSkipping(true)
            setSkipFailed(false)
            void api.skip(release.version).then(onDismiss).catch(() => {
              setSkipFailed(true)
              setIsSkipping(false)
            })
          }}
        >
          {isSkipping ? t('update.skipping') : t('update.skipVersion')}
        </button>
      </span>
    </aside>
  )
}

export function AboutUpdateControl({
  api
}: {
  api: ApplicationUpdateApi | undefined
}): JSX.Element | null {
  const { locale, t } = useI18n()
  const [state, setState] = useState<
    | { status: 'idle' | 'checking' | 'up-to-date' | 'error' | 'skipped' }
    | { status: 'available'; release: ApplicationUpdateRelease }
  >({ status: 'idle' })

  if (!api) return null

  const check = (): void => {
    if (state.status === 'checking') return
    setState({ status: 'checking' })
    void api.check().then(setState).catch(() => setState({ status: 'error' }))
  }

  return (
    <div className="aboutUpdateControl" data-status={state.status}>
      <button type="button" disabled={state.status === 'checking'} onClick={check}>
        <IconRefresh
          className={state.status === 'checking' ? 'isSpinning' : undefined}
          size={13}
          stroke={1.8}
          aria-hidden="true"
        />
        {state.status === 'checking'
          ? t('update.checking')
          : t('update.checkNow')}
      </button>
      {state.status === 'up-to-date' ? (
        <small>{t('update.upToDate')}</small>
      ) : state.status === 'error' ? (
        <small role="alert">{t('update.checkFailed')}</small>
      ) : state.status === 'skipped' ? (
        <small>{t('update.skipped')}</small>
      ) : state.status === 'available' ? (
        <span className="aboutUpdateAvailable">
          <small>{t('update.availableDescription', {
            version: state.release.version
          })}</small>
          <ul>
            {state.release.highlights[locale].map((highlight) => (
              <li key={highlight}>{highlight}</li>
            ))}
          </ul>
          <a href={state.release.releaseNotesUrl} target="_blank" rel="noreferrer">
            {t('update.releaseNotes')}
          </a>
          <a href={state.release.downloadUrl} target="_blank" rel="noreferrer">
            {t('update.openWebsite')}
          </a>
          <button
            type="button"
            onClick={() => {
              void api.skip(state.release.version).then(() => {
                setState({ status: 'skipped' })
              }).catch(() => setState({ status: 'error' }))
            }}
          >
            {t('update.skipVersion')}
          </button>
        </span>
      ) : null}
    </div>
  )
}
