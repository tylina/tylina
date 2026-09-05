import {
  createDocumentVisualDiffPlan,
  createWorkspaceState,
  type WorkspaceState
} from '@tylina/document-intelligence'

import type {
  RenderedPosition,
  RenderedSelectionBox,
  RenderedSvgPage,
  TylinaApi
} from '@tylina/editor-host/document-intelligence'
import type { WorkspaceHistoryVersion } from '@tylina/editor-host/workspace-history'

export type WorkspaceHistoryVisualDiffUnavailableReason =
  | 'not-typst'
  | 'provider-unavailable'
  | 'no-visible-changes'
  | 'preview-unavailable'

export interface WorkspaceHistoryVisualDiffSide {
  pages: RenderedSvgPage[]
  boxes: RenderedSelectionBox[]
  absent: boolean
}

export interface WorkspaceHistoryVisualDiff {
  before: WorkspaceHistoryVisualDiffSide
  after: WorkspaceHistoryVisualDiffSide
}

export type WorkspaceHistoryVisualDiffResult =
  | { status: 'available'; diff: WorkspaceHistoryVisualDiff }
  | {
      status: 'unavailable'
      reason: WorkspaceHistoryVisualDiffUnavailableReason
    }

export type WorkspaceHistoryVisualDiffProvider =
  Pick<
    TylinaApi['documentIntelligence'],
    'compileToSvgPages' |
    'documentNodes' |
    'renderedSelectionBoxesForSourceRanges'
  > &
  Partial<Pick<
    TylinaApi['documentIntelligence'],
    'renderedPositionsForSourceOffset'
  >>

export async function loadWorkspaceHistoryVisualDiff({
  provider,
  workspace,
  version,
  filePath
}: {
  provider: WorkspaceHistoryVisualDiffProvider
  workspace: WorkspaceState
  version: WorkspaceHistoryVersion
  filePath: string
}): Promise<WorkspaceHistoryVisualDiffResult> {
  if (!filePath.endsWith('.typ')) {
    return { status: 'unavailable', reason: 'not-typst' }
  }

  const beforeFiles = version.previousFiles ?? {}
  const afterFiles = version.files
  const beforeFileExists = Object.hasOwn(beforeFiles, filePath)
  const afterFileExists = Object.hasOwn(afterFiles, filePath)
  const beforeSource = beforeFileExists ? beforeFiles[filePath]! : ''
  const afterSource = afterFileExists ? afterFiles[filePath]! : ''
  const beforeWorkspace = createWorkspaceHistoryPreviewWorkspace({
    baseWorkspace: workspace,
    files: beforeFiles,
    preferredMainFilePath: version.entry.mainFilePath,
    selectedFilePath: filePath,
    sourceRevision: Math.max(0, version.entry.sourceRevision * 2)
  })
  const afterWorkspace = createWorkspaceHistoryPreviewWorkspace({
    baseWorkspace: workspace,
    files: afterFiles,
    preferredMainFilePath: version.entry.mainFilePath,
    selectedFilePath: filePath,
    sourceRevision: Math.max(0, version.entry.sourceRevision * 2 + 1)
  })

  try {
    const [beforeNodes, afterNodes] = await Promise.all([
      !beforeFileExists || !beforeWorkspace
        ? Promise.resolve([])
        : provider.documentNodes({ workspace: beforeWorkspace, filePath }),
      !afterFileExists || !afterWorkspace
        ? Promise.resolve([])
        : provider.documentNodes({ workspace: afterWorkspace, filePath })
    ])
    const plan = createDocumentVisualDiffPlan({
      beforeSource,
      afterSource,
      beforeNodes,
      afterNodes
    })
    if (plan.beforeRanges.length === 0 && plan.afterRanges.length === 0) {
      return { status: 'unavailable', reason: 'no-visible-changes' }
    }

    const [before, after] = await Promise.all([
      loadVisualDiffSide({
        provider,
        workspace: beforeWorkspace,
        fileExists: beforeFileExists,
        filePath,
        ranges: plan.beforeRanges
      }),
      loadVisualDiffSide({
        provider,
        workspace: afterWorkspace,
        fileExists: afterFileExists,
        filePath,
        ranges: plan.afterRanges
      })
    ])
    if (!before || !after) {
      return { status: 'unavailable', reason: 'preview-unavailable' }
    }
    if (renderedPagesAreEqual(before.pages, after.pages)) {
      return { status: 'unavailable', reason: 'no-visible-changes' }
    }
    if (before.boxes.length === 0 && after.boxes.length === 0) {
      return { status: 'unavailable', reason: 'no-visible-changes' }
    }
    return {
      status: 'available',
      diff: { before, after }
    }
  } catch (error) {
    console.error('Workspace History visual diff failed', error)
    return { status: 'unavailable', reason: 'preview-unavailable' }
  }
}

export function createWorkspaceHistoryPreviewWorkspace({
  baseWorkspace,
  files,
  preferredMainFilePath,
  selectedFilePath,
  sourceRevision
}: {
  baseWorkspace: WorkspaceState
  files: Readonly<Record<string, string>>
  preferredMainFilePath: string
  selectedFilePath: string
  sourceRevision: number
}): WorkspaceState | null {
  const mainFilePath = resolveHistoryMainFilePath({
    files,
    preferredMainFilePath,
    selectedFilePath
  })
  if (!mainFilePath) return null

  const filePaths = new Set([
    ...(baseWorkspace.filePaths ?? []),
    ...Object.keys(files),
    ...Object.keys(baseWorkspace.resources)
  ])
  return {
    ...createWorkspaceState({
      rootPath: baseWorkspace.rootPath,
      mainFilePath,
      rootAccess: baseWorkspace.rootAccess,
      diskRevision: baseWorkspace.diskRevision,
      filePaths: [...filePaths],
      files: { ...files },
      resources: baseWorkspace.resources
    }),
    sourceRevision
  }
}

