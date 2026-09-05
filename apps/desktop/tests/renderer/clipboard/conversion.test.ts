import { createEditorClipboardPayload } from '@tylina/editor-host/clipboard-reader'
// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import {
  resolveClipboardTextPaste,
  writeTypstSourceToClipboard,
  writeTypstSourceToSystemClipboard
} from '../../../../../packages/editor/src/clipboard/conversion'
import { TYLINA_TYPST_SOURCE_MIME } from '@tylina/editor-host/clipboard'

describe('clipboard conversion boundary', () => {
  test('rewrites plain text and Typst MIME in one browser copy transaction', () => {
    const values = new Map<string, string>()
    let copyListener: EventListener | null = null
    const target = {
      addEventListener(_type: string, listener: EventListenerOrEventListenerObject) {
        copyListener = typeof listener === 'function'
          ? listener
          : (event) => listener.handleEvent(event)
      },
      removeEventListener() {
        copyListener = null
      },
      execCommand(command: string) {
        expect(command).toBe('copy')
        copyListener?.({
          clipboardData: {
            setData(type: string, value: string) { values.set(type, value) }
          },
          preventDefault() {},
          stopImmediatePropagation() {}
        } as unknown as Event)
        return true
      }
    }

    expect(writeTypstSourceToSystemClipboard(
      '#table([A], [B])',
      'A\tB',
      target as unknown as Parameters<typeof writeTypstSourceToSystemClipboard>[2]
    )).toBe(true)
    expect(values.get('text/plain')).toBe('A\tB')
    expect(values.get(TYLINA_TYPST_SOURCE_MIME)).toBe('#table([A], [B])')
  })

  test('round-trips Tylina Typst source ahead of other clipboard representations', () => {
    expect(resolveClipboardTextPaste({
      mode: 'smart',
      payload: {
        typstSource: '*Typst*',
        plainText: 'Typst',
        html: '<strong>Typst</strong>'
      }
    })).toEqual({ text: '*Typst*', kind: 'typst-source' })
  })

  test('recovers Tylina Typst source when the platform keeps only standard HTML', () => {
    const values = new Map<string, string>()
    const copied = {
      setData: (type: string, value: string) => values.set(type, value)
    } as unknown as DataTransfer
    const source = 'Paragraph\n\n= 标题 *strong*'

    writeTypstSourceToClipboard(copied, source)
    values.delete(TYLINA_TYPST_SOURCE_MIME)

    const platformClipboard = {
      types: Array.from(values.keys()),
      getData: (type: string) => values.get(type) ?? ''
    } as unknown as DataTransfer
    expect(createEditorClipboardPayload(platformClipboard)).toMatchObject({
      plainText: source,
      typstSource: source
    })
  })

  test('keeps code-editor HTML as exact plain source', () => {
    expect(resolveClipboardTextPaste({
      mode: 'smart',
      payload: {
        plainText: '#let value = 1',
        html: '<p><strong>#let value = 1</strong></p>',
        codeEditor: true
      }
    })).toEqual({ text: '#let value = 1', kind: 'plain-text' })
  })

  test('keeps the complete VS Code Markdown sample byte-for-byte', () => {
    const source = [
      'From the repository root:',
      '',
      '```sh',
      'pnpm install --frozen-lockfile',
      'pnpm package',
      '```',
      '',
      '`pnpm package` builds the current platform.'
    ].join('\n')
    expect(resolveClipboardTextPaste({
      mode: 'smart',
      payload: {
        plainText: source,
        html: '<div><span>From the repository root:</span><br><span>```sh</span></div>',
        codeEditor: true
      }
    })).toEqual({ text: source, kind: 'plain-text' })
  })

  test('leaves Markdown for provider conversion and keeps a rich-text plain fallback', () => {
    expect(resolveClipboardTextPaste({
      mode: 'markdown',
      payload: { plainText: '# Heading', html: '' }
    })).toBeNull()
    expect(resolveClipboardTextPaste({
      mode: 'rich-text',
      payload: { plainText: 'Heading', html: '<h1>Heading</h1>' }
    })).toEqual({ text: 'Heading', kind: 'plain-text' })
  })

  test('lets explicit plain-text paste bypass HTML', () => {
    expect(resolveClipboardTextPaste({
      mode: 'plain-text',
      payload: { plainText: '*Markdown*', html: '<strong>Markdown</strong>' }
    })).toEqual({ text: '*Markdown*', kind: 'plain-text' })
  })

  test('reads the custom Typst and code-editor clipboard MIME metadata', () => {
    const values = new Map<string, string>([
      ['text/plain', 'Visible'],
      ['text/html', '<b>Visible</b>'],
      ['vscode-editor-data', '{"mode":"typst"}'],
      [TYLINA_TYPST_SOURCE_MIME, '*Visible*']
    ])
    const data = {
      types: Array.from(values.keys()),
      getData: (type: string) => values.get(type) ?? ''
    } as unknown as DataTransfer
    expect(createEditorClipboardPayload(data)).toEqual({
      plainText: 'Visible',
      html: '<b>Visible</b>',
      codeEditor: true,
      codeEditorLanguage: 'typst',
      typstSource: '*Visible*',
      representations: [
        { mimeType: 'text/plain', text: 'Visible' },
        { mimeType: 'text/html', text: '<b>Visible</b>' },
        { mimeType: TYLINA_TYPST_SOURCE_MIME, text: '*Visible*' },
        { mimeType: 'vscode-editor-data', text: '{"mode":"typst"}' }
      ]
    })
  })

  test('preserves explicit Markdown and TeX clipboard representations', () => {
    const values = new Map<string, string>([
      ['text/plain', 'fallback'],
      ['text/markdown', '# Heading'],
      ['text/x-tex', '\\frac{1}{2}']
    ])
    const data = {
      types: Array.from(values.keys()),
      getData: (type: string) => values.get(type) ?? ''
    } as unknown as DataTransfer
    expect(createEditorClipboardPayload(data)).toMatchObject({
      plainText: 'fallback',
      markdownText: '# Heading',
      texSource: '\\frac{1}{2}'
    })
  })

  test('captures Office MathML from a paste event', () => {
    const mathml = '<math><mi>x</mi></math>'
    const values = new Map<string, string>([
      ['text/plain', 'x'],
      ['MathML', mathml]
    ])
    const data = {
      types: Array.from(values.keys()),
      getData: (type: string) => values.get(type) ?? ''
    } as unknown as DataTransfer

    expect(createEditorClipboardPayload(data)).toMatchObject({
      officeMathml: mathml,
      representations: expect.arrayContaining([
        { mimeType: 'MathML', text: mathml }
      ])
    })
  })
})
