// Inputs are Monaco-compatible UTF-16 offsets in the synthetic plain-text draft.
export function sourceEditRange(before, after) {
  if (before === after) return null
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let end = before.length, afterEnd = after.length
  while (end > start && afterEnd > start && before[end - 1] === after[afterEnd - 1]) {
    end--; afterEnd--
  }
  return { start, end, text: after.slice(start, afterEnd) }
}
