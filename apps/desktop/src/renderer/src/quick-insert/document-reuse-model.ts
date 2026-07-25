import type { DocumentReuseItem } from '@tylina/document-intelligence'

export interface DocumentReuseFamily {
  callee: string
  items: DocumentReuseItem[]
  exampleCount: number
  occurrenceCount: number
  firstOffset: number
}

export function createDocumentReuseFamilies(
  items: readonly DocumentReuseItem[]
): DocumentReuseFamily[] {
  const byCallee = new Map<string, DocumentReuseItem[]>()
  for (const item of items) {
    const familyItems = byCallee.get(item.callee)
    if (familyItems) familyItems.push(item)
    else byCallee.set(item.callee, [item])
  }

  return [...byCallee.entries()]
    .map(([callee, familyItems]) => {
      const sortedItems = [...familyItems].sort(compareDocumentOrder)
      return {
        callee,
        items: sortedItems,
        exampleCount: sortedItems.length,
        occurrenceCount: sortedItems.reduce(
          (total, item) => total + item.occurrenceCount,
          0
        ),
        firstOffset: sortedItems[0]?.range.start.offset ?? Number.MAX_SAFE_INTEGER
      }
    })
    .sort((left, right) => (
      right.occurrenceCount - left.occurrenceCount ||
      right.exampleCount - left.exampleCount ||
      left.firstOffset - right.firstOffset ||
      left.callee.localeCompare(right.callee)
    ))
}

export function searchDocumentReuseItems(
  families: readonly DocumentReuseFamily[],
  query: string
): DocumentReuseItem[] {
  const terms = normalizedTerms(query)
  if (terms.length === 0) return []
  return families
    .flatMap((family) => family.items)
    .filter((item) => {
      const searchable = [
        item.callee,
        item.summary
      ].join(' ').toLocaleLowerCase()
      return terms.every((term) => searchable.includes(term))
    })
    .sort((left, right) => (
      searchRank(left, terms) - searchRank(right, terms) ||
      compareDocumentOrder(left, right)
    ))
}

function searchRank(item: DocumentReuseItem, terms: readonly string[]): number {
  const callee = item.callee.toLocaleLowerCase()
  if (terms.length === 1 && callee === terms[0]) return 0
  if (terms.every((term) => callee.startsWith(term))) return 1
  if (terms.every((term) => callee.includes(term))) return 2
  return 3
}

function normalizedTerms(query: string): string[] {
  return query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/u)
    .filter(Boolean)
}

function compareDocumentOrder(
  left: DocumentReuseItem,
  right: DocumentReuseItem
): number {
  return (
    left.range.start.offset - right.range.start.offset ||
    left.range.end.offset - right.range.end.offset
  )
}
