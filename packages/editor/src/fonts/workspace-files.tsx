import { useRef, useState } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'
import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import IconUpload from '@tabler/icons-react/dist/esm/icons/IconUpload.mjs'
import { useI18n } from '../app/locale'

export function WorkspaceFontFiles({ workspace, onImportFiles, onLocateFile }: {
  workspace: WorkspaceState
  onImportFiles?(files: File[]): Promise<boolean>
  onLocateFile?(path: string): void
}) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<'idle' | 'importing' | 'imported' | 'failed'>('idle')
  const files = Object.keys(workspace.resources).filter((path) =>
    ['.ttf', '.otf', '.ttc'].some((extension) => path.toLowerCase().endsWith(extension))).sort()
  if (!onImportFiles && files.length === 0) return null
  return <section className="fontWorkspaceFiles" aria-label={t('font.workspaceFiles')}>
    <h3>{t('font.workspaceFiles')}</h3>
    {onImportFiles ? <>
      <button type="button" disabled={status === 'importing'} onClick={() => input.current?.click()}>
        <IconUpload size={14} stroke={1.7} /> {t(status === 'importing' ? 'font.importing' : 'font.importFonts')}
      </button>
      <input hidden ref={input} type="file" multiple accept=".otf,.ttf,.ttc" onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? [])
        event.currentTarget.value = ''
        if (!files.length) return
        setStatus('importing')
        void onImportFiles(files).then((imported) => setStatus(imported ? 'imported' : 'failed'))
          .catch(() => setStatus('failed'))
      }} />
      <p>{t('font.importDescription')}</p>
    </> : null}
    {files.length ? <ul>{files.map((path) => <li key={path}>
      {onLocateFile ? <button type="button" title={t('font.showFile', { name: createWorkspacePathBasename(path) })}
        onClick={() => onLocateFile(path)}>{createWorkspacePathBasename(path)}</button>
        : <span>{createWorkspacePathBasename(path)}</span>}
    </li>)}</ul> : null}
    {status === 'failed' || status === 'imported' ? <p role="status" className={status === 'failed' ? 'isError' : undefined}>
      {t(status === 'failed' ? 'font.importFailed' : 'font.imported')}
    </p> : null}
  </section>
}
