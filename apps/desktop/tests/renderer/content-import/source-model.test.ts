import { describe, expect, test } from 'vitest'

import {
  clipboardPayloadForContentImportSource,
  createClipboardContentImportSources
} from '../../../../../packages/editor/src/content-import/source-model'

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

  test('ignores unsupported representations and prefers plain text over style-only HTML', () => {
    let id = 0
    const result = createClipboardContentImportSources({
      payload: {
        plainText: 'Important',
        html: '<div><span style="font-weight: 700">Important</span></div>',
        representations: [
          { mimeType: 'text/plain', text: 'Important' },
          {
            mimeType: 'text/html',
            text: '<div><span style="font-weight: 700">Important</span></div>'
          },
          { mimeType: 'application/x-unsupported-rich-text', text: 'opaque' }
        ]
      },
      createId: () => `source-${id++}`,
      emptyLabel: 'Untitled'
    })

    const active = result.sources.find((source) => source.id === result.activeSourceId)
    expect(active).toMatchObject({
      mimeType: 'text/plain',
      selectedFormat: 'plain'
    })
    expect(result.sources.map((source) => source.mimeType)).toEqual([
      'text/plain',
      'text/html'
    ])
  })

  test('keeps Office MathML as an inspectable source tab and prefers it', () => {
    let id = 0
    const mathml = '<math><mi>x</mi></math>'
    const result = createClipboardContentImportSources({
      payload: {
        plainText: 'x',
        html: '<p>x</p>',
        officeMathml: mathml,
        representations: [
          { mimeType: 'text/plain', text: 'x' },
          { mimeType: 'text/html', text: '<p>x</p>' },
          { mimeType: 'MathML', text: mathml }
        ]
      },
      createId: () => `source-${id++}`,
      emptyLabel: 'Untitled'
    })

    const mathSource = result.sources.find((source) => source.mimeType === 'MathML')!
    expect(mathSource).toMatchObject({ selectedFormat: 'mathml', formatHint: 'mathml' })
    expect(result.activeSourceId).toBe(mathSource.id)
    expect(clipboardPayloadForContentImportSource(mathSource)).toMatchObject({
      officeMathml: mathml
    })
  })

  test('keeps explicit TeX as its own preferred source tab and format intent', () => {
    let id = 0
    const latex = '\\section{Introduction}\nText'
    const result = createClipboardContentImportSources({
      payload: {
        plainText: 'Introduction\nText',
        html: '',
        texSource: latex,
        representations: [
          { mimeType: 'text/plain', text: 'Introduction\nText' },
          { mimeType: 'text/x-tex', text: latex }
        ]
      },
      createId: () => `source-${id++}`,
      emptyLabel: 'Untitled'
    })

    const active = result.sources.find((source) => source.id === result.activeSourceId)
    expect(active).toMatchObject({
      mimeType: 'text/x-tex',
      selectedFormat: 'tex',
      formatHint: 'tex'
    })
    expect(clipboardPayloadForContentImportSource(active!)).toMatchObject({
      texSource: latex
    })
  })
})
