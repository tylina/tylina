import {
  recordSuccessfulRender,
  type RenderSnapshot,
  type RenderedPageMetadata,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type { RenderedSvgPage } from '../../../shared/document-intelligence'
import { getRenderedSvgPageOffset, typstSvgPageGapPt } from '../preview/geometry'

export type PreviewKind = 'scaffold' | 'loading' | 'typst'

export interface PreviewState {
  kind: PreviewKind
  lines: string[]
  svgPages: RenderedSvgPage[]
  snapshot: RenderSnapshot
}

export interface IncrementalSvgRenderPage {
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
  pageOffset: {
    x: number
    y: number
  }
}

export interface IncrementalSvgRenderStateResult {
  sourceRevision: number
  pages: IncrementalSvgRenderPage[]
}

const scaffoldPages: RenderedPageMetadata[] = [
  { pageIndex: 0, pageSize: { width: 595, height: 842 }, pageOffset: { x: 0, y: 0 } }
]

export function createScaffoldPreview(
  workspace: WorkspaceState,
  source: string
): { workspace: WorkspaceState; preview: PreviewState } {
  const { workspace: renderedWorkspace, snapshot } = recordSuccessfulRender(workspace, {
    pages: scaffoldPages
  })

  return {
    workspace: renderedWorkspace,
    preview: {
      kind: 'scaffold',
      lines: extractPreviewLines(source),
      svgPages: [],
      snapshot
    }
  }
}

export function createLoadingPreview(workspace: WorkspaceState): PreviewState {
  return {
    kind: 'loading',
    lines: [],
    svgPages: [],
    snapshot: {
      renderGeneration: workspace.renderGeneration,
      sourceRevision: workspace.sourceRevision,
      pages: []
    }
  }
}

export function createRenderedSvgPagesWithReuse(
  previousPages: RenderedSvgPage[],
  nextPages: RenderedSvgPage[]
): RenderedSvgPage[] {
  const normalizedNextPages = normalizeRenderedSvgPageOffsets(nextPages)
  const previousPageByIndex = new Map(
    previousPages.map((page) => [page.pageIndex, page] as const)
  )

  return normalizedNextPages.map((page) => {
    const previousPage = previousPageByIndex.get(page.pageIndex)
    if (previousPage && isSameRenderedSvgPage(previousPage, page)) {
      return previousPage
    }

    return {
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: getRenderedSvgPageOffset(page),
      svg: page.svg
    }
  })
}

function normalizeRenderedSvgPageOffsets(nextPages: RenderedSvgPage[]): RenderedSvgPage[] {
  let nextPageY = 0

  return nextPages.map((page, pageOrderIndex) => {
    const pageOffset = page.pageOffset
      ? { ...page.pageOffset }
      : { x: 0, y: nextPageY + (pageOrderIndex === 0 ? 0 : typstSvgPageGapPt) }

    nextPageY = pageOffset.y + page.pageSize.height

    return {
      ...page,
      pageOffset
    }
  })
}

function isSameRenderedSvgPage(left: RenderedSvgPage, right: RenderedSvgPage): boolean {
  const leftOffset = getRenderedSvgPageOffset(left)
  const rightOffset = getRenderedSvgPageOffset(right)

  return (
    left.pageIndex === right.pageIndex &&
    left.pageSize.width === right.pageSize.width &&
    left.pageSize.height === right.pageSize.height &&
    leftOffset.x === rightOffset.x &&
    leftOffset.y === rightOffset.y &&
    left.svg === right.svg
  )
}

function extractPreviewLines(source: string): string[] {
  return source
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}