function resolveHistoryMainFilePath({
  files,
  preferredMainFilePath,
  selectedFilePath
}: {
  files: Readonly<Record<string, string>>
  preferredMainFilePath: string
  selectedFilePath: string
}): string | null {
  if (files[preferredMainFilePath] !== undefined) return preferredMainFilePath
  if (files[selectedFilePath] !== undefined) return selectedFilePath
  return Object.keys(files)
    .sort((left, right) => left.localeCompare(right, 'en'))
    .find((path) => path.endsWith('.typ')) ?? null
}

async function loadVisualDiffSide({
  provider,
  workspace,
  fileExists,
  filePath,
  ranges
}: {
  provider: WorkspaceHistoryVisualDiffProvider
  workspace: WorkspaceState | null
  fileExists: boolean
  filePath: string
  ranges: ReadonlyArray<{ startOffset: number; endOffset: number }>
}): Promise<WorkspaceHistoryVisualDiffSide | null> {
  if (!fileExists) {
    return {
      pages: [],
      boxes: [],
      absent: true
    }
  }
  if (!workspace) return null
  const [pages, boxGroups, positionGroups] = await Promise.all([
    provider.compileToSvgPages({ workspace }),
    ranges.length === 0
      ? Promise.resolve([])
      : provider.renderedSelectionBoxesForSourceRanges({
          workspace,
          ranges: ranges.map((range) => ({
            filePath,
            startOffset: range.startOffset,
            endOffset: range.endOffset
          }))
        }),
    provider.renderedPositionsForSourceOffset && ranges.length > 0
      ? Promise.all(ranges.map(async (range) => ({
          start: await provider.renderedPositionsForSourceOffset!({
            workspace,
            filePath,
            offset: range.startOffset
          }),
          end: await provider.renderedPositionsForSourceOffset!({
            workspace,
            filePath,
            offset: range.endOffset
          })
        })))
      : Promise.resolve(null)
  ])
  if (pages.length === 0) return null
  return {
    pages,
    boxes: deduplicateRenderedBoxes(
      boxGroups.flatMap((boxes, index) => {
        const positions = positionGroups?.[index]
        return positions
          ? localizeRenderedSelectionBoxes({
              boxes,
              startPositions: positions.start,
              endPositions: positions.end
            })
          : boxes
      })
    ),
    absent: false
  }
}

export function localizeRenderedSelectionBoxes({
  boxes,
  startPositions,
  endPositions
}: {
  boxes: readonly RenderedSelectionBox[]
  startPositions: readonly RenderedPosition[]
  endPositions: readonly RenderedPosition[]
}): RenderedSelectionBox[] {
  if (boxes.length === 0) return []
  if (startPositions.length === 0 || endPositions.length === 0) return []

  const collapsed = startPositions.every((start) =>
    endPositions.some((end) =>
      start.pageIndex === end.pageIndex &&
      Math.abs(start.x - end.x) <= 0.5 &&
      Math.abs(start.y - end.y) <= 0.5
    )
  ) && endPositions.every((end) =>
    startPositions.some((start) =>
      start.pageIndex === end.pageIndex &&
      Math.abs(start.x - end.x) <= 0.5 &&
      Math.abs(start.y - end.y) <= 0.5
    )
  )
  if (collapsed && countRenderedBoxRows(boxes) > 1) {
    return []
  }

  const positions = [...startPositions, ...endPositions]
  const minimumPage = Math.min(...positions.map(({ pageIndex }) => pageIndex))
  const maximumPage = Math.max(...positions.map(({ pageIndex }) => pageIndex))
  const minimumPageY = Math.min(...positions
    .filter(({ pageIndex }) => pageIndex === minimumPage)
    .map(({ y }) => y))
  const maximumPageY = Math.max(...positions
    .filter(({ pageIndex }) => pageIndex === maximumPage)
    .map(({ y }) => y))
  const tolerance = Math.max(
    3,
    ...positions.map(({ height }) => height * 1.5)
  )
  return boxes.filter((box) => {
    if (box.pageIndex < minimumPage || box.pageIndex > maximumPage) return false
    if (minimumPage !== maximumPage) {
      if (
        box.pageIndex === minimumPage &&
        box.y < minimumPageY - tolerance
      ) {
        return false
      }
      if (
        box.pageIndex === maximumPage &&
        box.y > maximumPageY + tolerance
      ) {
        return false
      }
      return true
    }
    return (
      box.y >= minimumPageY - tolerance &&
      box.y <= maximumPageY + tolerance
    )
  })
}

function countRenderedBoxRows(
  boxes: readonly RenderedSelectionBox[]
): number {
  return new Set(
    boxes.map((box) => `${box.pageIndex}:${Math.round(box.y * 2)}`)
  ).size
}

function deduplicateRenderedBoxes(
  boxes: readonly RenderedSelectionBox[]
): RenderedSelectionBox[] {
  const seen = new Set<string>()
  return boxes.filter((box) => {
    const key = `${box.pageIndex}:${box.x}:${box.y}:${box.width}:${box.height}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function renderedPagesAreEqual(
  beforePages: readonly RenderedSvgPage[],
  afterPages: readonly RenderedSvgPage[]
): boolean {
  return beforePages.length === afterPages.length &&
    beforePages.every((beforePage, index) => {
      const afterPage = afterPages[index]
      return afterPage !== undefined &&
        beforePage.pageIndex === afterPage.pageIndex &&
        beforePage.pageSize.width === afterPage.pageSize.width &&
        beforePage.pageSize.height === afterPage.pageSize.height &&
        beforePage.svg === afterPage.svg
    })
}
