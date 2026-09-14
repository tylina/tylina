import type { SourceNavigationApi } from '@tylina/editor-host/source-navigation'
import type { SourceEditSurfaceResolver } from '../editor/source-edit-surface'

/** Preamble feedback gets first refusal; host navigation never steals pending typed edits. */
export function createHostSourceSurfaceResolver(
  sourceNavigation: SourceNavigationApi | undefined,
  resolveEditorSurface: SourceEditSurfaceResolver
): SourceEditSurfaceResolver {
  return (request) => {
    if (
      request.activation === 'automatic-document-feedback' &&
      resolveEditorSurface(request)
    ) {
      return true
    }
    if (sourceNavigation && !request.initialEdit) {
      sourceNavigation.open({
        filePath: request.range.filePath,
        range: { start: request.range.start.offset, end: request.range.end.offset }
      })
      return true
    }
    if (request.activation === 'automatic-document-feedback') return false
    return resolveEditorSurface(request)
  }
}
