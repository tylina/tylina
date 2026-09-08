import type { WorkspaceTextSelection } from './types'

export function requireNonEmpty(value: string, label: string): string {
  if (value.length === 0) {
    throw new Error(`Expected a non-empty ${label}`)
  }
  return value
}

export function copySelections(
  selections: readonly WorkspaceTextSelection[] | null | undefined
): WorkspaceTextSelection[] | null {
  return selections ? selections.map((selection) => ({ ...selection })) : null
}
