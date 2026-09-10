import type { DocumentNode, DocumentNodeKind } from './index'
import { createTextEditTransitionPlan } from './text-edit-transition'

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
  /** Adjacent checkpoints for one independent text edit. */
  typingGroup?: number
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

interface SourceOffsetRange {
  startOffset: number
  endOffset: number
}

interface SourceLine extends SourceOffsetRange {
  text: string
}

interface StructuralUnit {
  node: DocumentNode
  startOffset: number
  endOffset: number
  signature: string
  focus?: SourceOffsetRange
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

  const changedLines = createChangedLineRanges(beforeSource, afterSource)
  const withChangedFocus = (units: StructuralUnit[], ranges: SourceOffsetRange[]) => units.map((unit) => ({
    ...unit,
    focus: unit.node.children.length > 0
      ? refineStructuralUnitFocuses([unit], ranges, [])[0] ?? createStructuralUnitFocus(unit)
      : createStructuralUnitFocus(unit)
  }))
  const removedUnits = withChangedFocus(changes.removedUnits, changedLines.beforeRanges)
    .sort((left, right) => right.startOffset - left.startOffset)
  const addedUnits = withChangedFocus(changes.addedUnits, changedLines.afterRanges)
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
  if (additionStyle === 'typing') {
    const textPlan = createTextEditTransitionPlan({ beforeSource, afterSource, beforeNodes, afterNodes, frameLimit,
      sourceUnitBudget: MAX_TYPING_FRAME_SOURCE_UNITS })
    if (textPlan) return textPlan
  }
  if (frameLimit === 1 && removedUnits.length > 0 && addedUnits.length > 0) {
    const focus = createFallbackFocus(addedUnits, afterSource)
    return {
      frames: [{
        kind: 'add',
        source: afterSource,
        focus,
        ...(additionStyle === 'typing'
          ? { typing: canTypeUnit(addedUnits[0]!) }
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
    const unitFocus = createStructuralUnitFocus(focusUnit)
    const previousFocus = {
      kind: focusUnit.node.kind,
      preview: focusUnit.node.preview,
      startOffset: mapOffsetAfterRemovals(unitFocus.startOffset, [...removed]),
      endOffset: mapOffsetAfterRemovals(unitFocus.endOffset, [...removed])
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
      const unitFocus = createStructuralUnitFocus(focusUnit)
      frames.push({
        kind: 'add',
        source,
        focus: {
          kind: focusUnit.node.kind,
          preview: focusUnit.node.preview,
          startOffset: mapOffsetAfterRemovals(unitFocus.startOffset, omitted),
          endOffset: mapOffsetAfterRemovals(unitFocus.endOffset, omitted)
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
  const changedLineRanges = createChangedLineRanges(beforeSource, afterSource)
  return {
    beforeRanges: refineStructuralUnitFocuses(
      changes.removedUnits,
      changedLineRanges.beforeRanges,
      changes.addedUnits
    ),
    afterRanges: refineStructuralUnitFocuses(
      changes.addedUnits,
      changedLineRanges.afterRanges,
      changes.removedUnits
    ),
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
    startOffset: unit.focus?.startOffset ?? unit.startOffset,
    endOffset: unit.focus?.endOffset ?? unit.endOffset
  }
}

function refineStructuralUnitFocuses(
  units: readonly StructuralUnit[],
  changedRanges: readonly SourceOffsetRange[],
  counterpartUnits: readonly StructuralUnit[]
): ExternalEditTransitionFocus[] {
  const counterpartSignatures = new Set(
    counterpartUnits.map((unit) => unit.signature)
  )
  return units.flatMap((unit) => {
    const ranges = changedRanges.flatMap(
      (range): ExternalEditTransitionFocus[] => {
        const startOffset = Math.max(unit.startOffset, range.startOffset)
        const endOffset = Math.min(unit.endOffset, range.endOffset)
        return endOffset > startOffset
          ? [{
              kind: unit.node.kind,
              preview: unit.node.preview,
              startOffset,
              endOffset
            }]
          : []
      }
    )
    return ranges.length > 0 || !counterpartSignatures.has(unit.signature)
      ? ranges
      : [createStructuralUnitFocus(unit)]
  })
}

function createChangedLineRanges(
  beforeSource: string,
  afterSource: string
): {
  beforeRanges: SourceOffsetRange[]
  afterRanges: SourceOffsetRange[]
} {
  const beforeLines = createSourceLines(beforeSource)
  const afterLines = createSourceLines(afterSource)
  const matches = createOrderedSourceLineMatches(beforeLines, afterLines)
  const beforeRanges: SourceOffsetRange[] = []
  const afterRanges: SourceOffsetRange[] = []
  let previousBeforeIndex = -1
  let previousAfterIndex = -1

  for (const [beforeIndex, afterIndex] of [
    ...matches,
    [beforeLines.length, afterLines.length] as const
  ]) {
    appendSourceLineRange(
      beforeRanges,
      beforeLines,
      previousBeforeIndex + 1,
      beforeIndex
    )
    appendSourceLineRange(
      afterRanges,
      afterLines,
      previousAfterIndex + 1,
      afterIndex
    )
    previousBeforeIndex = beforeIndex
    previousAfterIndex = afterIndex
  }
  return { beforeRanges, afterRanges }
}

function createSourceLines(source: string): SourceLine[] {
  const lines: SourceLine[] = []
  let startOffset = 0
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] !== '\n') continue
    lines.push({
      text: source.slice(startOffset, index),
      startOffset,
      endOffset: index + 1
    })
    startOffset = index + 1
  }
  if (startOffset < source.length) {
    lines.push({
      text: source.slice(startOffset),
      startOffset,
      endOffset: source.length
    })
  }
  return lines
}

function createOrderedSourceLineMatches(
  beforeLines: readonly SourceLine[],
  afterLines: readonly SourceLine[]
): Array<readonly [number, number]> {
  const matches: Array<readonly [number, number]> = []

  const matchRegion = (
    initialBeforeStart: number,
    initialBeforeEnd: number,
    initialAfterStart: number,
    initialAfterEnd: number
  ): void => {
    let beforeStart = initialBeforeStart
    let afterStart = initialAfterStart
    let beforeEnd = initialBeforeEnd
    let afterEnd = initialAfterEnd

    while (
      beforeStart < beforeEnd &&
      afterStart < afterEnd &&
      beforeLines[beforeStart]!.text === afterLines[afterStart]!.text
    ) {
      matches.push([beforeStart, afterStart])
      beforeStart += 1
      afterStart += 1
    }

    const suffixMatches: Array<readonly [number, number]> = []
    while (
      beforeStart < beforeEnd &&
      afterStart < afterEnd &&
      beforeLines[beforeEnd - 1]!.text === afterLines[afterEnd - 1]!.text
    ) {
      beforeEnd -= 1
      afterEnd -= 1
      suffixMatches.push([beforeEnd, afterEnd])
    }

    const anchors = createOrderedUniqueLineAnchors({
      beforeLines,
      afterLines,
      beforeStart,
      beforeEnd,
      afterStart,
      afterEnd
    })
    let previousBeforeIndex = beforeStart
    let previousAfterIndex = afterStart
    for (const [beforeIndex, afterIndex] of anchors) {
      matchRegion(
        previousBeforeIndex,
        beforeIndex,
        previousAfterIndex,
        afterIndex
      )
      matches.push([beforeIndex, afterIndex])
      previousBeforeIndex = beforeIndex + 1
      previousAfterIndex = afterIndex + 1
    }
    if (anchors.length > 0) {
      matchRegion(
        previousBeforeIndex,
        beforeEnd,
        previousAfterIndex,
        afterEnd
      )
    }
    matches.push(...suffixMatches.reverse())
  }

  matchRegion(0, beforeLines.length, 0, afterLines.length)
  return matches
}

function createOrderedUniqueLineAnchors(
  {
    beforeLines,
    afterLines,
    beforeStart,
    beforeEnd,
    afterStart,
    afterEnd
  }: {
    beforeLines: readonly SourceLine[]
    afterLines: readonly SourceLine[]
    beforeStart: number
    beforeEnd: number
    afterStart: number
    afterEnd: number
  }
): Array<readonly [number, number]> {
  const beforePositions = collectSourceLinePositions(
    beforeLines,
    beforeStart,
    beforeEnd
  )
  const afterPositions = collectSourceLinePositions(
    afterLines,
    afterStart,
    afterEnd
  )
  const candidates: Array<{ beforeIndex: number; afterIndex: number }> = []
  for (let beforeIndex = beforeStart; beforeIndex < beforeEnd; beforeIndex += 1) {
    const line = beforeLines[beforeIndex]!
    const beforeMatches = beforePositions.get(line.text)
    const afterMatches = afterPositions.get(line.text)
    if (beforeMatches?.length === 1 && afterMatches?.length === 1) {
      candidates.push({ beforeIndex, afterIndex: afterMatches[0]! })
    }
  }
  if (candidates.length === 0) return []

  const predecessors = new Array<number>(candidates.length).fill(-1)
  const tails: number[] = []
  candidates.forEach((candidate, candidateIndex) => {
    let low = 0
    let high = tails.length
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      const tail = candidates[tails[middle]!]!
      if (tail.afterIndex < candidate.afterIndex) low = middle + 1
      else high = middle
    }
    if (low > 0) predecessors[candidateIndex] = tails[low - 1]!
    tails[low] = candidateIndex
  })

  const ordered: Array<readonly [number, number]> = []
  let candidateIndex = tails.at(-1) ?? -1
  while (candidateIndex >= 0) {
    const candidate = candidates[candidateIndex]!
    ordered.push([candidate.beforeIndex, candidate.afterIndex])
    candidateIndex = predecessors[candidateIndex]!
  }
  return ordered.reverse()
}

function collectSourceLinePositions(
  lines: readonly SourceLine[],
  startIndex: number,
  endIndex: number
): Map<string, number[]> {
  const positions = new Map<string, number[]>()
  for (let index = startIndex; index < endIndex; index += 1) {
    const line = lines[index]!
    const matches = positions.get(line.text) ?? []
    matches.push(index)
    positions.set(line.text, matches)
  }
  return positions
}

function appendSourceLineRange(
  target: SourceOffsetRange[],
  lines: readonly SourceLine[],
  startIndex: number,
  endIndex: number
): void {
  if (endIndex <= startIndex) return
  const first = lines[startIndex]
  const last = lines[endIndex - 1]
  if (!first || !last) return
  target.push({
    startOffset: first.startOffset,
    endOffset: last.endOffset
  })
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
        startOffset: unit.focus?.startOffset ?? unit.startOffset,
        endOffset: Math.min(unit.focus?.endOffset ?? unit.endOffset, unit.startOffset + checkpoint.prefixEnd)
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
    canTypeUnit(unit) ? [index] : []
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
    if (!canTypeUnit(unit)) {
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

function canTypeUnit(unit: StructuralUnit): boolean {
  // A provider paragraph can contain several code/content calls. Cutting its source
  // at a grapheme boundary would split Typst expressions and animate unrelated pages.
  return TYPING_NODE_KINDS.has(unit.node.kind) && unit.node.children.length === 0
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
    ? createStructuralUnitFocus(unit)
    : {
        kind: 'code',
        preview: '',
        startOffset: Math.min(source.length, 0),
        endOffset: Math.min(source.length, 0)
      }
}
