import { describe, expect, test } from 'vitest'

import {
  normalizeFormatInlineCommand,
  normalizeInsertMarkupCommand
} from '../../src/shared/editor-commands'

describe('editor command validation', () => {
  test('accepts only declared inline format commands at the preload boundary', () => {
    expect(normalizeFormatInlineCommand('strong-emphasis')).toBe('strong-emphasis')
    expect(normalizeFormatInlineCommand('underline')).toBe('underline')
    expect(normalizeFormatInlineCommand('table')).toBeNull()
    expect(normalizeFormatInlineCommand({ command: 'emphasis' })).toBeNull()
  })

  test('keeps underline available to the shared exact source insertion planner', () => {
    expect(normalizeInsertMarkupCommand('underline')).toBe('underline')
  })
})
