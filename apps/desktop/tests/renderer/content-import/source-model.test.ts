import { describe, expect, test } from 'vitest'

import {
  clipboardPayloadForContentImportSource,
  createClipboardContentImportSources
} from '../../../src/renderer/src/content-import/source-model'

describe('content import source tabs', () => {
  test('keeps raw clipboard MIME representations separate and prefers semantic HTML', () => {
    let id = 0
    const result = createClipboardContentImportSources({
      payload: {
        plainText: 'Heading',
        html: '<h1>Heading</h1>',
        representations: [
          { mimeType: 'text/plain', text: 'Heading' },
          { mimeType: 'text/html', text: '<h1>Heading</h1>' }
        ]
      },
      createId: () => `source-${id++}`,
      emptyLabel: 'Untitled'
    })

    expect(result.sources.map((source) => source.label)).toEqual([
      'text/plain',
      'text/html'
    ])
    expect(result.sources.find((source) => source.id === result.activeSourceId)?.mimeType)
      .toBe('text/html')
    expect(clipboardPayloadForContentImportSource(result.sources[0])).toMatchObject({
      plainText: 'Heading',
      html: ''
    })
    expect(clipboardPayloadForContentImportSource(result.sources[1])).toMatchObject({
      plainText: '',
      html: '<h1>Heading</h1>'
    })
  })

  test('prefers exact plain source over styled HTML from a code editor', () => {
    let id = 0
    const result = createClipboardContentImportSources({
      payload: {
        plainText: 'const value = 1',
        html: '<div><span>const value = 1</span></div>',
        codeEditor: true,
        codeEditorLanguage: 'typescript',
        representations: [
          { mimeType: 'text/plain', text: 'const value = 1' },
          { mimeType: 'text/html', text: '<div><span>const value = 1</span></div>' }
        ]
      },
      createId: () => `source-${id++}`,
      emptyLabel: 'Untitled'
    })

    const active = result.sources.find((source) => source.id === result.activeSourceId)
    expect(active).toMatchObject({
      mimeType: 'text/plain',
      selectedFormat: 'plain',
      codeEditorLanguage: 'typescript'
    })
  })
})
