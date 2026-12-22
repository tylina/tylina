import IconAlertTriangle from '@tabler/icons-react/dist/esm/icons/IconAlertTriangle.mjs'
import IconArchive from '@tabler/icons-react/dist/esm/icons/IconArchive.mjs'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconShieldCheck from '@tabler/icons-react/dist/esm/icons/IconShieldCheck.mjs'
import IconShieldX from '@tabler/icons-react/dist/esm/icons/IconShieldX.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import { useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import { flushSync } from 'react-dom'

import {
  createManagedSkillKey,
  MAX_MANAGED_SKILL_ARCHIVE_BYTES,
  type ManagedSkillContentReview,
  type ManagedSkillDescriptor,
  type ManagedSkillIdentity,
  type ManagedSkillInstallReview,
  type ManagedSkillScope,
  type ManagedSkillsApi
} from '@tylina/editor-host/managed-skills'
import { useI18n } from '../app/locale'
import { useManagedSkillSettings } from './managed-skills-state'

export function ManagedSkillSettingsItem({
  api,
  workspaceRootPath
}: {
  api?: ManagedSkillsApi
  workspaceRootPath: string
}): JSX.Element {
  const { t } = useI18n()
  const state = useManagedSkillSettings({ api, workspaceRootPath })
  const fileRef = useRef<HTMLInputElement>(null)
  const [archivePickerOpen, setArchivePickerOpen] = useState(false)
  useEffect(() => {
    if (!archivePickerOpen) return
    const input = fileRef.current
    if (!input) return
    const closePicker = (): void => setArchivePickerOpen(false)
    input.addEventListener('cancel', closePicker)
    return () => input.removeEventListener('cancel', closePicker)
  }, [archivePickerOpen])
  const [scope, setScope] = useState<ManagedSkillScope>('user')
  const [review, setReview] = useState<ManagedSkillInstallReview | null>(null)
  const [trustReview, setTrustReview] = useState<ManagedSkillContentReview | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)

  const run = async <T,>(id: string, operation: () => Promise<T>): Promise<T | null> => {
    if (pending) return null
    setPending(id)
    setError(null)
    try {
      return await operation()
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : String(nextError))
      return null
    } finally {
      setPending(null)
    }
  }

  const selectArchive = async (file: File): Promise<void> => {
    const result = await run('prepare', async () => {
      if (file.size <= 0 || file.size > MAX_MANAGED_SKILL_ARCHIVE_BYTES) {
        throw new Error(t('settings.skillArchiveSize'))
      }
      return state.prepare({
        scope,
        workspaceRootPath,
        archiveFileName: file.name,
        bytes: new Uint8Array(await file.arrayBuffer())
      })
    })
    if (result) setReview(result)
  }

  const commit = async (trust: boolean): Promise<void> => {
    if (!review) return
    const result = await run('commit', () => state.commit({
      reviewId: review.reviewId,
      trust
    }))
    if (result) setReview(null)
  }

  const confirmTrust = async (): Promise<void> => {
    if (!trustReview) return
    const result = await run('trust-review', () => state.setTrust({
      ...identity(trustReview),
      revision: trustReview.revision,
      trusted: true
    }))
    if (result) setTrustReview(null)
  }
  const visibleError = error ?? (
    state.status === 'error' && state.skills.length > 0 ? state.error : null
  )

  return (
    <article className="appSettingsManagedSkills" data-settings-managed-skills>
      <header>
        <span className="appSettingsItemIcon" aria-hidden="true">
          <IconArchive size={17} stroke={1.65} />
        </span>
        <span className="appSettingsItemText">
          <strong>{t('settings.managedSkills')}</strong>
          <small>{t('settings.managedSkillsDescription')}</small>
        </span>
        {api ? (
          <span className="appSettingsManagedSkillInstall">
            <label>
              <span className="srOnly">{t('settings.skillInstallScope')}</span>
              <select
                value={scope}
                disabled={Boolean(pending || review || trustReview)}
                onChange={(event) => setScope(event.currentTarget.value as ManagedSkillScope)}
              >
                <option value="user">{t('settings.skillScopeUser')}</option>
                <option value="workspace">{t('settings.skillScopeWorkspace')}</option>
              </select>
            </label>
            <button
              type="button"
              disabled={Boolean(pending || review || trustReview)}
              onClick={() => {
                // The desktop owns its native picker and bounded file read.
                // Only the browser fallback uses a transient HTML file input.
                if (api.chooseArchive) {
                  void run('prepare', () => api.chooseArchive!({ scope, workspaceRootPath }))
                    .then((result) => { if (result) setReview(result) })
                  return
                }
                // Do not create an archive picker just by visiting Settings.
                // Mount it within the user's click before opening the chooser.
                flushSync(() => setArchivePickerOpen(true))
                fileRef.current?.click()
              }}
            >
              {pending === 'prepare' ? (
                <IconLoader2 size={14} aria-hidden="true" />
              ) : (
                <IconArchive size={14} aria-hidden="true" />
              )}
              {t('settings.skillChooseZip')}
            </button>
            {archivePickerOpen ? (
              <input
                ref={fileRef}
                type="file"
                accept=".zip,application/zip"
                hidden
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  setArchivePickerOpen(false)
                  if (file) void selectArchive(file)
                }}
              />
            ) : null}
          </span>
        ) : null}
      </header>

      {!api ? (
        <p className="appSettingsManagedSkillEmpty">{t('settings.managedSkillsUnavailable')}</p>
      ) : review ? (
        <SkillReview
          review={review}
          title={t(review.operation === 'update'
            ? 'settings.skillReviewUpdate'
            : 'settings.skillReviewInstall', { name: review.id })}
          pending={pending === 'commit'}
          onCancel={() => setReview(null)}
          secondaryAction={{
            label: t('settings.skillInstallDisabled'),
            run: () => commit(false)
          }}
          primaryAction={{
            label: t('settings.skillTrustAndInstall'),
            run: () => commit(true)
          }}
        />
      ) : trustReview ? (
        <SkillReview
          review={trustReview}
          title={t('settings.skillReviewTrust', { name: trustReview.id })}
          pending={pending === 'trust-review'}
          onCancel={() => setTrustReview(null)}
          primaryAction={{
            label: t('settings.skillTrustCurrent'),
            run: confirmTrust
          }}
        />
      ) : state.status === 'loading' && state.skills.length === 0 ? (
        <p className="appSettingsManagedSkillEmpty">{t('settings.managedSkillsLoading')}</p>
      ) : state.status === 'error' && state.skills.length === 0 ? (
        <p className="appSettingsManagedSkillEmpty" role="alert">
          {state.error}
          <button type="button" onClick={state.refresh}>{t('common.retry')}</button>
        </p>
      ) : state.skills.length === 0 ? (
        <p className="appSettingsManagedSkillEmpty">{t('settings.managedSkillsEmpty')}</p>
      ) : (
        <div className="appSettingsManagedSkillList">
          {state.skills.map((skill) => {
            const skillKey = createManagedSkillKey(skill)
            return <ManagedSkillRow
              key={skillKey}
              skill={skill}
              pending={pending}
              removing={removing === skillKey}
              onSetEnabled={(enabled) => run(`enable:${skillKey}`, () =>
                state.setEnabled({ ...identity(skill), revision: skill.revision, enabled }))}
              onReview={async () => {
                const result = await run(`review:${skillKey}`, () =>
                  state.review({ ...identity(skill), revision: skill.revision }))
                if (result) setTrustReview(result)
              }}
              onRevokeTrust={() => run(`trust:${skillKey}`, () =>
                state.setTrust({ ...identity(skill), revision: skill.revision, trusted: false }))}
              onRequestRemove={() => setRemoving(skillKey)}
              onCancelRemove={() => setRemoving(null)}
              onRemove={async () => {
                const result = await run(`remove:${skillKey}`, () =>
                  state.remove({ ...identity(skill), revision: skill.revision }))
                if (result !== null) setRemoving(null)
              }}
            />
          })}
        </div>
      )}
      {visibleError ? (
        <p className="appSettingsManagedSkillError" role="alert">{visibleError}</p>
      ) : null}
    </article>
  )
}

