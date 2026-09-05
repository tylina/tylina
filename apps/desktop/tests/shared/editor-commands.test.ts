import { describe, expect, test } from 'vitest'

import {
  normalizeFormatCommand
} from '@tylina/editor-host/editor-commands'

describe('editor command validation', () => {
  test('accepts only declared inline format commands at the preload boundary', () => {
    expect(normalizeFormatCommand('toggleStrong')).toBe('toggleStrong')
    expect(normalizeFormatCommand('toggleUnderline')).toBe('toggleUnderline')
    expect(normalizeFormatCommand('table')).toBeNull()
    expect(normalizeFormatCommand({ command: 'toggleEmphasis' })).toBeNull()
  })
})
