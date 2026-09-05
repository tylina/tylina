import type {
  SourceEditPlan,
  WorkspaceState
} from '@tylina/document-intelligence'

import type { SourceInsertionTarget } from '../editor/source-insertion-target'

export const QUIVER_BRIDGE_VERSION = 1
export const QUIVER_SOURCE_LIMIT = 2_000_000

export interface QuiverInsertionSession {
  activeSurface: 'document' | 'source' | 'preamble'
  rootPath: string
  sourceRevision: number
  fileVersion: number
  expectedSource: string
  target: SourceInsertionTarget
}

export interface QuiverExportResult {
  requestId: number
  source: string
  incompatibilities: string[]
}

export type QuiverBridgeMessage =
  | { kind: 'ready' }
  | { kind: 'export'; result: QuiverExportResult }
  | { kind: 'error'; requestId: number; message: string }

export interface QuiverPlannedEdit {
  filePath: string
  startOffset: number
  endOffset: number
  replacement: string
  blankPreviewSource?: string
  before: string
}

export function normalizeQuiverBridgeMessage(value: unknown): QuiverBridgeMessage | null {
  if (!isRecord(value) || value.version !== QUIVER_BRIDGE_VERSION) return null
  if (value.type === 'tylina:quiver-ready') return { kind: 'ready' }

  if (
    value.type === 'tylina:quiver-export-error' &&
    Number.isSafeInteger(value.requestId) &&
    typeof value.message === 'string'
  ) {
    return {
      kind: 'error',
      requestId: value.requestId as number,
      message: value.message
    }
  }

  if (
    value.type !== 'tylina:quiver-export-result' ||
    !Number.isSafeInteger(value.requestId) ||
    typeof value.source !== 'string' ||
    value.source.length > QUIVER_SOURCE_LIMIT ||
    !Array.isArray(value.incompatibilities) ||
    !value.incompatibilities.every((item) => typeof item === 'string')
  ) {
    return null
  }

  return {
    kind: 'export',
    result: {
      requestId: value.requestId as number,
      source: value.source,
      incompatibilities: [...new Set(value.incompatibilities as string[])]
    }
  }
}

export function createQuiverInsertionSource(exportedSource: string): string {
  const source = exportedSource.trim()
  if (!source || source.length > QUIVER_SOURCE_LIMIT) {
    throw new Error('Quiver returned an invalid Fletcher source payload')
  }

  return `#{
  import "@preview/fletcher:0.5.8" as fletcher: diagram, node, edge
  [
${source}
  ]
}`
}

export function createQuiverPlannedEdit({
  workspace,
  session,
  plan
}: {
  workspace: WorkspaceState
  session: QuiverInsertionSession
  plan: SourceEditPlan
}): QuiverPlannedEdit {
  const source = workspace.files[session.target.filePath]?.contents
  if (
    source === undefined ||
    source !== session.expectedSource ||
    workspace.rootPath !== session.rootPath ||
    workspace.sourceRevision !== session.sourceRevision
  ) {
    throw new Error('stale')
  }
  const startOffset = plan.replaceStartOffset ?? session.target.startOffset
  const endOffset = plan.replaceEndOffset ?? session.target.endOffset
  if (
    !Number.isInteger(startOffset) ||
    !Number.isInteger(endOffset) ||
    startOffset < 0 ||
    endOffset < startOffset ||
    endOffset > source.length
  ) {
    throw new Error('Tinymist returned an invalid diagram source edit')
  }

  return {
    filePath: session.target.filePath,
    startOffset,
    endOffset,
    replacement: plan.replacement,
    ...(plan.blankPreviewSource === undefined
      ? {}
      : { blankPreviewSource: plan.blankPreviewSource }),
    before: source.slice(startOffset, endOffset)
  }
}

export function createQuiverPreviewWorkspace(
  workspace: WorkspaceState,
  edit: QuiverPlannedEdit,
  blankDocument = false
): WorkspaceState {
  const file = workspace.files[edit.filePath]
  if (!file) throw new Error('The diagram target file is missing')
  return {
    ...workspace,
    files: {
      ...workspace.files,
      [edit.filePath]: {
        ...file,
        contents: blankDocument
          ? edit.blankPreviewSource ?? edit.replacement
          : file.contents.slice(0, edit.startOffset) +
            edit.replacement +
            file.contents.slice(edit.endOffset)
      }
    },
    sourceRevision: workspace.sourceRevision + 1
  }
}

export function isCurrentQuiverInsertionSession({
  session,
  rootPath,
  sourceRevision,
  fileVersion
}: {
  session: QuiverInsertionSession | null
  rootPath: string
  sourceRevision: number
  fileVersion: number | null
}): boolean {
  return Boolean(
    session &&
    session.rootPath === rootPath &&
    session.sourceRevision === sourceRevision &&
    session.fileVersion === fileVersion
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
