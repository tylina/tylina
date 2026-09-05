import { describe, expect, test } from 'vitest'

import {
  createInsertMenuEdit,
  type InsertMenuEdit
} from '../../../../../packages/editor/src/editor/insert-menu'

describe('Insert menu source edits', () => {
  test.each([
    ['strong-emphasis', '*strong*', 'strong'],
    ['emphasis', '_emphasis_', 'emphasis'],
    ['raw-text', '`text`', 'text'],
    ['inline-math', '$x$', 'x'],
    ['block-math', '$ x $', 'x'],
    ['link', '#link("https://")[text]', 'https://'],
    ['label', '<label>', 'label'],
    ['reference', '@label', 'label'],
    ['table', '#table(\n  columns: 2,\n  [Cell], [Cell],\n)', 'Cell'],
    ['quote', '#quote(block: true)[\nQuote\n]', 'Quote'],
    ['footnote', '#footnote[Note]', 'Note'],
    ['outline', '#outline()', ''],
    ['page-break', '#pagebreak()\n', '']
  ] as const)('creates an empty-document %s insertion template', (command, expected, selected) => {
    const edit = createInsertMenuEdit({ command, source: '', start: 0, end: 0 })
    const result = applyEdit('', edit)

    expect(result.source).toBe(expected)
    expect(result.selected).toBe(selected)
  })

  test.each([
    ['strong-emphasis', '*Selected*'],
    ['emphasis', '_Selected_'],
    ['raw-text', '`Selected`'],
    ['inline-math', '$Selected$']
  ] as const)('wraps a selected source range as %s', (command, expected) => {
    const source = 'BeforeSelectedAfter'
    const start = 'Before'.length
    const end = 'BeforeSelected'.length
    const result = applyEdit(source, createInsertMenuEdit({ command, source, start, end }))

    expect(result.source).toBe(`Before${expected}After`)
    expect(result.selected).toBe(expected)
  })

  test.each([
    ['bullet-list', '- one\n- two'],
    ['numbered-list', '+ one\n+ two'],
    ['term-list', '/ one: description\n/ two: description']
  ] as const)('turns every selected line into a %s item', (command, expected) => {
    const source = 'one\ntwo'
    const result = applyEdit(source, createInsertMenuEdit({
      command,
      source,
      start: 0,
      end: source.length
    }))

    expect(result.source).toBe(expected)
    expect(result.selected).toBe(expected)
  })

  test('keeps selected link text and selects the URL for immediate replacement', () => {
    const source = 'label'
    const result = applyEdit(source, createInsertMenuEdit({
      command: 'link',
      source,
      start: 0,
      end: source.length
    }))

    expect(result.source).toBe('#link("https://")[label]')
    expect(result.selected).toBe('https://')
  })

  test('preserves a selected range when inserting a page break', () => {
    const source = 'BeforeSelectedAfter'
    const start = 'Before'.length
    const end = 'BeforeSelected'.length
    const result = applyEdit(source, createInsertMenuEdit({
      command: 'page-break',
      source,
      start,
      end
    }))

    expect(result).toEqual({
      source: 'Before\nSelected#pagebreak()\n\nAfter',
      selected: ''
    })
  })

  test.each([
    ['paragraph-break', 'first\n\nsecond'],
    ['line-break', 'first\\\nsecond']
  ] as const)('inserts a %s at the exact source selection', (command, expected) => {
    const source = 'firstsecond'
    const result = applyEdit(source, createInsertMenuEdit({
      command,
      source,
      start: 'first'.length,
      end: 'first'.length
    }))

    expect(result).toEqual({ source: expected, selected: '' })
  })

  test('places block structures on source lines without discarding selected text', () => {
    const source = 'BeforeTitleAfter'
    const start = 'Before'.length
    const end = 'BeforeTitle'.length
    const result = applyEdit(source, createInsertMenuEdit({
      command: 'heading-2',
      source,
      start,
      end
    }))

    expect(result.source).toBe('Before\n== Title\nAfter')
    expect(result.selected).toBe('== Title')
  })
})

function applyEdit(source: string, edit: InsertMenuEdit): { source: string; selected: string } {
  const nextSource = source.slice(0, edit.start) + edit.replacement + source.slice(edit.end)
  return {
    source: nextSource,
    selected: nextSource.slice(edit.selectionStart, edit.selectionEnd)
  }
}
