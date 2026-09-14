import {
  createDocumentVisualDiffPlan,
  createWorkspaceState,
  type WorkspaceState
} from '@tylina/document-intelligence'

import type {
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
  >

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

  return loadWorkspaceVisualDiffComparison({
    provider,
    filePath,
    before: {
      workspace: beforeWorkspace,
      fileExists: beforeFileExists,
      source: beforeSource
    },
    after: {
      workspace: afterWorkspace,
      fileExists: afterFileExists,
      source: afterSource
    }
  })
}

export async function loadWorkspaceVisualDiffComparison({
  provider,
  filePath,
  before,
  after
}: {
  provider: WorkspaceHistoryVisualDiffProvider
  filePath: string
  before: {
    workspace: WorkspaceState | null
    fileExists: boolean
    source: string
  }
  after: {
    workspace: WorkspaceState | null
    fileExists: boolean
    source: string
  }
}): Promise<WorkspaceHistoryVisualDiffResult> {
  if (!filePath.endsWith('.typ')) {
    return { status: 'unavailable', reason: 'not-typst' }
  }

  try {
    const [beforeNodes, afterNodes] = await Promise.all([
      !before.fileExists || !before.workspace
        ? Promise.resolve([])
        : provider.documentNodes({ workspace: before.workspace, filePath }),
      !after.fileExists || !after.workspace
        ? Promise.resolve([])
        : provider.documentNodes({ workspace: after.workspace, filePath })
    ])
    const plan = createDocumentVisualDiffPlan({
      beforeSource: before.source,
      afterSource: after.source,
      beforeNodes,
      afterNodes
    })
    if (plan.beforeRanges.length === 0 && plan.afterRanges.length === 0) {
      return { status: 'unavailable', reason: 'no-visible-changes' }
    }

    const [renderedBefore, renderedAfter] = await Promise.all([
      loadVisualDiffSide({
        provider,
        workspace: before.workspace,
        fileExists: before.fileExists,
        filePath,
        ranges: plan.beforeRanges
      }),
      loadVisualDiffSide({
        provider,
        workspace: after.workspace,
        fileExists: after.fileExists,
        filePath,
        ranges: plan.afterRanges
      })
    ])
    if (!renderedBefore || !renderedAfter) {
      return { status: 'unavailable', reason: 'preview-unavailable' }
    }
    if (renderedPagesAreEqual(renderedBefore.pages, renderedAfter.pages)) {
      return { status: 'unavailable', reason: 'no-visible-changes' }
    }
    if (renderedBefore.boxes.length === 0 && renderedAfter.boxes.length === 0) {
      return { status: 'unavailable', reason: 'no-visible-changes' }
    }
    return {
      status: 'available',
      diff: { before: renderedBefore, after: renderedAfter }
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
  const [pages, boxGroups] = await Promise.all([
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
        })
  ])
  if (pages.length === 0) return null
  return {
    pages,
    // The range query owns source-to-render mapping. Caret endpoints can resolve
    // to enclosing elements (or be absent) and cannot invalidate these boxes.
    boxes: deduplicateRenderedBoxes(boxGroups.flat()),
    absent: false
  }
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
