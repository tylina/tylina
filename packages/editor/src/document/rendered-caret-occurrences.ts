import type { RenderedPosition } from '@tylina/editor-host/document-intelligence'

type CaretAffinity = NonNullable<RenderedPosition['caretAffinity']>

interface CaretOccurrenceGroup {
  key: string | null
  positions: RenderedPosition[]
}

export function collapseRenderedCaretOccurrenceAliases(
  positions: RenderedPosition[],
  hasPhysicalPreference: boolean
): RenderedPosition[] {
  if (positions.length < 2) return positions

  const groups: CaretOccurrenceGroup[] = []
  const groupsByKey = new Map<string, CaretOccurrenceGroup>()
  let hasAliases = false

  for (const position of positions) {
    const key = renderedCaretOccurrenceKey(position)
    if (key === null) {
      groups.push({ key: null, positions: [position] })
      continue
    }

    const existing = groupsByKey.get(key)
    if (existing) {
      existing.positions.push(position)
      hasAliases = true
      continue
    }

    const group = { key, positions: [position] }
    groupsByKey.set(key, group)
    groups.push(group)
  }

  if (!hasAliases) return positions

  const primaryPosition = hasPhysicalPreference ? positions[0] : null
  const preferredAffinity = primaryPosition?.caretAffinity ?? 'downstream'
  return groups.map((group) => selectOccurrencePosition({
    group,
    preferredAffinity,
    primaryPosition
  }))
}

function renderedCaretOccurrenceKey(position: RenderedPosition): string | null {
  return position.occurrenceId === undefined
    ? null
    : `${position.pageIndex}:${position.occurrenceId}`
}

function selectOccurrencePosition({
  group,
  preferredAffinity,
  primaryPosition
}: {
  group: CaretOccurrenceGroup
  preferredAffinity: CaretAffinity
  primaryPosition: RenderedPosition | null
}): RenderedPosition {
  if (primaryPosition && group.positions.includes(primaryPosition)) {
    return primaryPosition
  }

  return group.positions.find(
    (position) => position.caretAffinity === preferredAffinity
  ) ?? group.positions.find(
    (position) => position.caretAffinity === 'downstream'
  ) ?? group.positions.find(
    (position) => position.caretAffinity === 'interior'
  ) ?? group.positions[0]!
}
