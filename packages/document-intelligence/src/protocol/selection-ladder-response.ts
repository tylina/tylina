import type {
  DocumentSelectionLadderRange,
  SourceRange,
  WorkspaceState
} from '../index'
import { convertSourceRangeFromUtf8Offsets } from './source-range-response'

const SELECT_ALL_SCOPES = new Set(['content', 'structure'])

export function convertSelectionLadderRangesResponse(
  workspace: WorkspaceState,
  response: unknown
): DocumentSelectionLadderRange[] {
  if (!isRecord(response) || !Array.isArray(response.ranges)) {
    throw new Error('Tinymist sidecar response did not include source ranges')
  }
  return response.ranges.map((value) => {
    if (
      !isRecord(value) ||
      (value.selectAllScope !== undefined &&
        (typeof value.selectAllScope !== 'string' ||
          !SELECT_ALL_SCOPES.has(value.selectAllScope))) ||
      (value.clipboardText !== undefined && typeof value.clipboardText !== 'string')
    ) {
      throw new Error('Tinymist sidecar returned an invalid selection ladder range')
    }
    return {
      ...convertSourceRangeFromUtf8Offsets(workspace, value as unknown as SourceRange),
      ...(typeof value.selectAllScope === 'string'
        ? {
            selectAllScope:
              value.selectAllScope as DocumentSelectionLadderRange['selectAllScope']
          }
        : {}),
      ...(typeof value.clipboardText === 'string'
        ? { clipboardText: value.clipboardText }
        : {})
    }
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
