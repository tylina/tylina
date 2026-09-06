import { useLayoutEffect, useRef, useState } from 'react'
import IconChevronLeft from '@tabler/icons-react/dist/esm/icons/IconChevronLeft.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import { useI18n } from '../app/locale'
import type { SourceDiffLine } from './source-diff'

const PAGE_SIZE = 400

export function SourceDiffView({ lines }: { lines: SourceDiffLine[] }) {
  const zh = useI18n().locale === 'zh-CN'
  const [selection, setSelection] = useState({ lines, page: 0 })
  const page = selection.lines === lines ? selection.page : 0
  const pages = Math.max(1, Math.ceil(lines.length / PAGE_SIZE))
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (scroll.current) scroll.current.scrollTop = 0 }, [lines, page])
  const message = (line: SourceDiffLine) => line.kind === 'unavailable'
    ? zh ? '改动过大或过于复杂，无法在此直接比较。' : 'These changes are too large or complex for an inline comparison.'
    : zh ? `已折叠 ${line.omittedLines} 行未改动内容` : `${line.omittedLines} unchanged lines collapsed`
  return <div className="sourceDiffViewer">
    <div className="workspaceHistoryDiff" ref={scroll} tabIndex={0} aria-label={zh ? '源文件差异' : 'Source differences'}>
      {lines.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((line, index) => <div key={index} data-kind={line.kind}>
        <span>{line.previousLine ?? ''}</span><span>{line.currentLine ?? ''}</span>
        <b>{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</b>
        <code>{line.kind === 'omitted' || line.kind === 'unavailable' ? message(line) : <>{line.text || ' '}
          {line.ending && line.kind !== 'context' ? <small className="sourceDiffLineEnding">{line.ending === 'crlf' ? 'CRLF' : zh ? '文件末尾无换行' : 'No newline at end of file'}</small> : null}
        </>}</code>
      </div>)}
    </div>
    {pages > 1 ? <nav className="sourceDiffPagination" aria-label={zh ? '差异分页' : 'Difference pages'}>
      <button type="button" disabled={page === 0} aria-label={zh ? '上一页差异' : 'Previous difference page'}
        title={zh ? '上一页差异' : 'Previous difference page'} onClick={() => setSelection({ lines, page: page - 1 })}><IconChevronLeft size={15} /></button>
      <select aria-label={zh ? '差异页码' : 'Difference page'} value={page}
        onChange={(event) => setSelection({ lines, page: Number(event.currentTarget.value) })}>
        {Array.from({ length: pages }, (_, index) => <option key={index} value={index}>{index + 1} / {pages}</option>)}
      </select>
      <button type="button" disabled={page + 1 === pages} aria-label={zh ? '下一页差异' : 'Next difference page'}
        title={zh ? '下一页差异' : 'Next difference page'} onClick={() => setSelection({ lines, page: page + 1 })}><IconChevronRight size={15} /></button>
    </nav> : null}
  </div>
}
