import type { SourceEditSurfaceRequest } from '../editor/source-edit-surface'
import { createUnplannedSourceLensDraftReplacement, type SourceLensDraft } from './model'

export function createTriggeredSourceSurfaceRequest(
  draft: SourceLensDraft
): SourceEditSurfaceRequest | null {
  if (
    draft.range.start.offset !== draft.range.end.offset ||
    (draft.triggerKind !== 'code' &&
      draft.triggerKind !== 'inline-math' &&
      draft.triggerKind !== 'reference')
  ) {
    return null
  }

  const replacement = createUnplannedSourceLensDraftReplacement(draft)
  const selection = draft.initialSelection ?? {
    start: replacement.length,
    end: replacement.length
  }
  return {
    range: draft.range,
    initialEdit: { replacement, selection }
  }
}
