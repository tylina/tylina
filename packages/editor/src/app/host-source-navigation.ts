import type { SourceNavigationApi } from '@tylina/editor-host/source-navigation'
import type { SourceEditSurfaceResolver } from '../editor/source-edit-surface'

/** Explicit source navigation belongs to the host; pending typed edits stay in the editor. */
export function createHostSourceSurfaceResolver(
  sourceNavigation: SourceNavigationApi | undefined,
  resolveEditorSurface: SourceEditSurfaceResolver
): SourceEditSurfaceResolver {
  return (request) => {
    if (sourceNavigation && !request.initialEdit) {
      sourceNavigation.open({
        filePath: request.range.filePath,
        range: { start: request.range.start.offset, end: request.range.end.offset }
      })
      return true
    }
    return resolveEditorSurface(request)
  }
}
