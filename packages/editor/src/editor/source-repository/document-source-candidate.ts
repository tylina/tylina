import type {
  SourceCommandPlan,
  WorkspaceState
} from '@tylina/document-intelligence'

import { createWorkspaceProviderInput } from '../state/compile'
import { applySourceCommandEdits } from './document-source-command-plan'

export interface DocumentSourceCandidate {
  source: string
  workspace: WorkspaceState
}

interface DocumentSourceCandidateValidator {
  validateWorkspace(request: {
    workspace: WorkspaceState
  }): Promise<{ valid: boolean }>
}

export function createDocumentSourceEditCandidate({
  workspace,
  filePath,
  expectedSource,
  startOffset,
  endOffset,
  replacement
}: {
  workspace: WorkspaceState
  filePath: string
  expectedSource: string
  startOffset: number
  endOffset: number
  replacement: string
}): DocumentSourceCandidate | null {
  if (
    !Number.isSafeInteger(startOffset) ||
    !Number.isSafeInteger(endOffset) ||
    startOffset < 0 ||
    endOffset < startOffset ||
    endOffset > expectedSource.length
  ) return null
  return createCandidateWorkspace({
    workspace,
    filePath,
    expectedSource,
    source:
      expectedSource.slice(0, startOffset) +
      replacement +
      expectedSource.slice(endOffset)
  })
}

function createDocumentSourceCommandCandidate({
  workspace,
  filePath,
  expectedSource,
  plan
}: {
  workspace: WorkspaceState
  filePath: string
  expectedSource: string
  plan: SourceCommandPlan
}): DocumentSourceCandidate | null {
  const source = applySourceCommandEdits(expectedSource, plan)
  if (source === null) return null
  return createCandidateWorkspace({ workspace, filePath, expectedSource, source })
}

export async function validateDocumentSourceCommandCandidate({
  provider,
  workspace,
  filePath,
  expectedSource,
  plan
}: {
  provider: DocumentSourceCandidateValidator
  workspace: WorkspaceState
  filePath: string
  expectedSource: string
  plan: SourceCommandPlan
}): Promise<DocumentSourceCandidate | null> {
  const candidate = createDocumentSourceCommandCandidate({
    workspace,
    filePath,
    expectedSource,
    plan
  })
  if (!candidate) return null
  const validation = await provider.validateWorkspace({
    workspace: candidate.workspace
  }).catch(() => null)
  return validation?.valid ? candidate : null
}

function createCandidateWorkspace({
  workspace,
  filePath,
  expectedSource,
  source
}: {
  workspace: WorkspaceState
  filePath: string
  expectedSource: string
  source: string
}): DocumentSourceCandidate | null {
  const file = workspace.files[filePath]
  if (!file || file.contents !== expectedSource) return null
  return {
    source,
    workspace: createWorkspaceProviderInput({
      ...workspace,
      files: {
        ...workspace.files,
        [filePath]: {
          ...file,
          contents: source
        }
      },
      sourceRevision: workspace.sourceRevision + 1
    })
  }
}
