import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import type { TranslationKey } from '@tylina/editor-host/locale'
import type { WorkspaceSaveIssue } from './use-workspace-durability'

export function createWorkspaceSaveIssueMessage({
  issue,
  fallbackName,
  translate
}: {
  issue: WorkspaceSaveIssue | null
  fallbackName: string
  translate(key: TranslationKey, values?: Record<string, string | number>): string
}): string {
  if (!issue) return ''
  const name = createWorkspacePathBasename(issue.paths[0] ?? fallbackName)
  switch (issue.kind) {
    case 'conflict':
      return translate('workspace.saveConflict', { name })
    case 'read-only':
      return translate('workspace.saveReadOnly')
    case 'missing':
      return translate('workspace.mainFileMissing', { name })
    case 'parent-missing':
      return translate('workspace.mainFileParentMissing')
    case 'error':
      return translate('workspace.saveFailed', {
        detail: issue.detail ?? fallbackName
      })
  }
}
