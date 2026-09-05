import type { WorkspaceState } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { ContentImportCandidates } from './content-import-model'

type DocumentPastePlanner = Pick<
  TylinaApi['documentIntelligence'],
  'prepareSourceEdit' | 'validateWorkspace'
>

export interface DocumentPasteTargetSnapshot {
  workspace: WorkspaceState
  filePath: string
  start: number
  end: number
  expectedSource: string
  expectedRevision: number
}

export interface PreparedDocumentPasteCandidates {
  start: number
  end: number
  candidates: ContentImportCandidates
}

export interface PreparedDocumentPasteSource {
  start: number
  end: number
  source: string
}

interface PreparedCandidate {
  start: number
  end: number
  replacement: string
}

export async function prepareDocumentPasteCandidates({
  provider,
  target,
  candidates
}: {
  provider: DocumentPastePlanner
  target: DocumentPasteTargetSnapshot
  candidates: ContentImportCandidates
}): Promise<PreparedDocumentPasteCandidates> {
  validateTargetSnapshot(target)
  const plannedBySource = new Map<string, Promise<PreparedCandidate>>()
  for (const source of Object.values(candidates)) {
    if (source === null || plannedBySource.has(source)) continue
    plannedBySource.set(source, prepareCandidate({ provider, target, source }))
  }
  if (plannedBySource.size === 0) {
    throw new Error('Document paste has no source candidate')
  }

  const sources = [...plannedBySource.keys()]
  const settled = await Promise.allSettled(
    [...plannedBySource.values()]
  )
  const plannedEntries = settled.flatMap((result, index) =>
    result.status === 'fulfilled'
      ? [[sources[index]!, result.value] as const]
      : []
  )
  if (plannedEntries.length === 0) {
    const reasons = settled.flatMap((result) =>
      result.status === 'rejected'
        ? [errorMessage(result.reason)]
        : []
    )
    throw new Error(
      reasons.length > 0
        ? `Document paste candidates failed: ${reasons.join('; ')}`
        : 'Document paste has no valid source candidate'
    )
  }
  const plannedCandidates = new Map(plannedEntries)
  const start = Math.min(...plannedEntries.map(([, planned]) => planned.start))
  const end = Math.max(...plannedEntries.map(([, planned]) => planned.end))

  return {
    start,
    end,
    candidates: mapCandidates(candidates, (source) => {
      const planned = plannedCandidates.get(source)
      if (!planned) return null
      return (
        target.expectedSource.slice(start, planned.start) +
        planned.replacement +
        target.expectedSource.slice(planned.end, end)
      )
    })
  }
}

export async function prepareDocumentPasteSource({
  provider,
  target,
  source
}: {
  provider: DocumentPastePlanner
  target: DocumentPasteTargetSnapshot
  source: string
}): Promise<PreparedDocumentPasteSource> {
  const plan = await prepareDocumentPasteCandidates({
    provider,
    target,
    candidates: {
      plain: source,
      markdown: null,
      typst: null,
      html: null,
      tex: null
    }
  })
  const plannedSource = plan.candidates.plain
  if (plannedSource === null) {
    throw new Error('Document paste source was not planned')
  }
  return {
    start: plan.start,
    end: plan.end,
    source: plannedSource
  }
}

async function prepareCandidate({
  provider,
  target,
  source
}: {
  provider: DocumentPastePlanner
  target: DocumentPasteTargetSnapshot
  source: string
}): Promise<PreparedCandidate> {
  const optimisticSource =
    target.expectedSource.slice(0, target.start) +
    source +
    target.expectedSource.slice(target.end)
  const insertedEnd = target.start + source.length
  const workspaceFile = target.workspace.files[target.filePath]
  if (!workspaceFile) {
    throw new Error('Document paste target file is missing')
  }
  const plan = await provider.prepareSourceEdit({
    workspace: {
      ...target.workspace,
      files: {
        ...target.workspace.files,
        [target.filePath]: {
          ...workspaceFile,
          contents: optimisticSource
        }
      }
    },
    filePath: target.filePath,
    startOffset: target.start,
    endOffset: insertedEnd,
    replacement: source
  })
  const start = plan.replaceStartOffset ?? target.start
  const optimisticEnd = plan.replaceEndOffset ?? insertedEnd
  if (start > target.start || optimisticEnd < insertedEnd) {
    throw new Error('Document paste provider plan does not contain the inserted source')
  }

  const end =
    optimisticEnd - source.length + (target.end - target.start)
  if (
    start < 0 ||
    end < target.end ||
    end > target.expectedSource.length
  ) {
    throw new Error('Document paste provider plan is outside the target source')
  }
  const candidateSource =
    target.expectedSource.slice(0, start) +
    plan.replacement +
    target.expectedSource.slice(end)
  const validation = await provider.validateWorkspace({
    workspace: {
      ...target.workspace,
      sourceRevision: target.workspace.sourceRevision + 1,
      files: {
        ...target.workspace.files,
        [target.filePath]: {
          ...workspaceFile,
          contents: candidateSource
        }
      }
    }
  })
  if (!validation.valid) {
    throw new Error('Document paste candidate does not compile')
  }

  return {
    start,
    end,
    replacement: plan.replacement
  }
}

function validateTargetSnapshot(target: DocumentPasteTargetSnapshot): void {
  if (
    target.start < 0 ||
    target.end < target.start ||
    target.end > target.expectedSource.length ||
    target.workspace.files[target.filePath]?.contents !== target.expectedSource
  ) {
    throw new Error('Document paste target snapshot is invalid')
  }
}

function mapCandidates(
  candidates: ContentImportCandidates,
  transform: (source: string) => string | null
): ContentImportCandidates {
  return {
    plain: candidates.plain === null ? null : transform(candidates.plain),
    markdown: candidates.markdown === null ? null : transform(candidates.markdown),
    typst: candidates.typst === null ? null : transform(candidates.typst),
    html: candidates.html === null ? null : transform(candidates.html),
    tex: candidates.tex === null ? null : transform(candidates.tex)
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
