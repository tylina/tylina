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
      codeEditor: true,
      codeEditorLanguage: 'typst'
    })).toEqual({
      plainText: '',
      html: '',
      typstSource: '',
      codeEditor: true,
      codeEditorLanguage: 'typst'
    })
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

  test('preserves bounded textual clipboard representations', () => {
    expect(normalizeEditorClipboardPayload({
      plainText: 'Source',
      html: '<b>Source</b>',
      representations: [
        { mimeType: 'text/plain', text: 'Source' },
        { mimeType: 'text/html', text: '<b>Source</b>' }
      ]
    })?.representations).toEqual([
      { mimeType: 'text/plain', text: 'Source' },
      { mimeType: 'text/html', text: '<b>Source</b>' }
    ])
    expect(normalizeEditorClipboardPayload({
      plainText: '',
      html: '',
      representations: [{ mimeType: '', text: '' }]
    })).toBeNull()
  })

  test('preserves Office semantic clipboard sources across IPC', () => {
    expect(normalizeEditorClipboardPayload({
      plainText: 'x',
      html: '',
      officeMathml: '<math><mi>x</mi></math>',
      rtf: '{\\rtf1\\ansi x}'
    })).toMatchObject({
      officeMathml: '<math><mi>x</mi></math>',
      rtf: '{\\rtf1\\ansi x}'
    })
  })
})
