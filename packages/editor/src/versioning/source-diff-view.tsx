import type { SourceDiffLine } from './source-diff'

export function SourceDiffView({ lines }: { lines: SourceDiffLine[] }) {
  return <div className="workspaceHistoryDiff">{lines.map((line, index) => <div key={index} data-kind={line.kind}>
    <span>{line.previousLine ?? ''}</span><span>{line.currentLine ?? ''}</span>
    <b>{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</b><code>{line.text || ' '}</code>
  </div>)}</div>
}
