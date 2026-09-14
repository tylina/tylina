import { diffArrays } from 'diff'
import {
  createWorkspaceState,
  type DocumentContext,
  type SourceRange,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  createWorkspacePathChild,
  createWorkspacePathRelative
} from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceGitApi,
  WorkspaceGitCommitSummary,
  WorkspaceGitHistoryApi,
  WorkspaceGitStatus
} from '@tylina/editor-host/workspace-git'

const MAX_TEXT_LENGTH = 2 * 1024 * 1024
const MAX_LINE_COUNT = 50_000

export type GitParagraphHistoryProvider = Pick<
  TylinaApi['documentIntelligence'],
  'inspectDocumentContext'
>

export interface GitParagraphHistoryAnchor {
  path: string
  headSource: string
  startOffset: number
  endOffset: number
  includesUncommittedChanges: boolean
}

export interface GitParagraphHistoryEntry {
  commit: WorkspaceGitCommitSummary
  beforeSource: string | null
  afterSource: string
}

export type GitParagraphAnchorResult =
  | { status: 'ready'; anchor: GitParagraphHistoryAnchor }
  | {
      status: 'unavailable'
      reason: 'no-commit' | 'not-paragraph' | 'new-uncommitted' | 'large-file' | 'history-changed'
    }

export interface GitParagraphHistoryTrace {
  entries: GitParagraphHistoryEntry[]
  processed: number
  complete: boolean
  continuation?: GitParagraphHistoryContinuation
}

export interface GitParagraphHistoryContinuation {
  source: string
  startOffset: number
  endOffset: number
}

export interface GitParagraphHistoryResume extends GitParagraphHistoryContinuation {
  entries: GitParagraphHistoryEntry[]
  processed: number
}

export async function prepareGitParagraphHistoryAnchor({
  api,
  provider,
  status,
  workspace,
  selection,
  signal
}: {
  api: WorkspaceGitApi
  provider: GitParagraphHistoryProvider
  status: WorkspaceGitStatus
  workspace: WorkspaceState
  selection: SourceRange
  signal?: AbortSignal
}): Promise<GitParagraphAnchorResult> {
  signal?.throwIfAborted()
  if (!status.head) return { status: 'unavailable', reason: 'no-commit' }
  const relativePath = createWorkspacePathRelative({
    rootPath: workspace.rootPath,
    path: selection.filePath
  })
  const source = workspace.files[selection.filePath]?.contents
  if (relativePath === null || source === undefined || !relativePath.endsWith('.typ')) {
    return { status: 'unavailable', reason: 'not-paragraph' }
  }
  if (source.length > MAX_TEXT_LENGTH) return { status: 'unavailable', reason: 'large-file' }
  const context = await inspectParagraph({
    provider,
    rootPath: workspace.rootPath,
    filePath: selection.filePath,
    source,
    startOffset: selection.start.offset,
    endOffset: selection.end.offset,
    sourceRevision: workspace.sourceRevision,
    requireParagraph: true
  })
  if (!context) return { status: 'unavailable', reason: 'not-paragraph' }

  let alignedSource = source
  let range = offsets(context.range)
  let includesUncommittedChanges = false
  for (const area of ['unstaged', 'staged'] as const) {
    const change = status[area].find((candidate) => candidate.path === relativePath)
    if (!change) continue
    signal?.throwIfAborted()
    const comparison = await api.diff({
      rootPath: status.rootPath,
      change,
      area
    })
    const beforeText = comparison.before?.text ?? null
    const afterText = comparison.after?.text ?? null
    if (afterText !== alignedSource) {
      return { status: 'unavailable', reason: comparison.after?.text === null ? 'large-file' : 'history-changed' }
    }
    const mapped = mapSourceRangeBackward(beforeText, alignedSource, range)
    if (!mapped) return { status: 'unavailable', reason: 'large-file' }
    if (mapped.created || beforeText === null) {
      return { status: 'unavailable', reason: 'new-uncommitted' }
    }
    includesUncommittedChanges ||= mapped.changed
    alignedSource = beforeText
    const previous = await inspectParagraph({
      provider,
      rootPath: workspace.rootPath,
      filePath: selection.filePath,
      source: alignedSource,
      startOffset: mapped.startOffset,
      endOffset: mapped.endOffset,
      sourceRevision: workspace.sourceRevision + (area === 'unstaged' ? 1 : 2)
    })
    if (!previous) return { status: 'unavailable', reason: 'new-uncommitted' }
    range = offsets(previous.range)
  }
  signal?.throwIfAborted()
  return {
    status: 'ready',
    anchor: {
      path: relativePath,
      headSource: alignedSource,
      ...range,
      includesUncommittedChanges
    }
  }
}

