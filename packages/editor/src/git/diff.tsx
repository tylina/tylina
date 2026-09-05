import { useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import type { WorkspaceGitDiff } from '@tylina/editor-host/workspace-git'
import { useDialogFocus } from '../app/use-dialog-focus'
import { createSourceDiffLines } from '../versioning/source-diff'
import { useGitLocale } from './locale'

export function GitDiff({ diff, area, onClose, returnFocus }: { diff: WorkspaceGitDiff; returnFocus: HTMLElement | null; area: 'staged' | 'unstaged'; onClose(): void }) {
  const t = useGitLocale(), ref = useRef<HTMLElement>(null)
  useDialogFocus(true, ref, onClose, returnFocus)
  return createPortal(<div className="editorToolOverlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="editorToolWindow gitDiff" ref={ref} role="dialog" aria-modal="true" aria-label={t.compare}>
      <header><div><strong>{diff.path}</strong><small>{area === 'staged' ? t.stagedVersion : t.workingVersion}</small></div>
        <button type="button" aria-label={t.close} onClick={onClose}><IconX size={16} /></button></header>
      <GitDiffContent diff={diff} />
    </section>
  </div>, document.body)
}

export function GitDiffContent({ diff }: { diff: WorkspaceGitDiff }) {
  const t = useGitLocale()
  const binary = [diff.before, diff.after].some((side) => side?.text === null)
  const large = [diff.before, diff.after].some((side) => (side?.size ?? 0) > 2 * 1024 * 1024)
  const lines = useMemo(() => binary || large ? [] : createSourceDiffLines(diff.before?.text ?? '', diff.after?.text ?? ''), [diff, binary, large])
  return <div className="gitDiffBody">
        {binary || large ? <div className="gitBinaryDiff"><p>{binary ? t.binary : t.large}</p>
          <dl>{(['before', 'after'] as const).map((side) => <div key={side}><dt>{t[side]}</dt><dd>{diff[side] ? `${diff[side]!.size.toLocaleString()} bytes` : t.absent}</dd></div>)}</dl>
        </div> : <div className="workspaceHistoryDiff">{lines.map((line, index) => <div key={index} data-kind={line.kind}>
          <span>{line.previousLine ?? ''}</span><span>{line.currentLine ?? ''}</span>
          <b>{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</b><code>{line.text || ' '}</code>
        </div>)}{diff.before?.text === diff.after?.text ? <p>{t.same}</p> : null}</div>}
      </div>
}
