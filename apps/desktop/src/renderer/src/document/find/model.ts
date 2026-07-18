import type { WorkspaceState } from '@tylina/document-intelligence'

export const DOCUMENT_FIND_MATCH_LIMIT = 200

export interface DocumentFindMatch {
  filePath: string
  startOffset: number
  endOffset: number
}

export function findWorkspaceTextMatches({
  workspace,
  filePaths,
  query,
  matchCase,
  limit = DOCUMENT_FIND_MATCH_LIMIT
}: {
  workspace: WorkspaceState
  filePaths: string[]
  query: string
  matchCase: boolean
  limit?: number
}): DocumentFindMatch[] {
  if (!query || limit <= 0) return []
  const needle = matchCase ? query : query.toLocaleLowerCase()
  const matches: DocumentFindMatch[] = []

  for (const filePath of filePaths) {
    const source = workspace.files[filePath]?.contents
    if (source === undefined) continue
    const haystack = matchCase ? source : source.toLocaleLowerCase()
    let offset = 0
    while (offset <= haystack.length - needle.length && matches.length < limit) {
      const startOffset = haystack.indexOf(needle, offset)
      if (startOffset < 0) break
      matches.push({
        filePath,
        startOffset,
        endOffset: startOffset + query.length
      })
      offset = startOffset + Math.max(query.length, 1)
    }
    if (matches.length >= limit) break
  }

  return matches
}

export function moveDocumentFindIndex({
  current,
  count,
  direction
}: {
  current: number
  count: number
  direction: 'next' | 'previous'
}): number {
  if (count <= 0) return 0
  const step = direction === 'next' ? 1 : -1
  return (current + step + count) % count
}
