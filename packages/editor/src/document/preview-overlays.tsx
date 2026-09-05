import type { JSX } from 'react'

import type { WhitespaceHintDisplay } from '@tylina/editor-host/editor-settings'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import {
  createPageOverlayCaretBox,
  type DocumentWhitespaceHint,
  type EditorState,
  type IncrementalSvgRenderStateResult
} from '../editor/state'
import type { IncrementalSvgDomRenderResult } from '../preview/incremental-svg-dom-renderer'
import { getRenderedSvgPageOffset } from '../preview/geometry'
import { createPathBasename } from '../workspace/open-result'
import { useI18n } from '../app/locale'

export type ActiveWhitespaceHintDisplay = Exclude<WhitespaceHintDisplay, 'off'>

export function createSourceLensAvoidanceBoxes({
  anchorPage,
  boxes,
  pages
}: {
  anchorPage: EditorState['preview']['svgPages'][number]
  boxes: EditorState['selectedRenderedSelectionBoxes']
  pages: EditorState['preview']['svgPages']
}): EditorState['selectedRenderedSelectionBoxes'] {
  const anchorPageOffset = getRenderedSvgPageOffset(anchorPage)

  return boxes.flatMap((box) => {
    const boxPage = pages.find((page) => page.pageIndex === box.pageIndex)
    if (!boxPage) {
      return []
    }

    const boxPageOffset = getRenderedSvgPageOffset(boxPage)
    return [
      {
        ...box,
        pageIndex: anchorPage.pageIndex,
        x: box.x + boxPageOffset.x - anchorPageOffset.x,
        y: box.y + boxPageOffset.y - anchorPageOffset.y
      }
    ]
  })
}

export function createIncrementalSvgRenderStateResult(
  result: IncrementalSvgDomRenderResult
): IncrementalSvgRenderStateResult {
  return {
    sourceRevision: result.sourceRevision,
    pages: result.pages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: { ...page.pageOffset }
    }))
  }
}

export function WorkspaceNoMainDocumentSurface({
  workspace
}: {
  workspace: PersistedWorkspaceRecord | null
}): JSX.Element {
  const { t } = useI18n()
  const title = workspace ? createPathBasename(workspace.rootPath) : 'Workspace'

  return (
    <section
      className="documentSurface workspaceEmptyDocument"
      aria-label={t('workspace.noMain')}
      data-testid="workspace-empty-document"
      data-preview-kind="workspace-empty"
      tabIndex={-1}
    >
      <article className="workspaceEmptyState">
        <strong>{title}</strong>
        <span>{t('workspace.noMainHint')}</span>
      </article>
    </section>
  )
}

export function DocumentWhitespaceHintOverlay({
  hint,
  display,
  position,
  pageSize
}: {
  hint: DocumentWhitespaceHint
  display: ActiveWhitespaceHintDisplay
  position: EditorState['selectedRenderedPositions'][number]
  pageSize: { width: number; height: number }
}): JSX.Element {
  const overlayBox = createPageOverlayCaretBox({ position, pageSize })
  const className = [
    'sourceWhitespaceHint',
    display === 'color' ? 'sourceWhitespaceHintColor' : 'sourceWhitespaceHintSymbol',
    hint.kind === 'spaces'
      ? 'sourceWhitespaceHintSpaces'
      : 'sourceWhitespaceHintBlankLines'
  ].join(' ')

  return (
    <span
      aria-hidden="true"
      className={className}
      data-testid="source-whitespace-hint"
      style={{
        left: `${overlayBox.leftPercent}%`,
        top: `${overlayBox.topPercent}%`
      }}
    >
      {display === 'color' ? hint.count : hint.label}
    </span>
  )
}
