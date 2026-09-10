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
