import { useRef, type JSX } from 'react'

import type { EditorState } from '../editor/state'
import {
  createTypstPageOverlayStyle,
  createTypstSlidesPageOverlayStyle,
  type TypstPreviewDocumentSize
} from '../preview/geometry'
import { createSourceLensDraftSessionKey } from '../source-lens/model'
import { SourceLensEditor } from '../source-lens/ui'
import { isInlineFunctionArgumentDraft } from '../source-lens/inline-function-argument'
import type { PreviewPaneProps } from './preview-pane-types'
import { createSourceLensAvoidanceBoxes } from './preview-overlays'

type PreviewPage = EditorState['preview']['svgPages'][number]

type SourceLensOverlayHostProps = Pick<
  PreviewPaneProps,
  | 'sourceLensHistoryRequest'
  | 'sourceLensPendingFinish'
  | 'sourceLensOwnedToolActive'
  | 'canCommitSourceLensDraft'
  | 'sourceLensLanguageContext'
  | 'isSourceLensLanguageServiceDocumentSynced'
  | 'sourceEditorLanguageServiceSession'
  | 'sourceEditorDiagnosticMarkers'
  | 'onChangeSourceLensDraft'
  | 'onCommitSourceLens'
  | 'onCancelSourceLens'
  | 'onDismissSourceLens'
  | 'onRequestSourceLensFinish'
> & {
  sourceLensDraft: NonNullable<PreviewPaneProps['sourceLensDraft']>
  pages: EditorState['preview']['svgPages']
  documentSize: TypstPreviewDocumentSize
  slidesPage: PreviewPage | null
}

interface RetainedSourceLensPage {
  sessionKey: string
  page: PreviewPage
}

export function SourceLensOverlayHost({
  sourceLensDraft,
  sourceLensHistoryRequest,
  sourceLensPendingFinish = false,
  sourceLensOwnedToolActive = false,
  canCommitSourceLensDraft,
  sourceLensLanguageContext,
  isSourceLensLanguageServiceDocumentSynced,
  sourceEditorLanguageServiceSession,
  sourceEditorDiagnosticMarkers,
  pages,
  documentSize,
  slidesPage,
  onChangeSourceLensDraft,
  onCommitSourceLens,
  onCancelSourceLens,
  onDismissSourceLens,
  onRequestSourceLensFinish
}: SourceLensOverlayHostProps): JSX.Element | null {
  const retainedPageRef = useRef<RetainedSourceLensPage | null>(null)
  const sessionKey = createSourceLensDraftSessionKey(sourceLensDraft)
  const anchorBox = sourceLensDraft.anchorBoxes[0]
  const exactPage = anchorBox
    ? pages.find((page) => page.pageIndex === anchorBox.pageIndex) ?? null
    : null

  if (
    anchorBox &&
    (retainedPageRef.current?.sessionKey !== sessionKey || exactPage)
  ) {
    retainedPageRef.current = {
      sessionKey,
      page: exactPage ?? findNearestPreviewPage(pages, anchorBox.pageIndex) ?? pages[0]
    }
  }

  if (
    isInlineFunctionArgumentDraft(sourceLensDraft) ||
    !anchorBox ||
    !onChangeSourceLensDraft ||
    !onCommitSourceLens ||
    !onCancelSourceLens ||
    !onDismissSourceLens ||
    !onRequestSourceLensFinish
  ) {
    return null
  }

  const retainedPage = retainedPageRef.current?.sessionKey === sessionKey
    ? retainedPageRef.current.page
    : null
  const hostPage = slidesPage ?? exactPage ??
    findNearestPreviewPage(pages, anchorBox.pageIndex) ?? retainedPage
  const sourcePage = retainedPage ?? exactPage ?? hostPage
  if (!hostPage || !sourcePage) return null

  const projectedAnchorBox = projectSourceLensBox({
    box: anchorBox,
    sourcePage,
    hostPage
  })
  const selectionBoxes = exactPage && hostPage.pageIndex === exactPage.pageIndex
    ? createSourceLensAvoidanceBoxes({
        anchorPage: hostPage,
        boxes: sourceLensDraft.anchorBoxes,
        pages
      })
    : [projectedAnchorBox]
  const style = slidesPage
    ? createTypstSlidesPageOverlayStyle()
    : createTypstPageOverlayStyle({ page: hostPage, documentSize })

  return (
    <div
      className="sourceLensPageHost"
      data-source-lens-anchor-page={anchorBox.pageIndex}
      data-source-lens-host-page={hostPage.pageIndex}
      data-source-lens-retained-anchor={exactPage ? undefined : 'true'}
      data-source-lens-value-length={sourceLensDraft.value.length}
      style={style}
    >
      <SourceLensEditor
        key={sessionKey}
        anchorBox={projectedAnchorBox}
        selectionBoxes={selectionBoxes}
        pageSize={hostPage.pageSize}
        value={sourceLensDraft.value}
        historyRequest={sourceLensHistoryRequest ?? null}
        pendingFinish={sourceLensPendingFinish}
        planningFailed={sourceLensDraft.planningFailure === true}
        hasOwnedToolFocus={sourceLensOwnedToolActive}
        initialSelection={sourceLensDraft.initialSelection}
        initialHistoryValue={sourceLensDraft.initialHistoryValue}
        initialHistorySelection={sourceLensDraft.initialHistorySelection}
        triggerKind={sourceLensDraft.triggerKind}
        canCommit={canCommitSourceLensDraft}
        languageContext={sourceLensLanguageContext}
        isLanguageServiceDocumentSynced={isSourceLensLanguageServiceDocumentSynced}
        languageServiceSession={sourceEditorLanguageServiceSession}
        diagnosticMarkers={sourceEditorDiagnosticMarkers}
        onChange={onChangeSourceLensDraft}
        onCommit={onCommitSourceLens}
        onCancel={onCancelSourceLens}
        onDismiss={onDismissSourceLens}
        onRequestFinish={onRequestSourceLensFinish}
      />
    </div>
  )
}

export function findNearestPreviewPage(
  pages: readonly PreviewPage[],
  pageIndex: number
): PreviewPage | null {
  let nearest: PreviewPage | null = null
  let nearestDistance = Number.POSITIVE_INFINITY
  for (const page of pages) {
    const distance = Math.abs(page.pageIndex - pageIndex)
    if (distance >= nearestDistance) continue
    nearest = page
    nearestDistance = distance
  }
  return nearest
}

export function projectSourceLensBox({
  box,
  sourcePage,
  hostPage
}: {
  box: EditorState['selectedRenderedSelectionBoxes'][number]
  sourcePage: PreviewPage
  hostPage: PreviewPage
}): EditorState['selectedRenderedSelectionBoxes'][number] {
  const scaleX = sourcePage.pageSize.width > 0
    ? hostPage.pageSize.width / sourcePage.pageSize.width
    : 1
  const scaleY = sourcePage.pageSize.height > 0
    ? hostPage.pageSize.height / sourcePage.pageSize.height
    : 1
  const width = Math.min(hostPage.pageSize.width, Math.max(0, box.width * scaleX))
  const height = Math.min(hostPage.pageSize.height, Math.max(0, box.height * scaleY))

  return {
    ...box,
    pageIndex: hostPage.pageIndex,
    x: clamp(box.x * scaleX, 0, Math.max(0, hostPage.pageSize.width - width)),
    y: clamp(box.y * scaleY, 0, Math.max(0, hostPage.pageSize.height - height)),
    width,
    height
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}
