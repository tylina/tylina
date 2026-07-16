import { describe, expect, test } from 'vitest'

import {
  createQuickInsertItems,
  filterQuickInsertItems
} from '../../../src/renderer/src/quick-insert/model'

describe('quick insert model', () => {
  test('exposes source commands and the existing visual tools without duplicate edit logic', () => {
    const items = createQuickInsertItems('en')

    expect(items.find((item) => item.id === 'heading-1')?.action).toEqual({
      kind: 'markup',
      command: 'heading-1'
    })
    expect(items.find((item) => item.id === 'visual-table')?.action).toEqual({
      kind: 'tool',
      tool: 'table'
    })
    expect(items.find((item) => item.id === 'symbols')?.action).toEqual({ kind: 'symbols' })
  })

  test('searches localized labels and aliases using all entered terms', () => {
    const items = createQuickInsertItems('en')

    expect(filterQuickInsertItems(items, '三线 表格').map((item) => item.id))
      .toEqual(['visual-table'])
    expect(filterQuickInsertItems(items, 'visual formula').map((item) => item.id))
      .toContain('visual-formula')
    expect(filterQuickInsertItems(items, 'no-such-item')).toEqual([])
  })
})
