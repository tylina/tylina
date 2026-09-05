// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest'

import { createEditorClipboardController } from '../../../../../packages/editor/src/clipboard/controller'
import {
  createCaretState,
  createClipboardEvent,
  documentPasteCommands,
  pasteProvider
} from './controller-test-utils'

const touyingExample = `#import "@preview/touying:0.7.4": *
#show: university-theme.with(aspect-ratio: "16-9")

= Animation

== Simple Animation

We can use #pause to display something later.

#speaker-note[
  + This is a speaker note.
]`

describe('web Typst source paste', () => {
  test('prefers a provider-detected and validated Touying source code block', async () => {
    const state = createCaretState('', 0)
    const paste = vi.fn(() => ({ status: 'applied' }))
    let session: Parameters<
      NonNullable<Parameters<typeof createEditorClipboardController>[0]['onPasteSessionChange']>
    >[0] = null
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareContentPaste: vi.fn().mockResolvedValue({
          detectedFormat: 'typst',
          plainSource: escapedPlainText(touyingExample),
          markdownSource: 'converted Markdown',
          typstSource: touyingExample,
          importedMath: { inline: false, display: false }
        }),
        prepareMarkdownPaste: vi.fn().mockResolvedValue({
          source: 'converted HTML',
          importedMath: { inline: false, display: false }
        })
      }),
      onPasteSessionChange: (next) => { session = next }
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', touyingExample],
      ['text/markdown', touyingExample],
      ['text/html', githubSourceCodeHtml(touyingExample)]
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledWith(touyingExample))
    expect(session).toMatchObject({
      activeFormat: 'typst',
      detectedFormat: 'typst',
      origins: { markdown: 'text/markdown', html: 'text/html' }
    })
  })

  test('keeps the explicit Markdown fallback when the Typst candidate fails validation', async () => {
    const source = '#let x = 1'
    const state = createCaretState('', 0)
    const paste = vi.fn(() => ({ status: 'applied' }))
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareContentPaste: vi.fn().mockResolvedValue({
          detectedFormat: 'typst',
          plainSource: '\\#let x = 1',
          markdownSource: 'converted Markdown',
          typstSource: source,
          importedMath: { inline: false, display: false }
        }),
        prepareMarkdownPaste: vi.fn().mockResolvedValue({
          source: 'converted HTML',
          importedMath: { inline: false, display: false }
        }),
        validateWorkspace: vi.fn(async ({ workspace }) => ({
          valid: workspace.files[workspace.mainFilePath]?.contents !== source
        }))
      })
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', source],
      ['text/markdown', source],
      ['text/html', sourceCodeHtml(source)]
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledWith('converted Markdown'))
  })
})

function sourceCodeHtml(source: string): string {
  return `<pre><code class="language-typst">${escapeHtml(source)}</code></pre>`
}

function githubSourceCodeHtml(source: string): string {
  const highlighted = escapeHtml(source)
    .replaceAll('#', '<span class="pl-k">#</span>')
  return [
    '<div class="highlight highlight-source-typst notranslate position-relative overflow-auto"',
    ` data-snippet-clipboard-copy-content="${escapeHtmlAttribute(source)}">`,
    `<pre>${highlighted}</pre>`,
    '</div>'
  ].join('')
}

function escapeHtmlAttribute(source: string): string {
  return escapeHtml(source).replaceAll('"', '&quot;')
}

function escapeHtml(source: string): string {
  return source
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function escapedPlainText(source: string): string {
  return source.replaceAll('#', '\\#').replaceAll('*', '\\*')
}
