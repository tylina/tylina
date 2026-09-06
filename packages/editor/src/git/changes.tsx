import { useId, useState } from 'react'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconMinus from '@tabler/icons-react/dist/esm/icons/IconMinus.mjs'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconFileDescription from '@tabler/icons-react/dist/esm/icons/IconFileDescription.mjs'
import type { WorkspaceGitChange } from '@tylina/editor-host/workspace-git'
import { GitFileLabel } from './file-label'
import { useGitLocale } from './locale'

export function GitChanges({ area, changes, busy, onCompare, onStage }: {
  area: 'staged' | 'unstaged'; changes: WorkspaceGitChange[]; busy: boolean
  onCompare(change: WorkspaceGitChange): void
  onStage(changes: WorkspaceGitChange[]): void
}) {
  const t = useGitLocale(), id = useId(), [expanded, setExpanded] = useState(true)
  const ActionIcon = area === 'staged' ? IconMinus : IconPlus
  if (!changes.length) return null
  return <section className="gitChangeGroup" aria-label={t[area]}>
    <header><button type="button" className="gitGroupToggle" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
      {expanded ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}<span>{t[area]}</span><small>{changes.length}</small></button>
      <button type="button" disabled={busy || !changes.length} className="gitGroupAction" aria-label={area === 'staged' ? t.unstageAll : t.stageAll}
        title={area === 'staged' ? t.unstageAll : t.stageAll} onClick={() => onStage(changes)}><ActionIcon size={14} /></button></header>
    <ul id={id} hidden={!expanded}>{changes.map((change) => <li key={change.path} data-kind={change.kind} data-git-path={change.path}>
      <button type="button" className="gitFile" title={change.path} aria-label={`${t[change.kind]} ${change.path}`} disabled={busy} onClick={() => onCompare(change)}>
        <IconFileDescription size={14} stroke={1.6} aria-hidden="true" /><GitFileLabel path={change.path} /></button>
      <span className="gitChangeKind" aria-label={t[change.kind]}>{change.kind === 'added' ? 'A' : change.kind === 'deleted' ? 'D' : 'M'}</span>
      <button type="button" className="gitFileAction" disabled={busy} aria-label={`${area === 'staged' ? t.unstage : t.stage} ${change.path}`}
        title={`${area === 'staged' ? t.unstage : t.stage} ${change.path}`} onClick={() => onStage([change])}><ActionIcon size={14} /></button>
    </li>)}</ul>
  </section>
}
