// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest'

import { createEditorClipboardController } from '../../../../../packages/editor/src/clipboard/controller'
import type { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { registerMonacoCommandTarget } from '../../../../../packages/editor/src/source-editor/monaco/active-editor-command'
import { createSourceLensLanguageContext } from '../../../../../packages/editor/src/source-lens/language-context'
import { TYLINA_TYPST_SOURCE_MIME } from '@tylina/editor-host/clipboard'
import {
  contentPastePlan,
  createCaretState,
  createClipboardEvent,
  createMonacoEditor,
  createMonacoModel,
  documentPasteCommands,
  pasteProvider
} from './controller-test-utils'

describe('Document clipboard source safety', () => {
  test('pastes plain clipboard text literally inside provider-confirmed inline raw', () => {
    const state = createCaretState('`raw`', 4)
    const pasteInlineRawText = vi.fn(() => true)
    const prepareContentPaste = vi.fn()
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({ prepareContentPaste }),
      isInlineRawInputActive: () => true,
      pasteInlineRawText
    })

    expect(controller.paste({
      mode: 'smart',
      payload: {
        plainText: '# literal * code',
        markdownText: '= converted',
        html: '<strong>rich</strong>'
      }
    })).toBe(true)
    expect(pasteInlineRawText).toHaveBeenCalledWith('# literal * code')
    expect(prepareContentPaste).not.toHaveBeenCalled()
  })

  test('captures clipboard data synchronously and validates after queued commands', async () => {
    let state = createCaretState('Before', 0)
    const editorState = vi.fn(() => state)
    const paste = vi.fn(() => ({ status: 'applied' }))
    const queuedActions: Array<() => void> = []
    const controller = createEditorClipboardController({
      editorState,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({
          text: '#strong[Typst]',
          detectedFormat: 'typst'
        }))
      }),
      scheduleDocumentAction: (action) => queuedActions.push(action)
    })
    const event = createClipboardEvent('documentSurface', new Map([
      [TYLINA_TYPST_SOURCE_MIME, '#strong[Typst]']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(editorState).not.toHaveBeenCalled()
    expect(paste).not.toHaveBeenCalled()

    state = createCaretState('Before', 'Before'.length)
    queuedActions[0]?.()

    await vi.waitFor(() => {
      expect(paste).toHaveBeenCalledWith('#strong[Typst]')
    })
    expect(editorState).toHaveBeenCalled()
  })

  test('transfers an exact paste to a trigger Lens that wins queue ownership', () => {
    const state = createCaretState('Before', 'Before'.length)
    const paste = vi.fn()
    const insertSourceLensText = vi.fn(() => true)
    let sourceLensAction: (() => unknown) | undefined
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: { paste } as unknown as DocumentSourceCommands,
      hasActiveSourceLens: () => true,
      documentIntelligence: pasteProvider({}),
      insertSourceLensText,
      scheduleDocumentAction: (_action, onSourceLens) => {
        sourceLensAction = onSourceLens
      }
    })
    const event = createClipboardEvent('documentSurface', new Map([
      [TYLINA_TYPST_SOURCE_MIME, '#strong[Typst]']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    sourceLensAction?.()

    expect(insertSourceLensText).toHaveBeenCalledWith('#strong[Typst]')
    expect(paste).not.toHaveBeenCalled()
  })

  test('defers explicit Markdown paste until a pending trigger Lens is mounted', () => {
    const state = createCaretState('Before', 'Before'.length)
    const prepareMarkdownPaste = vi.fn()
    const queuePendingSourceLensAction = vi.fn(() => true)
    let sourceLensAction: (() => unknown) | undefined
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({ prepareMarkdownPaste }),
      queuePendingSourceLensAction,
      scheduleDocumentAction: (_action, onSourceLens) => {
        sourceLensAction = onSourceLens
      }
    })

    expect(controller.paste({
      mode: 'markdown',
      payload: { plainText: '# Heading', html: '' }
    })).toBe(true)
    sourceLensAction?.()

    expect(queuePendingSourceLensAction).toHaveBeenCalledOnce()
    expect(queuePendingSourceLensAction).toHaveBeenCalledWith(expect.any(Function))
    expect(prepareMarkdownPaste).not.toHaveBeenCalled()
  })

  test('resolves queued Markdown against the mounted Lens language context', async () => {
    const state = createCaretState('Before After', 'Before '.length)
    const contextRef: {
      current: ReturnType<typeof createSourceLensLanguageContext> | null
    } = { current: null }
    let activeLens = false
    let sourceLensAction: (() => unknown) | undefined
    let queuedAction: (() => unknown) | undefined
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: '= Heading',
      importedMath: { inline: false, display: false }
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => activeLens,
      sourceLensLanguageContext: () => contextRef.current,
      documentIntelligence: pasteProvider({ prepareMarkdownPaste }),
      queuePendingSourceLensAction: (action) => {
        queuedAction = action
        return true
      },
      scheduleDocumentAction: (_action, onSourceLens) => {
        sourceLensAction = onSourceLens
      }
    })

    expect(controller.paste({
      mode: 'markdown',
      payload: { plainText: '# Heading', html: '' }
    })).toBe(true)
    sourceLensAction?.()
    expect(prepareMarkdownPaste).not.toHaveBeenCalled()

    const model = createMonacoModel('x')
    const editor = createMonacoEditor(model, { start: 1, end: 1 })
    const target = registerMonacoCommandTarget(editor, { surface: 'lens' })
    target.activate()
    activeLens = true
    contextRef.current = createSourceLensLanguageContext({
      document: {
        filePath: state.workspace.mainFilePath,
        uri: 'file:///untitled/main.typ',
        languageId: 'typst',
        version: 1,
        text: 'Before After'
      },
      replaceRange: { start: 'Before '.length, end: 'Before '.length },
      value: 'x',
      replacementPrefix: '#[',
      replacementSuffix: ']',
      selection: { start: 1, end: 1 },
      version: 2,
      sessionId: 1
    })
    queuedAction?.()

    await vi.waitFor(() => expect(model.value).toBe('x= Heading'))
    expect(prepareMarkdownPaste).toHaveBeenCalledWith(expect.objectContaining({
      startOffset: 'Before #['.length + 1,
      endOffset: 'Before #['.length + 1,
      markdown: '# Heading'
    }))
    target.dispose()
  })

  test('copies and cuts the pending trigger draft selection, not Document source', () => {
    const state = createCaretState('Before', 'Before'.length)
    const cutPendingSourceLensSelection = vi.fn(() => true)
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({}),
      readPendingSourceLensSelection: () => 'value',
      cutPendingSourceLensSelection
    })
    const event = createClipboardEvent('documentSurface')

    expect(controller.handleCutCapture(event)).toBe(true)

    expect(event.values.get(TYLINA_TYPST_SOURCE_MIME)).toBe('value')
    expect(event.values.get('text/plain')).toBe('value')
    expect(cutPendingSourceLensSelection).toHaveBeenCalledOnce()
  })

  test('applies smart candidates through the provider-expanded captured range', async () => {
    const source = '#strong[A].'
    const state = createCaretState(source, source.length)
    const boundaryStart = '#strong[A]'.length
    const pasteAtCapturedRange = vi.fn(() => ({ status: 'applied' }))
    const prepareSourceEdit = vi.fn(async (request) => ({
      replacement: `;.${request.replacement}`,
      replaceStartOffset: boundaryStart,
      replaceEndOffset: request.workspace.files[request.filePath].contents.length
    }))
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {
        pasteAtCapturedRange
      } as unknown as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareSourceEdit,
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({
          text: 'plain'
        })),
        prepareMarkdownPaste: vi.fn().mockResolvedValue({
          source: 'plain',
          importedMath: { inline: false, display: false }
        })
      })
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'plain']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(pasteAtCapturedRange).toHaveBeenCalledOnce())

    expect(pasteAtCapturedRange).toHaveBeenCalledWith({
      text: ';.plain',
      filePath: state.workspace.mainFilePath,
      start: boundaryStart,
      end: source.length,
      expectedSource: source,
      expectedRevision: state.workspace.sourceRevision,
      resources: []
    })
  })

  test('plans an explicit Markdown paste before mutating Document source', async () => {
    const source = '*bold*'
    const state = createCaretState(source, source.length)
    const pasteAtCapturedRange = vi.fn(() => ({ status: 'applied' }))
    const prepareSourceEdit = vi.fn().mockResolvedValue({
      replacement: '#[]= Heading',
      replaceStartOffset: source.length,
      replaceEndOffset: source.length + '= Heading'.length
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {
        pasteAtCapturedRange
      } as unknown as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareSourceEdit,
        prepareMarkdownPaste: vi.fn().mockResolvedValue({
          source: '= Heading',
          importedMath: { inline: false, display: false }
        })
      })
    })

    expect(controller.paste({
      mode: 'markdown',
      payload: { plainText: '# Heading', html: '' }
    })).toBe(true)
    await vi.waitFor(() => expect(pasteAtCapturedRange).toHaveBeenCalledOnce())

    expect(prepareSourceEdit).toHaveBeenCalledOnce()
    expect(pasteAtCapturedRange).toHaveBeenCalledWith(expect.objectContaining({
      text: '#[]= Heading',
      start: source.length,
      end: source.length
    }))
  })

  test('encodes an explicit plain-text paste through the content provider', async () => {
    const source = 'Before '
    const state = createCaretState(source, source.length)
    const paste = vi.fn()
    const pasteAtCapturedRange = vi.fn(() => ({ status: 'applied' }))
    const prepareContentPaste = vi.fn().mockResolvedValue({
      ...contentPastePlan({ text: '# literal' }),
      plainSource: '\\# literal'
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {
        paste,
        pasteAtCapturedRange
      } as unknown as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareContentPaste
      })
    })

    expect(controller.paste({
      mode: 'plain-text',
      payload: { plainText: '# literal', html: '' }
    })).toBe(true)
    await vi.waitFor(() => expect(pasteAtCapturedRange).toHaveBeenCalledOnce())

    expect(prepareContentPaste).toHaveBeenCalledWith(expect.objectContaining({
      text: '# literal'
    }))
    expect(pasteAtCapturedRange).toHaveBeenCalledWith(expect.objectContaining({
      text: '\\# literal'
    }))
    expect(paste).not.toHaveBeenCalled()
  })

  test('provider-encodes the plain fallback after rich conversion fails', async () => {
    const source = 'Before '
    const state = createCaretState(source, source.length)
    const pasteAtCapturedRange = vi.fn(() => ({ status: 'applied' }))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const prepareContentPaste = vi.fn().mockResolvedValue({
      ...contentPastePlan({ text: '# literal' }),
      plainSource: '\\# literal'
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {
        pasteAtCapturedRange
      } as unknown as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareContentPaste,
        prepareMarkdownPaste: vi.fn().mockRejectedValue(new Error('conversion failed'))
      })
    })

    expect(controller.paste({
      mode: 'rich-text',
      payload: {
        plainText: '# literal',
        html: '<p><strong># literal</strong></p>'
      }
    })).toBe(true)
    await vi.waitFor(() => expect(pasteAtCapturedRange).toHaveBeenCalledOnce())

    expect(prepareContentPaste).toHaveBeenCalledWith(expect.objectContaining({
      text: '# literal'
    }))
    expect(pasteAtCapturedRange).toHaveBeenCalledWith(expect.objectContaining({
      text: '\\# literal'
    }))
    error.mockRestore()
  })

  test('consumes external Document paste without mutating when the provider is unavailable', () => {
    const state = createCaretState('Before ', 'Before '.length)
    const paste = vi.fn()
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: { paste } as unknown as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: undefined
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', '# not raw Typst']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(paste).not.toHaveBeenCalled()
  })

  test('provider-encodes rich paste when no HTML candidate is usable', async () => {
    const source = 'Before '
    const state = createCaretState(source, source.length)
    const pasteAtCapturedRange = vi.fn(() => ({ status: 'applied' }))
    const prepareContentPaste = vi.fn().mockResolvedValue({
      ...contentPastePlan({ text: '# literal' }),
      plainSource: '\\# literal'
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {
        pasteAtCapturedRange
      } as unknown as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareContentPaste
      })
    })

    expect(controller.paste({
      mode: 'rich-text',
      payload: { plainText: '# literal', html: '' }
    })).toBe(true)
    await vi.waitFor(() => expect(pasteAtCapturedRange).toHaveBeenCalledOnce())

    expect(pasteAtCapturedRange).toHaveBeenCalledWith(expect.objectContaining({
      text: '\\# literal'
    }))
  })
})
