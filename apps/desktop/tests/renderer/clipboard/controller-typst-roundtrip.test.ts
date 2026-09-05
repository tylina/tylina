// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest'

import { createEditorClipboardController } from '../../../../../packages/editor/src/clipboard/controller'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection
} from '../../../../../packages/editor/src/editor/state'
import { TYLINA_TYPST_SOURCE_MIME } from '@tylina/editor-host/clipboard'
import {
  createCaretState,
  createClipboardEvent,
  documentPasteCommands,
  pasteProvider
} from './controller-test-utils'

describe('internal Typst clipboard round trip', () => {
  test('keeps ordinary text and a heading after the platform drops custom MIME', async () => {
    const fragment = 'Paragraph\n\n= Heading'
    let state = applySelectedSourceRange(
      createInitialEditorState(fragment),
      createSourceRangeForSelection({
        source: fragment,
        mainFilePath: '/untitled/main.typ',
        selection: { start: 0, end: fragment.length }
      })
    )
    const paste = vi.fn(() => ({ status: 'applied' }))
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste: vi.fn().mockResolvedValue({
          source: 'Paragraph\n\n\\= Heading',
          importedMath: { inline: false, display: false }
        }),
        prepareContentPaste: vi.fn().mockResolvedValue({
          detectedFormat: 'plain',
          plainSource: 'Paragraph\n\n\\= Heading',
          markdownSource: 'Paragraph\n\n\\= Heading',
          typstSource: fragment,
          importedMath: { inline: false, display: false }
        })
      })
    })
    const copyEvent = createClipboardEvent('documentSurface')

    expect(controller.handleCopyCapture(copyEvent)).toBe(true)
    const platformValues = new Map(copyEvent.values)
    platformValues.delete(TYLINA_TYPST_SOURCE_MIME)
    state = createCaretState('Target\n\n', 'Target\n\n'.length)

    expect(controller.handlePasteCapture(
      createClipboardEvent('documentSurface', platformValues)
    )).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledWith(fragment))
  })
})
