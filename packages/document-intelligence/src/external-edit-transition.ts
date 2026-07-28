import type { DocumentNode, DocumentNodeKind } from './index'

export type ExternalEditTransitionFrameKind = 'remove' | 'add'
export type ExternalEditTransitionAdditionStyle = 'node' | 'typing'

export interface ExternalEditTransitionFocus {
  kind: DocumentNodeKind
  preview: string
  startOffset: number
  endOffset: number
}

export interface ExternalEditTransitionFrame {
  kind: ExternalEditTransitionFrameKind
  source: string
  focus: ExternalEditTransitionFocus
  previousFocus?: ExternalEditTransitionFocus
  typing?: boolean
}

export interface ExternalEditTransitionPlan {
  frames: ExternalEditTransitionFrame[]
  changedSourceUnits: number
}

export interface DocumentVisualDiffPlan {
  beforeRanges: ExternalEditTransitionFocus[]
  afterRanges: ExternalEditTransitionFocus[]
  changedSourceUnits: number
}

interface StructuralUnit {
  node: DocumentNode
  startOffset: number
  endOffset: number
  signature: string
}

interface StructuralChangePlan {
  beforeUnits: StructuralUnit[]
  afterUnits: StructuralUnit[]
  removedUnits: StructuralUnit[]
  addedUnits: StructuralUnit[]
  changedSourceUnits: number
}

const DEFAULT_MAX_FRAMES = 8
const DEFAULT_TYPING_MAX_FRAMES = 48
const MAX_TYPING_FRAME_SOURCE_UNITS = 2_000_000
const TYPING_NODE_KINDS = new Set<DocumentNodeKind>([
  'heading',
  'paragraph',
  'bulletItem',
  'numberedItem',
  'termItem'
])

