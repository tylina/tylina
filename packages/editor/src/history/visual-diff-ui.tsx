import type { JSX } from 'react'
import IconArrowRight from '@tabler/icons-react/dist/esm/icons/IconArrowRight.mjs'
import IconFileMinus from '@tabler/icons-react/dist/esm/icons/IconFileMinus.mjs'
import IconFilePlus from '@tabler/icons-react/dist/esm/icons/IconFilePlus.mjs'

import type {
  RenderedSelectionBox,
  RenderedSvgPage
} from '@tylina/editor-host/document-intelligence'
import { createPageOverlaySelectionBox } from '../editor/state'
import { useI18n } from '../app/locale'
import type {
  WorkspaceHistoryVisualDiff,
  WorkspaceHistoryVisualDiffSide
} from './visual-diff'

const VISUAL_DIFF_BOX_OUTSET_PX = 2

export function WorkspaceHistoryVisualDiffView({
  diff,
  showAllPages = false
}: {
  diff: WorkspaceHistoryVisualDiff
  showAllPages?: boolean
}): JSX.Element {
  const { t } = useI18n()
  const visiblePageIndices = createVisibleVisualDiffPageIndices(
    diff,
    showAllPages
  )
  return (
    <div
      className="workspaceHistoryVisualDiff"
      data-testid="history-visual-diff"
    >
      <VisualDiffPane
        side="before"
        tone="removed"
        title={t('history.visualBefore')}
        emptyLabel={t('history.visualBeforeMissing')}
        changeLabel={t('history.visualRegions', { count: diff.before.boxes.length })}
        icon={<IconFileMinus size={15} stroke={1.8} aria-hidden="true" />}
        value={diff.before}
        visiblePageIndices={visiblePageIndices}
      />
      <span className="workspaceHistoryVisualDirection" aria-hidden="true">
        <IconArrowRight size={16} stroke={1.8} />
      </span>
      <VisualDiffPane
        side="after"
        tone="added"
        title={t('history.visualAfter')}
        emptyLabel={t('history.visualAfterMissing')}
        changeLabel={t('history.visualRegions', { count: diff.after.boxes.length })}
        icon={<IconFilePlus size={15} stroke={1.8} aria-hidden="true" />}
        value={diff.after}
        visiblePageIndices={visiblePageIndices}
      />
    </div>
  )
}

function VisualDiffPane({
  side,
  tone,
  title,
  emptyLabel,
  changeLabel,
  icon,
  value,
  visiblePageIndices
}: {
  side: 'before' | 'after'
  tone: 'removed' | 'added'
  title: string
  emptyLabel: string
  changeLabel: string
  icon: JSX.Element
  value: WorkspaceHistoryVisualDiffSide
  visiblePageIndices: ReadonlySet<number>
}): JSX.Element {
  return (
    <section
      className="workspaceHistoryVisualPane"
      data-side={side}
      data-tone={tone}
    >
      <header>
        <span>{icon}{title}</span>
        <small>{changeLabel}</small>
      </header>
      {value.absent ? (
        <div className="workspaceHistoryVisualAbsent">
          {icon}
          <span>{emptyLabel}</span>
        </div>
      ) : (
        <div className="workspaceHistoryVisualPages">
          {value.pages
            .filter((page) => visiblePageIndices.has(page.pageIndex))
            .map((page) => (
              <VisualDiffPage
                key={page.pageIndex}
                side={side}
                tone={tone}
                page={page}
                boxes={value.boxes}
              />
            ))}
        </div>
      )}
    </section>
  )
}

function VisualDiffPage({
  side,
  tone,
  page,
  boxes
}: {
  side: 'before' | 'after'
  tone: 'removed' | 'added'
  page: RenderedSvgPage
  boxes: readonly RenderedSelectionBox[]
}): JSX.Element {
  const pageBoxes = boxes.filter((box) => box.pageIndex === page.pageIndex)
  return (
    <div
      className="workspaceHistoryVisualPage"
      data-testid={`history-visual-diff-page-${side}`}
      data-page-index={page.pageIndex}
      style={{ aspectRatio: `${page.pageSize.width} / ${page.pageSize.height}` }}
    >
      <img alt="" src={createSvgDataUri(page.svg)} />
      {pageBoxes.map((box, index) => {
        const overlay = createPageOverlaySelectionBox({
          box,
          pageSize: page.pageSize
        })
        return (
          <span
            key={`${box.x}:${box.y}:${box.width}:${box.height}:${index}`}
            aria-hidden="true"
            className="workspaceHistoryVisualChangeBox"
            data-tone={tone}
            data-testid={`history-visual-diff-box-${side}`}
            style={{
              height: `calc(${overlay.heightPercent}% + ${VISUAL_DIFF_BOX_OUTSET_PX * 2}px)`,
              left: `calc(${overlay.leftPercent}% - ${VISUAL_DIFF_BOX_OUTSET_PX}px)`,
              top: `calc(${overlay.topPercent}% - ${VISUAL_DIFF_BOX_OUTSET_PX}px)`,
              width: `calc(${overlay.widthPercent}% + ${VISUAL_DIFF_BOX_OUTSET_PX * 2}px)`
            }}
          />
        )
      })}
    </div>
  )
}

export function createVisibleVisualDiffPageIndices(
  diff: WorkspaceHistoryVisualDiff,
  showAllPages: boolean
): ReadonlySet<number> {
  const indices = showAllPages
    ? [...diff.before.pages, ...diff.after.pages].map((page) => page.pageIndex)
    : [...diff.before.boxes, ...diff.after.boxes].map((box) => box.pageIndex)
  return new Set(indices)
}

function createSvgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