function SkillReview({
  review,
  title,
  pending,
  onCancel,
  secondaryAction,
  primaryAction
}: {
  review: ManagedSkillContentReview | ManagedSkillInstallReview
  title: string
  pending: boolean
  onCancel(): void
  secondaryAction?: { label: string; run(): void }
  primaryAction: { label: string; run(): void }
}): JSX.Element {
  const { t } = useI18n()
  return (
    <section className="appSettingsSkillReview" aria-label={t('settings.skillReviewTitle')}>
      <header>
        <IconAlertTriangle size={17} stroke={1.7} aria-hidden="true" />
        <span>
          <strong>{title}</strong>
          <small>{review.description}</small>
        </span>
      </header>
      <dl>
        {'archiveFileName' in review ? (
          <div><dt>{t('settings.skillArchiveFile')}</dt><dd>{review.archiveFileName}</dd></div>
        ) : null}
        <div><dt>{t('settings.skillScope')}</dt><dd>{t(review.scope === 'user'
          ? 'settings.skillScopeUser'
          : 'settings.skillScopeWorkspace')}</dd></div>
      </dl>
      <div className="appSettingsSkillEntrypointReview">
        <strong>{t('settings.skillReviewEntrypoint')}</strong>
        <pre>{review.entrypointPreview}</pre>
        {review.entrypointPreviewTruncated ? (
          <small>{t('settings.skillReviewEntrypointTruncated')}</small>
        ) : null}
      </div>
      <details>
        <summary>
          <IconChevronDown size={13} aria-hidden="true" />
          {t('settings.skillFiles', {
            count: review.fileCount,
            size: formatBytes(review.totalBytes)
          })}
        </summary>
        <ul>{review.files.map((path) => <li key={path}><code>{path}</code></li>)}</ul>
      </details>
      <p>{t('settings.skillTrustWarning')}</p>
      <footer>
        <button type="button" disabled={pending} onClick={onCancel}>{t('common.cancel')}</button>
        {secondaryAction ? (
          <button type="button" disabled={pending} onClick={secondaryAction.run}>
            {secondaryAction.label}
          </button>
        ) : null}
        <button
          type="button"
          className="appSettingsSkillTrust"
          disabled={pending}
          onClick={primaryAction.run}
        >
          <IconShieldCheck size={14} aria-hidden="true" />
          {primaryAction.label}
        </button>
      </footer>
    </section>
  )
}

