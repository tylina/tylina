import type { SourceSelection } from '../source-pane'
import { transformSelectionForSourceCommand } from './document-source-command-plan'
import type { MonacoWorkspaceSourceRepository } from './monaco-workspace-source-repository'
import type {
  WorkspaceSourceEditResult,
  WorkspaceSourceResource
} from './types'

interface DocumentPasteResourceContext {
  repository: MonacoWorkspaceSourceRepository
  workspaceId: string
  workspaceRevision: number
  filePath: string
  fileVersion: number
  source: string
  selection: SourceSelection
}

type SuccessfulWorkspaceSourceEditResult =
  Extract<WorkspaceSourceEditResult, { snapshot: unknown }>
type FailedWorkspaceSourceEditResult =
  Exclude<WorkspaceSourceEditResult, { snapshot: unknown }>

export type DocumentPasteResourceApplication =
  | {
      result: SuccessfulWorkspaceSourceEditResult
      projection: {
        nextSource: string
        edits: Array<{ start: number; end: number; insert: string }>
        afterSelection: SourceSelection
      }
    }
  | {
      result: FailedWorkspaceSourceEditResult
      projection: null
    }

export interface TrackedDocumentPasteRequest {
  text: string
  filePath: string
  start: number
  end: number
  expectedSource: string
  expectedRevision: number
  resources?: readonly WorkspaceSourceResource[]
}

export function createTrackedDocumentPasteEdit({
  context,
  text,
  filePath,
  start,
  end,
  expectedSource,
  expectedRevision
}: {
  context: DocumentPasteResourceContext | null
  text: string
  filePath: string
  start: number
  end: number
  expectedSource: string
  expectedRevision: number
}): {
  start: number
  end: number
  afterSelection: SourceSelection
} | null {
  if (
    !text ||
    start < 0 ||
    end < start ||
    end > expectedSource.length ||
    !context ||
    context.filePath !== filePath ||
    context.workspaceRevision !== expectedRevision ||
    context.source !== expectedSource
  ) return null
  const targetIsCurrentSelection =
    context.selection.start === start && context.selection.end === end
  return {
    start,
    end,
    afterSelection: targetIsCurrentSelection
      ? { start, end: start + text.length }
      : transformSelectionForSourceCommand(context.selection, {
          edits: [{ startOffset: start, endOffset: end, replacement: text }],
          selectionStartOffset: start,
          selectionEndOffset: start + text.length
        })
  }
}

export function applyDocumentPasteWithResources({
  context,
  text,
  resources,
  target = {
    start: context.selection.start,
    end: context.selection.end,
    afterSelection: {
      start: context.selection.start,
      end: context.selection.start + text.length
    }
  }
}: {
  context: DocumentPasteResourceContext
  text: string
  resources: readonly WorkspaceSourceResource[]
  target?: {
    start: number
    end: number
    afterSelection: SourceSelection
  }
}): DocumentPasteResourceApplication {
  const { start, end, afterSelection } = target
  const edits = [{ start, end, insert: text }]
  const nextSource =
    context.source.slice(0, start) +
    text +
    context.source.slice(end)
  const result = context.repository.applyWorkspaceTextEdit({
    workspaceId: context.workspaceId,
    workspaceRevision: context.workspaceRevision,
    label: 'Paste rich text',
    code: 'tylina.clipboard.paste-rich-text',
    files: [{
      filePath: context.filePath,
      fileVersion: context.fileVersion,
      edits
    }],
    resources
  })
  return {
    result,
    projection: result.status === 'applied'
      ? { nextSource, edits, afterSelection }
      : null
  } as DocumentPasteResourceApplication
}
