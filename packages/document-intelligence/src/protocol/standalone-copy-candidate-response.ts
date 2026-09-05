import type {
  DocumentStandaloneCopyCandidate,
  SourceRange,
  WorkspaceState
} from '../index'
import { convertSourceRangeFromUtf8Offsets } from './source-range-response'

export function convertStandaloneCopyCandidateResponse(
  workspace: WorkspaceState,
  response: unknown
): DocumentStandaloneCopyCandidate | null {
  if (!isRecord(response) || !('standaloneCopyCandidate' in response)) {
    throw new Error('Tinymist sidecar response did not include a standalone copy candidate')
  }
  const candidate = response.standaloneCopyCandidate
  if (candidate === null) return null
  if (
    !isRecord(candidate) ||
    (candidate.clipboardText !== undefined && typeof candidate.clipboardText !== 'string')
  ) {
    throw new Error('Tinymist sidecar returned an invalid standalone copy candidate')
  }
  return {
    ...convertSourceRangeFromUtf8Offsets(
      workspace,
      candidate as unknown as SourceRange
    ),
    ...(typeof candidate.clipboardText === 'string'
      ? { clipboardText: candidate.clipboardText }
      : {})
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