export function createExternalEditTransitionPlan({
  beforeSource,
  afterSource,
  beforeNodes,
  afterNodes,
  maxFrames,
  additionStyle = 'node'
}: {
  beforeSource: string
  afterSource: string
  beforeNodes: readonly DocumentNode[]
  afterNodes: readonly DocumentNode[]
  maxFrames?: number
  additionStyle?: ExternalEditTransitionAdditionStyle
}): ExternalEditTransitionPlan {
  if (beforeSource === afterSource) {
    return { frames: [], changedSourceUnits: 0 }
  }

  const changes = createStructuralChangePlan({
    beforeSource,
    afterSource,
    beforeNodes,
    afterNodes
  })
  const {
    beforeUnits,
    afterUnits,
    changedSourceUnits
  } = changes
  if (beforeUnits.length === 0 && afterUnits.length === 0) {
    return {
      frames: [{
        kind: afterSource.length >= beforeSource.length ? 'add' : 'remove',
        source: afterSource,
        focus: {
          kind: 'code',
          preview: '',
          startOffset: 0,
          endOffset: 0
        }
      }],
      changedSourceUnits
    }
  }

  const removedUnits = [...changes.removedUnits]
    .sort((left, right) => right.startOffset - left.startOffset)
  const addedUnits = [...changes.addedUnits]
    .sort((left, right) => left.startOffset - right.startOffset)

  if (removedUnits.length === 0 && addedUnits.length === 0) {
    return {
      frames: [{
        kind: afterSource.length >= beforeSource.length ? 'add' : 'remove',
        source: afterSource,
        focus: createFallbackFocus(afterUnits, afterSource)
      }],
      changedSourceUnits
    }
  }

  const requestedFrameLimit = Math.max(
    1,
    Math.floor(
      maxFrames ??
        (additionStyle === 'typing' ? DEFAULT_TYPING_MAX_FRAMES : DEFAULT_MAX_FRAMES)
    )
  )
  const frameLimit = additionStyle === 'typing'
    ? Math.max(
        1,
        Math.min(
          requestedFrameLimit,
          Math.floor(
            MAX_TYPING_FRAME_SOURCE_UNITS /
              Math.max(1, beforeSource.length, afterSource.length)
          )
        )
      )
    : requestedFrameLimit
  if (frameLimit === 1 && removedUnits.length > 0 && addedUnits.length > 0) {
    const focus = createFallbackFocus(addedUnits, afterSource)
    return {
      frames: [{
        kind: 'add',
        source: afterSource,
        focus,
        ...(additionStyle === 'typing'
          ? { typing: isTypingNodeKind(focus.kind) }
          : {})
      }],
      changedSourceUnits
    }
  }
  const removeFrameCount = additionStyle === 'typing'
    ? resolveTypingRemoveFrameCount({
        removedCount: removedUnits.length,
        addedCount: addedUnits.length,
        frameLimit
      })
    : resolveFrameCount({
        ownCount: removedUnits.length,
        otherCount: addedUnits.length,
        frameLimit
      })
  const addFrameCount = Math.max(
    addedUnits.length > 0 ? 1 : 0,
    frameLimit - removeFrameCount
  )
  const frames: ExternalEditTransitionFrame[] = []
  const removed = new Set<StructuralUnit>()

  for (const batch of createBatches(removedUnits, removeFrameCount)) {
    const focusUnit = batch.at(-1)!
    const previousFocus = {
      kind: focusUnit.node.kind,
      preview: focusUnit.node.preview,
      startOffset: mapOffsetAfterRemovals(focusUnit.startOffset, [...removed]),
      endOffset: mapOffsetAfterRemovals(focusUnit.endOffset, [...removed])
    }
    for (const unit of batch) removed.add(unit)
    const source = removeStructuralUnits(beforeSource, [...removed])
    const collapsedOffset = mapOffsetAfterRemovals(
      focusUnit.startOffset,
      [...removed]
    )
    frames.push({
      kind: 'remove',
      source,
      previousFocus,
      focus: {
        kind: focusUnit.node.kind,
        preview: focusUnit.node.preview,
        startOffset: collapsedOffset,
        endOffset: collapsedOffset
      }
    })
  }

  if (additionStyle === 'typing') {
    frames.push(...createTypingAdditionFrames({
      source: afterSource,
      units: addedUnits,
      frameLimit: addFrameCount
    }))
  } else {
    const included = new Set<StructuralUnit>()
    for (const batch of createBatches(
      addedUnits,
      Math.min(addedUnits.length, addFrameCount)
    )) {
      for (const unit of batch) included.add(unit)
      const omitted = addedUnits.filter((unit) => !included.has(unit))
      const source = removeStructuralUnits(afterSource, omitted)
      const focusUnit = batch.at(-1)!
      frames.push({
        kind: 'add',
        source,
        focus: {
          kind: focusUnit.node.kind,
          preview: focusUnit.node.preview,
          startOffset: mapOffsetAfterRemovals(focusUnit.startOffset, omitted),
          endOffset: mapOffsetAfterRemovals(focusUnit.endOffset, omitted)
        }
      })
    }
  }

  if (frames.length === 0) {
    frames.push({
      kind: 'add',
      source: afterSource,
      focus: createFallbackFocus(afterUnits, afterSource)
    })
  } else if (frames.at(-1)?.source !== afterSource) {
    const lastFrame = frames.at(-1)!
    const focusOffset = Math.min(lastFrame.focus.startOffset, afterSource.length)
    frames[frames.length - 1] = {
      ...lastFrame,
      source: afterSource,
      focus: {
        ...lastFrame.focus,
        startOffset: focusOffset,
        endOffset: focusOffset
      }
    }
  }

  return { frames, changedSourceUnits }
}

