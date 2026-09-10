import type { DocumentNode } from './index'
import type { ExternalEditTransitionFrame, ExternalEditTransitionPlan } from './external-edit-transition'

const TEXT_KINDS = new Set(['paragraph', 'heading', 'bulletItem', 'numberedItem', 'termItem'])
const MAX_SEGMENTED_TEXT_UNITS = 32_768

/** Refine a single provider-confirmed text edit; never interpret Typst syntax here. */
export function createTextEditTransitionPlan({ beforeSource, afterSource, beforeNodes, afterNodes, frameLimit }: {
  beforeSource: string
  afterSource: string
  beforeNodes: readonly DocumentNode[]
  afterNodes: readonly DocumentNode[]
  frameLimit: number
}): ExternalEditTransitionPlan | null {
  let start = 0, beforeEnd = beforeSource.length, afterEnd = afterSource.length
  while (start < beforeEnd && start < afterEnd && beforeSource[start] === afterSource[start]) start++
  while (beforeEnd > start && afterEnd > start && beforeSource[beforeEnd - 1] === afterSource[afterEnd - 1]) {
    beforeEnd--; afterEnd--
  }
  const before = textOwner(beforeNodes, start, beforeEnd), after = textOwner(afterNodes, start, afterEnd)
  if (!before || !after || before.kind !== after.kind) return null
  const beforeStart = before.range.start.offset, afterStart = after.range.start.offset
  if (beforeStart !== afterStart || beforeSource.slice(0, beforeStart) !== afterSource.slice(0, afterStart) ||
    beforeSource.slice(before.range.end.offset) !== afterSource.slice(after.range.end.offset)) return null
  const oldText = beforeSource.slice(beforeStart, before.range.end.offset)
  const newText = afterSource.slice(afterStart, after.range.end.offset)
  if (oldText.length + newText.length > MAX_SEGMENTED_TEXT_UNITS) return null

  // Compare whole graphemes so a shared surrogate or combining prefix is never split.
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })
  const oldParts = [...segmenter.segment(oldText)], newParts = [...segmenter.segment(newText)]
  let prefix = 0, oldTail = oldParts.length, newTail = newParts.length
  while (prefix < oldTail && prefix < newTail && oldParts[prefix]!.segment === newParts[prefix]!.segment) prefix++
  while (oldTail > prefix && newTail > prefix && oldParts[oldTail - 1]!.segment === newParts[newTail - 1]!.segment) {
    oldTail--; newTail--
  }
  start = afterStart + (newParts[prefix]?.index ?? newText.length)
  beforeEnd = beforeStart + (oldParts[oldTail]?.index ?? oldText.length)
  afterEnd = afterStart + (newParts[newTail]?.index ?? newText.length)
  const changedSourceUnits = beforeEnd - start + afterEnd - start
  if (!changedSourceUnits) return null
  const focus = (endOffset: number) => ({ kind: after.kind, preview: after.preview, startOffset: start, endOffset })
  const frames: ExternalEditTransitionFrame[] = []
  if (frameLimit <= 1) return { changedSourceUnits, frames: [{ kind: 'add', source: afterSource, focus: focus(afterEnd) }] }
  if (beforeEnd > start) frames.push({ kind: 'remove', source: afterSource.slice(0, start) + afterSource.slice(afterEnd),
    previousFocus: focus(beforeEnd), focus: focus(start), typing: true })
  const count = newTail - prefix, slots = Math.min(count, frameLimit - frames.length)
  for (let step = 1; step <= slots; step++) {
    const part = newParts[prefix + Math.ceil(step * count / slots) - 1]!
    const end = afterStart + part.index + part.segment.length
    frames.push({ kind: 'add', source: afterSource.slice(0, end) + afterSource.slice(afterEnd), focus: focus(end), typing: true })
  }
  return { changedSourceUnits, frames }
}

function textOwner(nodes: readonly DocumentNode[], start: number, end: number): DocumentNode | undefined {
  for (const node of nodes) {
    if (node.range.start.offset > start || node.range.end.offset < end) continue
    if (node.children.length) {
      const child = textOwner(node.children, start, end)
      if (child) return child
    } else if (TEXT_KINDS.has(node.kind)) return node
  }
}
