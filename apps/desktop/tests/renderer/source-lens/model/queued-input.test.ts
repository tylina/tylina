import { expect, test } from 'vitest'

import {
  insertQueuedSourceLensDraftText,
  type SourceLensDraft
} from '../../../../../../packages/editor/src/source-lens/model'

test('seeds queued trigger input as undoable Lens-local history', () => {
  const draft: SourceLensDraft = {
    range: sourceRange(7, 11),
    ownerRange: sourceRange(9, 9),
    value: '`ab`',
    originalValue: '`ab`',
    anchorBoxes: [],
    sourceRevision: 3,
    initialSelection: { start: 2, end: 2 },
    triggerKind: 'inline-raw'
  }

  const first = insertQueuedSourceLensDraftText(draft, '`')
  const second = insertQueuedSourceLensDraftText(first, 'x')

  expect(second).toMatchObject({
    value: '`a`xb`',
    initialSelection: { start: 4, end: 4 },
    initialHistoryValue: '`ab`',
    initialHistorySelection: { start: 2, end: 2 }
  })
})

function sourceRange(start: number, end: number) {
  return {
    filePath: '/untitled/main.typ',
    start: {
      path: '/untitled/main.typ',
      offset: start,
      line: 0,
      column: start
    },
    end: {
      path: '/untitled/main.typ',
      offset: end,
      line: 0,
      column: end
    }
  }
}
