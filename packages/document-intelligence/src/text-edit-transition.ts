import type { DocumentNode } from './index'
import type { ExternalEditTransitionFrame, ExternalEditTransitionPlan } from './external-edit-transition'

const TEXT_KINDS = new Set(['paragraph', 'heading', 'bulletItem', 'numberedItem', 'termItem'])
const MAX_SEGMENTED_TEXT_UNITS = 32_768

type TextPair = { before: DocumentNode; after: DocumentNode }
type TextChange = {
  node: DocumentNode
  beforeStart: number
  beforeEnd: number
  afterStart: number
  afterEnd: number
  ends: number[]
}

/** Refine text leaves in matching provider trees; all intervening source must stay identical. */
export function createTextEditTransitionPlan({ beforeSource, afterSource, beforeNodes, afterNodes, frameLimit, sourceUnitBudget }: {
  beforeSource: string
  afterSource: string
  beforeNodes: readonly DocumentNode[]
  afterNodes: readonly DocumentNode[]
  frameLimit: number
  sourceUnitBudget: number
}): ExternalEditTransitionPlan | null {
  const pairs: TextPair[] = []
  if (!pairTextLeaves(beforeNodes, afterNodes, pairs)) return null
  let beforeOffset = 0, afterOffset = 0, segmentedUnits = 0
  const changes: TextChange[] = []
  for (const { before, after } of pairs) {
    const oldStart = before.range.start.offset, oldEnd = before.range.end.offset
    const newStart = after.range.start.offset, newEnd = after.range.end.offset
    // Check source boundaries, not snapshot-local node IDs or visible text.
    if (oldStart < beforeOffset || newStart < afterOffset || oldEnd < oldStart || newEnd < newStart ||
      oldEnd > beforeSource.length || newEnd > afterSource.length ||
      beforeSource.slice(beforeOffset, oldStart) !== afterSource.slice(afterOffset, newStart)) return null
    const oldText = beforeSource.slice(oldStart, oldEnd), newText = afterSource.slice(newStart, newEnd)
    if (oldText !== newText) {
      segmentedUnits += oldText.length + newText.length
      if (segmentedUnits > MAX_SEGMENTED_TEXT_UNITS) return null
      changes.push(textChange(before, after, oldText, newText))
    }
    beforeOffset = oldEnd; afterOffset = newEnd
  }
  if (!changes.length || beforeSource.slice(beforeOffset) !== afterSource.slice(afterOffset)) return null

  // Earlier growth and later shrinkage can make a hybrid preview larger than either endpoint.
  let length = beforeSource.length, peakLength = Math.max(length, afterSource.length)
  for (const change of changes) {
    length += change.afterEnd - change.afterStart - (change.beforeEnd - change.beforeStart)
    peakLength = Math.max(peakLength, length)
  }
  const limit = Math.max(1, Math.min(frameLimit, Math.floor(sourceUnitBudget / Math.max(1, peakLength))))
  if (changes.length > limit) return null
  const capacity = changes.map((change) => change.ends.length + Number(change.beforeEnd > change.beforeStart))
  const slots = changes.map(() => 1)
  let remaining = limit - changes.length
  while (remaining > 0) {
    let allocated = false
    for (let index = 0; index < changes.length && remaining > 0; index++) {
      if (slots[index]! >= capacity[index]!) continue
      slots[index]!++; remaining--; allocated = true
    }
    if (!allocated) break
  }

  const frames: ExternalEditTransitionFrame[] = []
  let current = beforeSource, shift = 0
  for (let index = 0; index < changes.length; index++) {
    const change = changes[index]!, start = change.beforeStart + shift
    const oldEnd = change.beforeEnd + shift
    if (start !== change.afterStart) return null
    const prefix = current.slice(0, start), suffix = current.slice(oldEnd)
    const focus = (endOffset: number) => ({ kind: change.node.kind, preview: change.node.preview, startOffset: start, endOffset })
    const previousFocus = focus(oldEnd)
    const finalSource = prefix + afterSource.slice(change.afterStart, change.afterEnd) + suffix
    if (slots[index] === 1) {
      const removing = change.afterEnd === change.afterStart
      frames.push({ kind: removing ? 'remove' : 'add', source: finalSource, focus: focus(change.afterEnd),
        ...(removing ? { previousFocus } : {}), typingGroup: index })
    } else {
      let additions = slots[index]!
      if (oldEnd > start) {
        frames.push({ kind: 'remove', source: prefix + suffix, previousFocus, focus: focus(start), typing: true, typingGroup: index })
        additions--
      }
      for (let step = 1; step <= additions; step++) {
        const end = change.ends[Math.ceil(step * change.ends.length / additions) - 1]!
        frames.push({ kind: 'add', source: prefix + afterSource.slice(change.afterStart, end) + suffix,
          focus: focus(end), typing: true, typingGroup: index })
      }
    }
    current = finalSource
    shift += change.afterEnd - change.afterStart - (change.beforeEnd - change.beforeStart)
  }
  if (current !== afterSource) return null
  return { frames, changedSourceUnits: changes.reduce((sum, change) =>
    sum + change.beforeEnd - change.beforeStart + change.afterEnd - change.afterStart, 0) }
}

function pairTextLeaves(before: readonly DocumentNode[], after: readonly DocumentNode[], pairs: TextPair[]): boolean {
  if (before.length !== after.length) return false
  for (let index = 0; index < before.length; index++) {
    const oldNode = before[index]!, newNode = after[index]!
    if (oldNode.kind !== newNode.kind || oldNode.children.length !== newNode.children.length) return false
    if (oldNode.children.length) {
      if (!pairTextLeaves(oldNode.children, newNode.children, pairs)) return false
    } else if (TEXT_KINDS.has(oldNode.kind)) pairs.push({ before: oldNode, after: newNode })
  }
  return true
}

function textChange(before: DocumentNode, after: DocumentNode, oldText: string, newText: string): TextChange {
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })
  const oldParts = [...segmenter.segment(oldText)], newParts = [...segmenter.segment(newText)]
  let prefix = 0, oldTail = oldParts.length, newTail = newParts.length
  while (prefix < oldTail && prefix < newTail && oldParts[prefix]!.segment === newParts[prefix]!.segment) prefix++
  while (oldTail > prefix && newTail > prefix && oldParts[oldTail - 1]!.segment === newParts[newTail - 1]!.segment) {
    oldTail--; newTail--
  }
  return {
    node: after,
    beforeStart: before.range.start.offset + (oldParts[prefix]?.index ?? oldText.length),
    beforeEnd: before.range.start.offset + (oldParts[oldTail]?.index ?? oldText.length),
    afterStart: after.range.start.offset + (newParts[prefix]?.index ?? newText.length),
    afterEnd: after.range.start.offset + (newParts[newTail]?.index ?? newText.length),
    ends: newParts.slice(prefix, newTail).map((part) => after.range.start.offset + part.index + part.segment.length)
  }
}