export async function traceGitParagraphHistory({
  api,
  provider,
  rootPath,
  workspaceRootPath,
  commits,
  anchor,
  resume,
  signal,
  onProgress
}: {
  api: WorkspaceGitHistoryApi
  provider: GitParagraphHistoryProvider
  rootPath: string
  workspaceRootPath: string
  commits: readonly WorkspaceGitCommitSummary[]
  anchor: GitParagraphHistoryAnchor
  resume?: GitParagraphHistoryResume
  signal: AbortSignal
  onProgress?(trace: GitParagraphHistoryTrace): void
}): Promise<GitParagraphHistoryTrace> {
  const entries: GitParagraphHistoryEntry[] = [...(resume?.entries ?? [])]
  const absolutePath = createWorkspacePathChild({
    rootPath: workspaceRootPath,
    relativePath: anchor.path
  })
  let currentSource = resume?.source ?? anchor.headSource
  let range = {
    startOffset: resume?.startOffset ?? anchor.startOffset,
    endOffset: resume?.endOffset ?? anchor.endOffset
  }
  let processed = resume?.processed ?? 0
  let reachedCreation = false
  const progress = (complete: boolean): GitParagraphHistoryTrace => ({
    entries: [...entries],
    processed,
    complete,
    ...(!complete ? { continuation: {
      source: currentSource,
      startOffset: range.startOffset,
      endOffset: range.endOffset
    } } : {})
  })
  for (const commit of commits) {
    signal.throwIfAborted()
    const comparison = await api.pathDiff({
      rootPath,
      oid: commit.oid,
      parent: 0,
      path: anchor.path
    }, signal)
    processed++
    if (!comparison) {
      onProgress?.(progress(false))
      continue
    }
    const beforeText = comparison.before?.text ?? null
    const afterText = comparison.after?.text ?? null
    if (afterText !== currentSource) {
      throw new Error(comparison.after?.text === null
        ? 'The paragraph file is too large or is not UTF-8 text'
        : 'Git history changed while tracing the paragraph')
    }
    const mapped = mapSourceRangeBackward(beforeText, currentSource, range)
    if (!mapped) throw new Error('The paragraph comparison exceeds the source diff limit')
    const previous = !mapped.created && beforeText !== null
      ? await inspectParagraph({
          provider,
          rootPath: workspaceRootPath,
          filePath: absolutePath,
          source: beforeText,
          startOffset: mapped.startOffset,
          endOffset: mapped.endOffset,
          sourceRevision: processed,
          requireParagraph: true
        })
      : null
    if (mapped.changed) {
      entries.push({
        commit,
        beforeSource: beforeText === null || !previous
          ? null
          : beforeText.slice(previous.range.start.offset, previous.range.end.offset),
        afterSource: currentSource.slice(range.startOffset, range.endOffset)
      })
    }
    if (mapped.created || beforeText === null) {
      reachedCreation = true
      onProgress?.(progress(true))
      break
    }
    currentSource = beforeText
    if (!previous) {
      reachedCreation = true
      onProgress?.(progress(true))
      break
    }
    range = offsets(previous.range)
    onProgress?.(progress(false))
  }
  return progress(reachedCreation)
}

export function mapSourceRangeBackward(
  beforeSource: string | null,
  afterSource: string,
  range: { startOffset: number; endOffset: number }
): { startOffset: number; endOffset: number; changed: boolean; created: boolean } | null {
  if (beforeSource === null) {
    return { startOffset: 0, endOffset: 0, changed: true, created: true }
  }
  if (beforeSource.length > MAX_TEXT_LENGTH || afterSource.length > MAX_TEXT_LENGTH ||
      range.startOffset < 0 || range.endOffset < range.startOffset ||
      range.endOffset > afterSource.length) return null
  const beforeLines = tokenizeLines(beforeSource)
  const afterLines = tokenizeLines(afterSource)
  if (!beforeLines || !afterLines || beforeLines.length + afterLines.length > MAX_LINE_COUNT) return null
  const changes = !beforeLines.length ? [{ value: afterLines, added: true, removed: false }]
    : !afterLines.length ? [{ value: beforeLines, added: false, removed: true }]
    : diffArrays(beforeLines, afterLines, { timeout: 40, maxEditLength: 4000 })
  if (!changes) return null

  const segments: DiffSegment[] = []
  let beforeOffset = 0
  let afterOffset = 0
  for (let index = 0; index < changes.length;) {
    const change = changes[index]!
    if (!change.added && !change.removed) {
      const length = joinedLength(change.value)
      segments.push({
        kind: 'context',
        beforeStart: beforeOffset,
        beforeEnd: beforeOffset + length,
        afterStart: afterOffset,
        afterEnd: afterOffset + length
      })
      beforeOffset += length
      afterOffset += length
      index++
      continue
    }
    const segment: DiffSegment = {
      kind: 'change',
      beforeStart: beforeOffset,
      beforeEnd: beforeOffset,
      afterStart: afterOffset,
      afterEnd: afterOffset
    }
    while (index < changes.length && (changes[index]!.added || changes[index]!.removed)) {
      const item = changes[index]!
      const length = joinedLength(item.value)
      if (item.removed) beforeOffset += length
      if (item.added) afterOffset += length
      index++
    }
    segment.beforeEnd = beforeOffset
    segment.afterEnd = afterOffset
    segments.push(segment)
  }
  const changed = segments.some((segment) => segment.kind === 'change' &&
    rangeTouchesChange(range.startOffset, range.endOffset, segment))
  const startOffset = mapBoundary(segments, range.startOffset, 'start')
  const endOffset = mapBoundary(segments, range.endOffset, 'end')
  if (startOffset === null || endOffset === null) return null
  const normalizedStart = Math.min(startOffset, endOffset)
  const normalizedEnd = Math.max(startOffset, endOffset)
  return {
    startOffset: normalizedStart,
    endOffset: normalizedEnd,
    changed,
    created: changed && normalizedStart === normalizedEnd
  }
}