export function createDocumentVisualDiffPlan({
  beforeSource,
  afterSource,
  beforeNodes,
  afterNodes
}: {
  beforeSource: string
  afterSource: string
  beforeNodes: readonly DocumentNode[]
  afterNodes: readonly DocumentNode[]
}): DocumentVisualDiffPlan {
  if (beforeSource === afterSource) {
    return {
      beforeRanges: [],
      afterRanges: [],
      changedSourceUnits: 0
    }
  }

  const changes = createStructuralChangePlan({
    beforeSource,
    afterSource,
    beforeNodes,
    afterNodes
  })
  return {
    beforeRanges: changes.removedUnits.map(createStructuralUnitFocus),
    afterRanges: changes.addedUnits.map(createStructuralUnitFocus),
    changedSourceUnits: changes.changedSourceUnits
  }
}

function createStructuralChangePlan({
  beforeSource,
  afterSource,
  beforeNodes,
  afterNodes
}: {
  beforeSource: string
  afterSource: string
  beforeNodes: readonly DocumentNode[]
  afterNodes: readonly DocumentNode[]
}): StructuralChangePlan {
  const beforeUnits = createStructuralUnits(beforeSource, beforeNodes)
  const afterUnits = createStructuralUnits(afterSource, afterNodes)
  const matches = createOrderedUnitMatches(beforeUnits, afterUnits)
  const matchedBefore = new Set(matches.map(([beforeIndex]) => beforeIndex))
  const matchedAfter = new Set(matches.map(([, afterIndex]) => afterIndex))
  const removedUnits = beforeUnits.filter((_, index) => !matchedBefore.has(index))
  const addedUnits = afterUnits.filter((_, index) => !matchedAfter.has(index))

  return {
    beforeUnits,
    afterUnits,
    removedUnits,
    addedUnits,
    changedSourceUnits: Math.max(
      countChangedSourceUnits(beforeSource, afterSource),
      [...removedUnits, ...addedUnits].reduce(
        (total, unit) => total + unit.endOffset - unit.startOffset,
        0
      )
    )
  }
}

function createStructuralUnitFocus(
  unit: StructuralUnit
): ExternalEditTransitionFocus {
  return {
    kind: unit.node.kind,
    preview: unit.node.preview,
    startOffset: unit.startOffset,
    endOffset: unit.endOffset
  }
}

function countChangedSourceUnits(beforeSource: string, afterSource: string): number {
  let prefixLength = 0
  const sharedLength = Math.min(beforeSource.length, afterSource.length)
  while (
    prefixLength < sharedLength &&
    beforeSource[prefixLength] === afterSource[prefixLength]
  ) {
    prefixLength += 1
  }

  let beforeEnd = beforeSource.length
  let afterEnd = afterSource.length
  while (
    beforeEnd > prefixLength &&
    afterEnd > prefixLength &&
    beforeSource[beforeEnd - 1] === afterSource[afterEnd - 1]
  ) {
    beforeEnd -= 1
    afterEnd -= 1
  }
  return beforeEnd - prefixLength + afterEnd - prefixLength
}

function resolveTypingRemoveFrameCount({
  removedCount,
  addedCount,
  frameLimit
}: {
  removedCount: number
  addedCount: number
  frameLimit: number
}): number {
  if (removedCount === 0) return 0
  if (addedCount === 0) return Math.min(removedCount, frameLimit)
  return Math.min(
    removedCount,
    DEFAULT_MAX_FRAMES,
    Math.max(1, Math.floor(frameLimit / 3))
  )
}

interface TypingCheckpoint {
  unitIndex: number
  prefixEnd: number
  typing: boolean
}

function createTypingAdditionFrames({
  source,
  units,
  frameLimit
}: {
  source: string
  units: readonly StructuralUnit[]
  frameLimit: number
}): ExternalEditTransitionFrame[] {
  if (units.length === 0 || frameLimit <= 0) return []
  const checkpoints = createTypingCheckpoints({ source, units, frameLimit })

  return checkpoints.map((checkpoint) => {
    const unit = units[checkpoint.unitIndex]!
    const unitSource = source.slice(unit.startOffset, unit.endOffset)
    const frameSource = createTypingFrameSource({
      source,
      units,
      unitIndex: checkpoint.unitIndex,
      prefixEnd: checkpoint.prefixEnd
    })
    return {
      kind: 'add',
      source: frameSource,
      typing: checkpoint.typing,
      focus: {
        kind: unit.node.kind,
        preview: unit.node.preview,
        startOffset: unit.startOffset,
        endOffset: unit.startOffset + Math.min(checkpoint.prefixEnd, unitSource.length)
      }
    }
  })
}

