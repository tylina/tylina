import type { WorkspaceTextEdit } from './types'

export function normalizeWorkspaceTextEdits(
  edits: readonly WorkspaceTextEdit[],
  textLength: number
): { edits: WorkspaceTextEdit[] } | { reason: string } {
  const normalized = edits.map((edit) => ({ ...edit }))

  for (const edit of normalized) {
    if (
      !Number.isInteger(edit.start) ||
      !Number.isInteger(edit.end) ||
      edit.start < 0 ||
      edit.end < edit.start ||
      edit.end > textLength
    ) {
      return { reason: `Invalid UTF-16 source range: ${edit.start}..${edit.end}` }
    }
  }

  normalized.sort((left, right) => left.start - right.start || left.end - right.end)

  for (let index = 1; index < normalized.length; index += 1) {
    const previous = normalized[index - 1]
    const current = normalized[index]
    if (
      current.start < previous.end ||
      (current.start === previous.start &&
        (current.start === current.end || previous.start === previous.end))
    ) {
      return { reason: 'Source edits overlap or have an ambiguous shared insertion point' }
    }
  }

  return {
    edits: normalized.sort(
      (left, right) => right.start - left.start || right.end - left.end
    )
  }
}
