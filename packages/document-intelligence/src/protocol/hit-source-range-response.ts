import type { SourceRange, WorkspaceState } from '../index'
import { convertSourceRangeFromUtf8Offsets } from './source-range-response'

export function convertHitSourceRangeResponse(
  workspace: WorkspaceState,
  response: unknown
): SourceRange | null {
  if (!isRecord(response) || !('range' in response)) {
    throw new Error('Tinymist sidecar response did not include a source range')
  }
  const range = response.range
  if (range === null) return null
  if (!isSourceRangeRecord(range)) {
    throw new Error('Tinymist sidecar returned an invalid rendered hit source range')
  }

  const paths = [range.filePath, range.start.path, range.end.path]
  if (paths.some((path) => path !== range.filePath)) {
    throw new Error('Tinymist sidecar returned an inconsistent rendered hit source range')
  }
  if (!Object.hasOwn(workspace.files, range.filePath)) return null

  return convertSourceRangeFromUtf8Offsets(
    workspace,
    range as unknown as SourceRange
  )
}

function isSourceRangeRecord(value: unknown): value is {
  filePath: string
  start: { path: string }
  end: { path: string }
} {
  return isRecord(value) &&
    typeof value.filePath === 'string' &&
    isRecord(value.start) &&
    typeof value.start.path === 'string' &&
    isRecord(value.end) &&
    typeof value.end.path === 'string'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