function createTypingFrameSource({
  source,
  units,
  unitIndex,
  prefixEnd
}: {
  source: string
  units: readonly StructuralUnit[]
  unitIndex: number
  prefixEnd: number
}): string {
  let result = source
  for (let index = units.length - 1; index >= unitIndex; index -= 1) {
    const unit = units[index]!
    const replacement = index === unitIndex
      ? source.slice(unit.startOffset, unit.startOffset + prefixEnd)
      : ''
    result = `${result.slice(0, unit.startOffset)}${replacement}${result.slice(unit.endOffset)}`
  }
  return result
}

function createTypingCheckpoints({
  source,
  units,
  frameLimit
}: {
  source: string
  units: readonly StructuralUnit[]
  frameLimit: number
}): TypingCheckpoint[] {
  if (units.length > frameLimit) {
    return createSampleIndexes(units.length, frameLimit).map((unitIndex) => ({
      unitIndex,
      prefixEnd: units[unitIndex]!.endOffset - units[unitIndex]!.startOffset,
      typing: false
    }))
  }

  const slotsByUnit = new Array<number>(units.length).fill(1)
  const typingUnitIndexes = units.flatMap((unit, index) =>
    isTypingNodeKind(unit.node.kind) ? [index] : []
  )
  let remainingSlots = frameLimit - units.length
  for (
    let index = 0;
    remainingSlots > 0 && typingUnitIndexes.length > 0;
    index += 1, remainingSlots -= 1
  ) {
    const unitIndex = typingUnitIndexes[index % typingUnitIndexes.length]!
    slotsByUnit[unitIndex] = (slotsByUnit[unitIndex] ?? 1) + 1
  }

  return units.flatMap((unit, unitIndex): TypingCheckpoint[] => {
    const unitSource = source.slice(unit.startOffset, unit.endOffset)
    if (!isTypingNodeKind(unit.node.kind)) {
      return [{ unitIndex, prefixEnd: unitSource.length, typing: false }]
    }
    return createCappedGraphemeEndOffsets(
      unitSource,
      slotsByUnit[unitIndex]!
    ).map((prefixEnd) => ({ unitIndex, prefixEnd, typing: true }))
  })
}

function createSampleIndexes(valueCount: number, sampleCount: number): number[] {
  if (sampleCount === 1) return [valueCount - 1]
  const indexes: number[] = []
  for (let index = 0; index < sampleCount; index += 1) {
    indexes.push(
      index === sampleCount - 1
        ? valueCount - 1
        : Math.floor(index * (valueCount - 1) / (sampleCount - 1))
    )
  }
  return indexes
}

function createCappedGraphemeEndOffsets(
  source: string,
  limit: number
): number[] {
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })
  const firstPassOffsets: number[] = []
  let graphemeCount = 0
  for (const { index, segment } of segmenter.segment(source)) {
    graphemeCount += 1
    if (firstPassOffsets.length < limit) {
      firstPassOffsets.push(index + segment.length)
    }
  }
  if (graphemeCount <= limit) return firstPassOffsets

  const targetIndexes = new Set(createSampleIndexes(graphemeCount, limit))
  const offsets: number[] = []
  let graphemeIndex = 0
  for (const { index, segment } of segmenter.segment(source)) {
    if (targetIndexes.has(graphemeIndex)) {
      offsets.push(index + segment.length)
    }
    graphemeIndex += 1
  }
  return offsets
}

function isTypingNodeKind(kind: DocumentNodeKind): boolean {
  return TYPING_NODE_KINDS.has(kind)
}

