import { expect, test } from 'vitest'
import { createExternalEditTransitionPlan, type DocumentNode } from './index'

function nodes(source: string): DocumentNode[] {
  const start = source.indexOf('[') + 1, end = source.lastIndexOf(']')
  const position = (offset: number) => ({ path: '/main.typ', offset, line: 0, column: offset })
  const base = { id: 'text', sourceRevision: 0, moveScope: 'body', kind: 'paragraph' as const, preview: '',
    range: { filePath: '/main.typ', start: position(start), end: position(end) },
    movable: true, duplicable: true, insertableBelow: true, children: [] }
  return [{ ...base, id: 'call', kind: 'code', range: { ...base.range, start: position(0), end: position(source.length) }, children: [base] }]
}
function plan(beforeSource: string, afterSource: string, maxFrames = 48) {
  return createExternalEditTransitionPlan({ beforeSource, afterSource, beforeNodes: nodes(beforeSource), afterNodes: nodes(afterSource),
    additionStyle: 'typing', maxFrames })
}

test('replaces only changed graphemes and preserves unchanged inline markup and wrappers', () => {
  const before = '#card[Keep _emphasis_ 😀e\u0301. End.]', after = '#card[Keep _emphasis_ 😃e\u0300! End.]'
  const result = plan(before, after)
  expect(result.frames.map((frame) => frame.source)).toEqual([
    '#card[Keep _emphasis_  End.]', '#card[Keep _emphasis_ 😃 End.]',
    '#card[Keep _emphasis_ 😃e\u0300 End.]', after
  ])
  expect(result.frames[0]?.previousFocus?.endOffset).toBe(before.indexOf(' End.'))
  expect(result.changedSourceUnits).toBe(10)
})

test('deletion retains the rest of the text; a one-frame cap produces the exact final snapshot', () => {
  expect(plan('#box[Start obsolete end]', '#box[Start end]').frames.map((frame) => frame.source)).toEqual(['#box[Start end]'])
  expect(plan('#box[Old]', '#box[New]', 1).frames.map((frame) => frame.source)).toEqual(['#box[New]'])
})

test('a wrapper change cannot be presented as an isolated text edit', () => {
  const result = plan('#old[Text]', '#new[Text!]')
  expect(result.frames.some((frame) => frame.typing)).toBe(false)
  expect(result.frames.at(-1)?.source).toBe('#new[Text!]')
})

test('bounds snapshots by the existing source-memory budget', () => {
  const padding = ' '.repeat(250_000)
  const result = plan(`${padding}#card[Keep]`, `${padding}#card[Keep growing text]`)
  expect(result.frames.length).toBeLessThanOrEqual(7)
  expect(result.frames.at(-1)?.source).toBe(`${padding}#card[Keep growing text]`)
})

function paragraphs(source: string): DocumentNode[] {
  let offset = 0
  return source.split('\n\n').map((text) => {
    const position = (at: number) => ({ path: '/main.typ', offset: at, line: 0, column: at })
    const start = offset
    offset += text.length + 2
    return { id: String(start), sourceRevision: 0, moveScope: 'root', kind: 'paragraph', preview: text,
      range: { filePath: '/main.typ', start: position(start), end: position(start + text.length) },
      movable: true, duplicable: true, insertableBelow: true, children: [] }
  })
}
function multiPlan(beforeSource: string, afterSource: string, maxFrames = 48) {
  return createExternalEditTransitionPlan({ beforeSource, afterSource, beforeNodes: paragraphs(beforeSource), afterNodes: paragraphs(afterSource),
    additionStyle: 'typing', maxFrames })
}

test('plays separate paragraphs in order and rebases the second focus after the first grows', () => {
  const before = 'Start A.\n\nLater B.', after = 'Start 😀😀.\n\nLater 短.'
  const result = multiPlan(before, after)
  expect(result.frames.map((frame) => frame.source)).toEqual([
    'Start .\n\nLater B.', 'Start 😀.\n\nLater B.', 'Start 😀😀.\n\nLater B.',
    'Start 😀😀.\n\nLater .', after
  ])
  expect(result.frames[3]?.previousFocus).toMatchObject({ startOffset: after.indexOf('短'), endOffset: after.indexOf('短') + 1 })
  expect(result.frames[4]?.focus).toMatchObject({ startOffset: after.indexOf('短'), endOffset: after.indexOf('短') + 1 })
})

test('one shared frame budget completes every paragraph and keeps the exact final source', () => {
  const before = 'First old.\n\nSecond old.\n\nThird old.'
  const after = 'First replacement.\n\nSecond replacement.\n\nThird replacement.'
  const result = multiPlan(before, after, 3)
  expect(result.frames.map((frame) => frame.source)).toEqual([
    'First replacement.\n\nSecond old.\n\nThird old.',
    'First replacement.\n\nSecond replacement.\n\nThird old.', after
  ])
})

test('removal in an earlier paragraph shifts later ranges backwards without losing text', () => {
  const before = 'Start obsolete end.\n\nLater B.', after = 'Start end.\n\nLater C.'
  const result = multiPlan(before, after)
  expect(result.frames[0]?.source).toBe('Start end.\n\nLater B.')
  expect(result.frames[1]?.focus.startOffset).toBe(after.indexOf('C'))
  expect(result.frames.at(-1)?.source).toBe(after)
})

test('budgets the larger hybrid snapshot when an early paragraph grows before a later one shrinks', () => {
  const unchanged = 'x'.repeat(218_000)
  const before = `${unchanged}\n\nA\n\n${'y'.repeat(4000)}`
  const after = `${unchanged}\n\n${'z'.repeat(4000)}\n\nB`
  const result = multiPlan(before, after)
  expect(result.frames.some((frame) => frame.typing)).toBe(true)
  expect(result.frames.length).toBeLessThanOrEqual(8)
  expect(result.frames.reduce((sum, frame) => sum + frame.source.length, 0)).toBeLessThanOrEqual(2_000_000)
  expect(result.frames.at(-1)?.source).toBe(after)
})
