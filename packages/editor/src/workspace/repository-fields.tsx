import { useState } from 'react'
import type { RepositoryInputPlatform } from '@tylina/editor-host/repository-input'
import { useI18n } from '../app/locale'

export function RepositoryFields({ busy, onPlatform, storage }: { storage?: 'browser' | 'filesystem'; busy: boolean; onPlatform(platform: RepositoryInputPlatform): void }) {
  const { t } = useI18n()
  const [platform, setPlatform] = useState<RepositoryInputPlatform>('link')
  const [dependenciesOnly, setDependenciesOnly] = useState(true)
  const [directory, setDirectory] = useState('')
  const [site, setSite] = useState('https://gitlab.com')
  return <>
    <div className="workspaceRepositoryPrimary">
      <div className="workspaceRepositoryPrimaryFields">
        <div className="workspaceRepositoryPlatform">
          <label>{t('links.platform')}<select name="platform" value={platform} disabled={busy}
            onChange={(event) => { const next = event.currentTarget.value as RepositoryInputPlatform; setPlatform(next); onPlatform(next) }}>
            <option value="link">{t('links.fromLink')}</option><option value="github">GitHub</option><option value="gitlab">GitLab</option>
          </select></label>
          {platform === 'gitlab' ? <label>{t('links.site')}<input name="site" type="url" required value={site} disabled={busy}
            onChange={(event) => setSite(event.currentTarget.value)} placeholder="https://gitlab.com" /></label> : null}
        </div>
        <label className="workspaceRepositoryAddress">{t(platform === 'link' ? 'links.url' : 'links.repository')}<input data-dialog-autofocus name="url" type={platform === 'link' ? 'url' : 'text'} required maxLength={4096}
          placeholder={platform === 'link' ? 'https://github.com/owner/repository' : platform === 'github' ? 'owner/repository' : 'group/project'} disabled={busy}
          onChange={(event) => {
            if (platform !== 'gitlab') return
            try { const url = new URL(event.currentTarget.value); if (url.protocol === 'https:' && !url.username && !url.password) setSite(url.origin) } catch { /* Relative project paths use the selected site. */ }
          }} /></label>
      </div>
    </div>
    <div className="workspaceRepositoryLoadMode">
      {storage !== 'filesystem' && <label className="workspaceRepositoryDependencyOption"><input type="checkbox" name="dependenciesOnly" checked={dependenciesOnly}
        disabled={busy} onChange={(event) => setDependenciesOnly(event.currentTarget.checked)} />{t('links.dependenciesOnly')}</label>}
      <p className="workspaceLinksHint">{t(storage === 'filesystem' ? 'links.desktopHint' : dependenciesOnly || directory ? 'links.lightweightHint' : 'links.completeHint')}</p>
    </div>
    <details className="workspaceRepositoryOptions"><summary>{t('links.options')}</summary><div>
    <label>{t('links.directory')}<input name="directory" value={directory} onChange={(event) => setDirectory(event.currentTarget.value)}
      disabled={busy} maxLength={4096} placeholder="charged-ieee/template" /></label>

      <label>{t('links.ref')}<input name="ref" maxLength={1024} disabled={busy} /></label>
      <label>{t('links.main')}<input name="main" maxLength={4096} placeholder="main.typ" disabled={busy} /></label>
      <p className="workspaceLinksHint">{t('links.mainHint')}</p>
    </div></details>
  </>
}