type DiffSegment = {
  kind: 'context' | 'change'
  beforeStart: number
  beforeEnd: number
  afterStart: number
  afterEnd: number
}

function rangeTouchesChange(start: number, end: number, segment: DiffSegment): boolean {
  if (segment.afterStart === segment.afterEnd) {
    return start === end
      ? start === segment.afterStart
      : segment.afterStart > start && segment.afterStart < end
  }
  if (start === end) return start >= segment.afterStart && start <= segment.afterEnd
  return Math.max(start, segment.afterStart) < Math.min(end, segment.afterEnd)
}

function mapBoundary(
  segments: readonly DiffSegment[],
  offset: number,
  boundary: 'start' | 'end'
): number | null {
  const removedAtBoundary = segments.find((segment) => segment.kind === 'change' &&
    segment.afterStart === offset && segment.afterEnd === offset)
  if (removedAtBoundary) {
    return boundary === 'start'
      ? removedAtBoundary.beforeEnd
      : removedAtBoundary.beforeStart
  }
  for (const segment of segments) {
    if (offset < segment.afterStart) continue
    if (offset > segment.afterEnd) continue
    if (segment.kind === 'context') {
      return segment.beforeStart + offset - segment.afterStart
    }
    if (segment.afterStart === segment.afterEnd) {
      return boundary === 'start' ? segment.beforeEnd : segment.beforeStart
    }
    if (offset <= segment.afterStart) return segment.beforeStart
    if (offset >= segment.afterEnd) return segment.beforeEnd
    return boundary === 'start' ? segment.beforeStart : segment.beforeEnd
  }
  const last = segments.at(-1)
  return last && offset === last.afterEnd ? last.beforeEnd : null
}

async function inspectParagraph({
  provider,
  rootPath,
  filePath,
  source,
  startOffset,
  endOffset,
  sourceRevision,
  requireParagraph = false
}: {
  provider: GitParagraphHistoryProvider
  rootPath: string
  filePath: string
  source: string
  startOffset: number
  endOffset: number
  sourceRevision: number
  requireParagraph?: boolean
}): Promise<DocumentContext | null> {
  if (startOffset < 0 || endOffset < startOffset || endOffset > source.length) return null
  const workspace = createWorkspaceState({
    rootPath,
    mainFilePath: filePath,
    rootAccess: 'memory',
    filePaths: [filePath],
    files: { [filePath]: source }
  })
  const context = await provider.inspectDocumentContext({
    workspace: { ...workspace, sourceRevision },
    filePath,
    startOffset,
    endOffset,
    includeStructuralActions: false
  })
  if (!context || context.range.filePath !== filePath) return null
  if (requireParagraph && context.kind !== 'paragraph') return null
  const contextStart = context.range.start.offset
  const contextEnd = context.range.end.offset
  if (contextStart < 0 || contextEnd < contextStart || contextEnd > source.length) return null
  const intersects = startOffset === endOffset
    ? contextStart <= startOffset && startOffset <= contextEnd
    : Math.max(contextStart, startOffset) < Math.min(contextEnd, endOffset)
  if (!intersects) return null
  return context
}

function offsets(range: SourceRange): { startOffset: number; endOffset: number } {
  return { startOffset: range.start.offset, endOffset: range.end.offset }
}

function tokenizeLines(source: string): string[] | null {
  const lines: string[] = []
  let start = 0
  while (start < source.length) {
    if (lines.length === MAX_LINE_COUNT) return null
    const newline = source.indexOf('\n', start)
    const end = newline === -1 ? source.length : newline + 1
    lines.push(source.slice(start, end))
    start = end
  }
  return lines
}

function joinedLength(lines: readonly string[]): number {
  return lines.reduce((total, line) => total + line.length, 0)
}
