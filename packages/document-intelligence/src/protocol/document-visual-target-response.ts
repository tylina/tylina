import type {
  DocumentVisualTarget,
  RenderedPosition,
  WorkspaceState
} from '../index'
import { convertDocumentTargetResponse } from './sidecar-response'

export function convertDocumentVisualTargetResponse(
  workspace: WorkspaceState,
  response: unknown
): DocumentVisualTarget | null {
  if (!isRecord(response) || !('documentVisualTarget' in response)) {
    throw new Error('Tinymist sidecar response did not include a visual document target')
  }
  const result = response.documentVisualTarget
  if (result === null) return null
  if (
    !isRecord(result) ||
    !isRecord(result.target) ||
    !isRenderedPosition(result.position) ||
    typeof result.preferredX !== 'number' ||
    !Number.isFinite(result.preferredX)
  ) {
    throw new Error('Tinymist sidecar returned an invalid visual document target')
  }
  const target = convertDocumentTargetResponse(workspace, { target: result.target })
  if (!target) {
    throw new Error('Tinymist sidecar returned a visual result without a target')
  }
  return {
    target,
    position: result.position,
    preferredX: result.preferredX
  }
}

function isRenderedPosition(value: unknown): value is RenderedPosition {
  return (
    isRecord(value) &&
    typeof value.pageIndex === 'number' &&
    Number.isInteger(value.pageIndex) &&
    value.pageIndex >= 0 &&
    typeof value.x === 'number' &&
    Number.isFinite(value.x) &&
    typeof value.y === 'number' &&
    Number.isFinite(value.y) &&
    typeof value.height === 'number' &&
    Number.isFinite(value.height) &&
    value.height > 0 &&
    (value.kind === 'text' || value.kind === 'element')
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
