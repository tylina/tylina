import { describe, expect, test } from 'vitest'

import {
  normalizeEditorClipboardPayload,
  normalizeEditorPasteCommand
} from '../../src/shared/clipboard'

describe('editor clipboard payload', () => {
  test('preserves an explicit empty Tylina source payload', () => {
    expect(normalizeEditorClipboardPayload({
      plainText: '',
      html: '',
      typstSource: '',
      codeEditor: true
    })).toEqual({ plainText: '', html: '', typstSource: '', codeEditor: true })
  })

  test('rejects malformed paste commands at the preload boundary', () => {
    expect(normalizeEditorPasteCommand({
      mode: 'markdown',
      payload: { plainText: '# Heading', html: '' }
    })).toEqual({
      mode: 'markdown',
      payload: { plainText: '# Heading', html: '' }
    })
    expect(normalizeEditorPasteCommand({
      mode: 'guess',
      payload: { plainText: 'Text', html: '' }
    })).toBeNull()
  })
})