function createStructuralUnits(
  source: string,
  nodes: readonly DocumentNode[]
): StructuralUnit[] {
  return nodes
    .map((node): StructuralUnit | null => {
      const startOffset = node.range.start.offset
      const endOffset = node.range.end.offset
      if (
        !Number.isInteger(startOffset) ||
        !Number.isInteger(endOffset) ||
        startOffset < 0 ||
        endOffset <= startOffset ||
        endOffset > source.length
      ) {
        return null
      }
      return {
        node,
        startOffset,
        endOffset,
        signature: `${node.kind}\u0000${source.slice(startOffset, endOffset)}`
      }
    })
    .filter((unit): unit is StructuralUnit => unit !== null)
    .sort((left, right) =>
      left.startOffset - right.startOffset ||
      left.endOffset - right.endOffset
    )
    .filter((unit, index, units) =>
      index === 0 || unit.startOffset >= units[index - 1]!.endOffset
    )
}

function createOrderedUnitMatches(
  beforeUnits: readonly StructuralUnit[],
  afterUnits: readonly StructuralUnit[]
): Array<[number, number]> {
  const afterPositions = new Map<string, number[]>()
  afterUnits.forEach((unit, index) => {
    const positions = afterPositions.get(unit.signature) ?? []
    positions.push(index)
    afterPositions.set(unit.signature, positions)
  })

  const matches: Array<[number, number]> = []
  let previousAfterIndex = -1
  for (let beforeIndex = 0; beforeIndex < beforeUnits.length; beforeIndex += 1) {
    const positions = afterPositions.get(beforeUnits[beforeIndex]!.signature)
    if (!positions) continue
    const afterIndex = positions.find((position) => position > previousAfterIndex)
    if (afterIndex === undefined) continue
    matches.push([beforeIndex, afterIndex])
    previousAfterIndex = afterIndex
  }
  return matches
}

function resolveFrameCount({
  ownCount,
  otherCount,
  frameLimit
}: {
  ownCount: number
  otherCount: number
  frameLimit: number
}): number {
  if (ownCount === 0) return 0
  if (otherCount === 0) return Math.min(ownCount, frameLimit)
  const proportional = Math.round(frameLimit * ownCount / (ownCount + otherCount))
  return Math.min(ownCount, Math.max(1, Math.min(frameLimit - 1, proportional)))
}

function createBatches<T>(values: readonly T[], batchCount: number): T[][] {
  if (values.length === 0 || batchCount === 0) return []
  const batches: T[][] = []
  for (let batchIndex = 0; batchIndex < batchCount; batchIndex += 1) {
    const start = Math.floor(batchIndex * values.length / batchCount)
    const end = Math.floor((batchIndex + 1) * values.length / batchCount)
    batches.push(values.slice(start, end))
  }
  return batches
}

function removeStructuralUnits(
  source: string,
  units: readonly StructuralUnit[]
): string {
  let result = source
  for (const unit of [...units].sort((left, right) => right.startOffset - left.startOffset)) {
    result = `${result.slice(0, unit.startOffset)}${result.slice(unit.endOffset)}`
  }
  return result
}

function mapOffsetAfterRemovals(
  offset: number,
  removedUnits: readonly StructuralUnit[]
): number {
  let removedLength = 0
  for (const unit of removedUnits) {
    if (unit.endOffset <= offset) {
      removedLength += unit.endOffset - unit.startOffset
    } else if (unit.startOffset < offset) {
      removedLength += offset - unit.startOffset
    }
  }
  return Math.max(0, offset - removedLength)
}

function createFallbackFocus(
  units: readonly StructuralUnit[],
  source: string
): ExternalEditTransitionFocus {
  const unit = units[0]
  return unit
    ? {
        kind: unit.node.kind,
        preview: unit.node.preview,
        startOffset: unit.startOffset,
        endOffset: unit.endOffset
      }
    : {
        kind: 'code',
        preview: '',
        startOffset: Math.min(source.length, 0),
        endOffset: Math.min(source.length, 0)
      }
}