function ManagedSkillRow({
  skill,
  pending,
  removing,
  onSetEnabled,
  onReview,
  onRevokeTrust,
  onRequestRemove,
  onCancelRemove,
  onRemove
}: {
  skill: ManagedSkillDescriptor
  pending: string | null
  removing: boolean
  onSetEnabled(enabled: boolean): void
  onReview(): void
  onRevokeTrust(): void
  onRequestRemove(): void
  onCancelRemove(): void
  onRemove(): void
}): JSX.Element {
  const { t } = useI18n()
  const trusted = skill.trusted
  const busy = pending !== null
  return (
    <section
      className="appSettingsManagedSkillRow"
      data-managed-skill={createManagedSkillKey(skill)}
    >
      <header>
        <span>
          <strong>{skill.id}</strong>
          <small>{skill.description}</small>
        </span>
        <em data-state={trusted ? (skill.enabled ? 'enabled' : 'disabled') : 'review'}>
          {t(!trusted
            ? 'settings.skillReviewRequired'
            : skill.enabled
              ? 'settings.skillEnabled'
              : 'settings.skillDisabled')}
        </em>
      </header>
      <div className="appSettingsManagedSkillMeta">
        <span>{t(skill.scope === 'user'
          ? 'settings.skillScopeUser'
          : 'settings.skillScopeWorkspace')}</span>
        <span>{t('settings.skillFiles', {
          count: skill.fileCount,
          size: formatBytes(skill.totalBytes)
        })}</span>
      </div>
      <div className="appSettingsManagedSkillActions">
        <button
          type="button"
          role="switch"
          className="appSettingsSwitch"
          aria-checked={skill.enabled}
          aria-label={t('settings.skillEnable')}
          disabled={busy || !trusted}
          onClick={() => onSetEnabled(!skill.enabled)}
        ><span /></button>
        <button type="button" disabled={busy} onClick={trusted ? onRevokeTrust : onReview}>
          {trusted ? (
            <IconShieldX size={14} aria-hidden="true" />
          ) : (
            <IconShieldCheck size={14} aria-hidden="true" />
          )}
          {t(trusted ? 'settings.skillRevokeTrust' : 'settings.skillReview')}
        </button>
        <button type="button" disabled={busy} onClick={onRequestRemove}>
          <IconTrash size={14} aria-hidden="true" />
          {t('settings.skillRemove')}
        </button>
      </div>
      {removing ? (
        <div className="appSettingsManagedSkillRemove">
          <p>{t('settings.skillRemoveConfirm', { name: skill.id })}</p>
          <button type="button" disabled={busy} onClick={onCancelRemove}>{t('common.cancel')}</button>
          <button type="button" disabled={busy} onClick={onRemove}>{t('settings.skillRemove')}</button>
        </div>
      ) : null}
    </section>
  )
}

function identity(skill: ManagedSkillIdentity) {
  return {
    scope: skill.scope,
    id: skill.id,
    workspaceRootPath: skill.workspaceRootPath
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
}
