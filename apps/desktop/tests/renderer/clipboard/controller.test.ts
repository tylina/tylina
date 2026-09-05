// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest'

import { createEditorClipboardController } from '../../../../../packages/editor/src/clipboard/controller'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection
} from '../../../../../packages/editor/src/editor/state'
import type { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { registerMonacoCommandTarget } from '../../../../../packages/editor/src/source-editor/monaco/active-editor-command'
import { TYLINA_TYPST_SOURCE_MIME } from '@tylina/editor-host/clipboard'
import { createSelectedTableClipboardRange } from '../../../../../packages/editor/src/table-editor/selection-clipboard'
import { createSourceLensLanguageContext } from '../../../../../packages/editor/src/source-lens/language-context'
import {
  contentPastePlan,
  createCaretState,
  createClipboardEvent,
  createMonacoEditor,
  createMonacoModel,
  documentPasteCommands,
  pasteProvider
} from './controller-test-utils'

const documentIntelligence = pasteProvider({
  prepareMarkdownPaste: vi.fn(),
  prepareContentPaste: vi.fn()
})

describe('editor clipboard controller', () => {
  test('copies the exact canonical Document selection with a Typst MIME', () => {
    const source = 'Before *selected* after'
    const state = applySelectedSourceRange(createInitialEditorState(source),
      createSourceRangeForSelection({
        source,
        mainFilePath: '/untitled/main.typ',
        selection: { start: 7, end: 17 }
      }))
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence
    })
    const event = createClipboardEvent('documentSurface')

    expect(controller.handleCopyCapture(event)).toBe(true)
    expect(event.values.get('text/plain')).toBe('*selected*')
    expect(event.values.get(TYLINA_TYPST_SOURCE_MIME)).toBe('*selected*')
    expect(event.preventDefault).toHaveBeenCalledOnce()
  })

  test('copies before routing Document cut through the safe deletion transaction', () => {
    const source = 'Before *selected* after'
    const state = applySelectedSourceRange(
      createInitialEditorState(source),
      createSourceRangeForSelection({
        source,
        mainFilePath: '/untitled/main.typ',
        selection: { start: 7, end: 17 }
      })
    )
    const cutDocumentSelection = vi.fn(() => true)
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence,
      cutDocumentSelection
    })
    const event = createClipboardEvent('documentSurface')

    expect(controller.handleCutCapture(event)).toBe(true)
    expect(event.values.get('text/plain')).toBe('*selected*')
    expect(event.values.get(TYLINA_TYPST_SOURCE_MIME)).toBe('*selected*')
    expect(cutDocumentSelection).toHaveBeenCalledOnce()
  })

  test('copies provider-projected Raw text while retaining exact Typst source', () => {
    const source = '#box[\n  ```typ\n  let value = 1\n    value + 1\n  ```\n]\n'
    const start = source.indexOf('let value')
    const end = source.indexOf('value + 1') + 'value + 1'.length
    const range = {
      ...createSourceRangeForSelection({
        source,
        mainFilePath: '/untitled/main.typ',
        selection: { start, end }
      })!,
      clipboardText: 'let value = 1\n  value + 1'
    }
    const exactSource = source.slice(start, end)
    const state = applySelectedSourceRange(createInitialEditorState(source), range)
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence
    })
    const event = createClipboardEvent('documentSurface')

    expect(controller.handleCopyCapture(event)).toBe(true)
    expect(event.values.get('text/plain')).toBe('let value = 1\n  value + 1')
    expect(event.values.get(TYLINA_TYPST_SOURCE_MIME)).toBe(exactSource)
  })

  test('copies a complete provider table as TSV while retaining exact Typst source', () => {
    const source = '#table(columns: 2, [A], [B], [1], [2])'
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 0, end: source.length }
    })!
    const selectedRange = createSelectedTableClipboardRange({
      inspection: {
        model: {
          columns: 2,
          rows: [['A', 'B'], ['1', '2']],
          headerRows: 0,
          preset: 'plain',
          figure: false,
          caption: ''
        },
        existing: true,
        editable: true,
        structureEditable: true,
        captionEditable: true,
        clipboardText: 'A\tB\n1\t2',
        range
      },
      selectedRange: range
    })
    const state = applySelectedSourceRange(createInitialEditorState(source), selectedRange)
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence
    })
    const event = createClipboardEvent('documentSurface')

    expect(controller.handleCopyCapture(event)).toBe(true)
    expect(event.values.get('text/plain')).toBe('A\tB\n1\t2')
    expect(event.values.get(TYLINA_TYPST_SOURCE_MIME)).toBe(source)
  })

  test('converts lossless semantic HTML through Markdown and the provider', async () => {
    const state = createCaretState('Before ', 7)
    let session: Parameters<NonNullable<Parameters<typeof createEditorClipboardController>[0]['onPasteSessionChange']>>[0] = null
    const paste = vi.fn(() => ({ status: 'applied' }))
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: '= Heading\n\n#strong[Bold]',
      importedMath: { inline: false, display: false }
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste,
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({
          text: 'Heading\nBold'
        }))
      }),
      onPasteSessionChange: (next) => { session = next }
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'Heading\nBold'],
      ['text/html', '<h1>Heading</h1><p><strong>Bold</strong></p>']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledOnce())
    expect(prepareMarkdownPaste).toHaveBeenCalledWith(expect.objectContaining({
      markdown: '# Heading\n\n**Bold**\n'
    }))
    expect(paste).toHaveBeenCalledWith('= Heading\n\n#strong[Bold]')
    expect(session).toMatchObject({
      activeFormat: 'html',
      detectedFormat: 'html',
      origins: { plain: 'text/plain', html: 'text/html' }
    })
    expect(event.stopPropagation).toHaveBeenCalledOnce()
  })

  test('keeps HTML available for plain clipboard text without making it the default', async () => {
    const state = createCaretState('Before ', 7)
    let session: Parameters<NonNullable<Parameters<typeof createEditorClipboardController>[0]['onPasteSessionChange']>>[0] = null
    const paste = vi.fn(() => ({ status: 'applied' }))
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: 'HTML interpretation',
      importedMath: { inline: false, display: false }
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste,
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({
          text: 'Full system Typst 4.28±0.60'
        }))
      }),
      onPasteSessionChange: (next) => { session = next }
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'Full system Typst 4.28±0.60']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledOnce())
    expect(prepareMarkdownPaste).toHaveBeenCalledOnce()
    expect(paste).toHaveBeenCalledWith('Full system Typst 4.28±0.60')
    expect(session).toMatchObject({
      activeFormat: 'plain',
      candidates: { html: 'HTML interpretation' }
    })
  })

  test('preserves explicit Tylina Typst source after provider validation', async () => {
    const state = createCaretState('Before ', 7)
    const paste = vi.fn(() => ({ status: 'applied' }))
    const prepareMarkdownPaste = vi.fn()
    const prepareContentPaste = vi.fn().mockResolvedValue(contentPastePlan({
      text: '#strong[Typst]',
      detectedFormat: 'typst'
    }))
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste,
        prepareContentPaste
      })
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', '#strong[Typst]'],
      [TYLINA_TYPST_SOURCE_MIME, '#strong[Typst]']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)

    await vi.waitFor(() => expect(paste).toHaveBeenCalledOnce())
    expect(prepareContentPaste).toHaveBeenCalledOnce()
    expect(prepareMarkdownPaste).not.toHaveBeenCalled()
    expect(paste).toHaveBeenCalledWith('#strong[Typst]')
  })

  test('falls back to the complete plain payload when rich HTML lacks formula semantics', async () => {
    const state = createCaretState('Before ', 7)
    const paste = vi.fn(() => ({ status: 'applied' }))
    const prepareMarkdownPaste = vi.fn()
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste,
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({
          text: 'Pythagoras: a² + b² = c²'
        }))
      })
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'Pythagoras: a² + b² = c²'],
      ['text/html', '<p>Pythagoras: <span aria-hidden="true">a2+b2=c2</span></p>']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledOnce())
    expect(paste).toHaveBeenCalledWith('Pythagoras: a² + b² = c²')
    expect(prepareMarkdownPaste).toHaveBeenCalledOnce()
  })

  test('falls back to the captured plain payload when lossless smart conversion fails', async () => {
    const state = createCaretState('Before ', 7)
    const paste = vi.fn(() => ({ status: 'applied' }))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste: vi.fn().mockRejectedValue(new Error('fixture failure')),
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({ text: 'Heading' }))
      })
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'Heading'],
      ['text/html', '<h1>Heading</h1>']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledWith('Heading'))
    error.mockRestore()
  })

  test('does not move a smart plain fallback to a newer Document target', async () => {
    let state = createCaretState('Before ', 7)
    let rejectPlan!: (error: Error) => void
    const pendingPlan = new Promise<never>((_resolve, reject) => {
      rejectPlan = reject
    })
    const paste = vi.fn()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste: vi.fn(() => pendingPlan),
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({ text: 'Heading' }))
      })
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'Heading'],
      ['text/html', '<h1>Heading</h1>']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    state = createCaretState('Changed', 0)
    rejectPlan(new Error('fixture failure'))
    await vi.waitFor(() => expect(error).toHaveBeenCalled())

    expect(paste).not.toHaveBeenCalled()
    error.mockRestore()
  })

  test('prepares Markdown through the provider and applies it only to the captured Document target', async () => {
    const state = createCaretState('Before ', 7)
    const paste = vi.fn(() => ({ status: 'applied' }))
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: '$x$',
      importedMath: { inline: false, display: false }
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste,
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({
          text: 'Energy E=mc².'
        }))
      }),
      mathConversionMode: () => 'native-typst'
    })

    expect(controller.paste({
      mode: 'markdown',
      payload: { plainText: '$x$', html: '' }
    })).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledOnce())

    expect(prepareMarkdownPaste).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath: state.workspace.mainFilePath,
      startOffset: 7,
      endOffset: 7,
      markdown: '$x$',
      mathConversionMode: 'native-typst'
    })
    expect(paste).toHaveBeenCalledWith('$x$')
  })

  test('routes ChatGPT MathML TeX through the same Markdown and MiTeX provider path', async () => {
    const state = createCaretState('Before ', 7)
    const paste = vi.fn(() => ({ status: 'applied' }))
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: '#import "@preview/mitex:0.2.7": mi\n\nEnergy #mi(`E = mc^2`).',
      importedMath: { inline: true, display: false }
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste,
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({
          text: 'Diagram Missing'
        }))
      })
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'Energy E=mc².'],
      ['text/html', '<p>Energy <span><math><semantics><mrow><mi>E</mi></mrow><annotation encoding="application/x-tex">E = mc^2</annotation></semantics></math><span aria-hidden="true">E=mc2</span></span>.</p>']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledOnce())
    expect(prepareMarkdownPaste).toHaveBeenCalledWith(expect.objectContaining({
      markdown: 'Energy $E = mc^2$.\n'
    }))
    expect(paste).toHaveBeenCalledWith(
      '#import "@preview/mitex:0.2.7": mi\n\nEnergy #mi(`E = mc^2`).'
    )
  })

  test('routes Microsoft 365 Presentation MathML through the MiTeX provider path', async () => {
    const state = createCaretState('Before ', 7)
    const paste = vi.fn(() => ({ status: 'applied' }))
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: '#import "@preview/mitex:0.2.7": mi\n\n#mi(`x^2`)',
      importedMath: { inline: true, display: false }
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste,
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({ text: 'x²' }))
      })
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'x²'],
      ['text/html', '<p><m:oMath>x²</m:oMath></p>'],
      ['MathML', '<math><msup><mi>x</mi><mn>2</mn></msup></math>']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledOnce())
    expect(prepareMarkdownPaste).toHaveBeenCalledWith(expect.objectContaining({
      markdown: '$x^{2}$\n'
    }))
    expect(paste).toHaveBeenCalledWith(
      '#import "@preview/mitex:0.2.7": mi\n\n#mi(`x^2`)'
    )
  })

  test('uses plain text when PowerPoint HTML only contains visual styling', async () => {
    const state = createCaretState('Before ', 7)
    const paste = vi.fn(() => ({ status: 'applied' }))
    const prepareMarkdownPaste = vi.fn()
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste,
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({ text: 'Important' }))
      })
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'Important'],
      ['text/html', '<div><span style="font-weight: 700">Important</span></div>']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledOnce())
    expect(paste).toHaveBeenCalledWith('Important')
    expect(prepareMarkdownPaste).toHaveBeenCalledOnce()
  })

  test('inserts the provider-converted Typst candidate for explicit TeX MIME', async () => {
    const state = createCaretState('Before ', 7)
    let session: Parameters<NonNullable<Parameters<typeof createEditorClipboardController>[0]['onPasteSessionChange']>>[0] = null
    const rawLatex = '\\section{Introduction}\nEnergy is $E = mc^2$.'
    const convertedTypst = '== Introduction\n\nEnergy is $E = m c^(2)$.'
    const paste = vi.fn(() => ({ status: 'applied' }))
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareContentPaste: vi.fn().mockResolvedValue({
          detectedFormat: 'tex',
          plainSource: rawLatex,
          markdownSource: rawLatex,
          typstSource: rawLatex,
          texSource: convertedTypst,
          importedMath: { inline: false, display: false }
        }),
        prepareMarkdownPaste: vi.fn()
      }),
      onPasteSessionChange: (next) => { session = next }
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', rawLatex],
      ['text/x-tex', rawLatex]
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledWith(convertedTypst))
    expect(session).toMatchObject({
      activeFormat: 'tex',
      detectedFormat: 'tex',
      origins: { tex: 'text/x-tex' }
    })
  })

  test('uses VS Code language metadata and switches the selected insertion atomically', async () => {
    let state = createCaretState('Before ', 7)
    let session: Parameters<NonNullable<Parameters<typeof createEditorClipboardController>[0]['onPasteSessionChange']>>[0] = null
    const rawSource = 'export interface Value { text: string }'
    const plainSource = 'export interface Value \\{ text: string \\}'
    const paste = vi.fn((text: string) => {
      const range = state.selectedSourceRange!
      const file = state.workspace.files[range.filePath]
      const nextSource = file.contents.slice(0, range.start.offset) + text +
        file.contents.slice(range.end.offset)
      state = applySelectedSourceRange({
        ...state,
        workspace: {
          ...state.workspace,
          sourceRevision: state.workspace.sourceRevision + 1,
          files: {
            ...state.workspace.files,
            [range.filePath]: { path: range.filePath, contents: nextSource }
          }
        }
      }, createSourceRangeForSelection({
        source: nextSource,
        mainFilePath: range.filePath,
        selection: { start: range.start.offset, end: range.start.offset + text.length }
      }))
      return { status: 'applied' as const }
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareContentPaste: vi.fn().mockResolvedValue({
          detectedFormat: 'typst',
          plainSource,
          markdownSource: rawSource,
          typstSource: rawSource,
          importedMath: { inline: false, display: false }
        }),
        prepareMarkdownPaste: vi.fn()
      }),
      pasteSession: () => session,
      onPasteSessionChange: (next) => { session = next }
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', rawSource],
      ['text/html', '<div><span>export interface Value { text: string }</span></div>'],
      ['vscode-editor-data', '{"version":1,"mode":"typescript"}']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(paste).toHaveBeenCalledWith(plainSource))
    expect(session).toMatchObject({ activeFormat: 'plain', detectedFormat: 'plain' })

    expect(controller.selectPasteFormat('typst')).toBe(true)
    expect(paste).toHaveBeenLastCalledWith(rawSource)
    expect(session).toMatchObject({ activeFormat: 'typst' })
  })

  test('materializes rich HTML images, skips individual failures, and commits resources atomically', async () => {
    const state = createCaretState('Before ', 7)
    const resource = {
      path: '/untitled/assets/diagram.png',
      kind: 'image' as const,
      contentsBase64: 'iVBORw0K'
    }
    const pasteWithResources = vi.fn(() => ({ status: 'applied' }))
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: '#image("assets/diagram.png", alt: "Diagram"); Missing',
      importedMath: { inline: false, display: false }
    })
    const importRichPasteImages = vi.fn().mockResolvedValue({
      images: [
        { id: 0, status: 'written', resource, relativePath: 'assets/diagram.png' },
        { id: 1, status: 'skipped', reason: 'download-failed' }
      ]
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(vi.fn(), pasteWithResources),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste,
        prepareContentPaste: vi.fn().mockResolvedValue(contentPastePlan({
          text: 'Diagram Missing'
        }))
      }),
      workspacePersistence: {
        importRichPasteImages,
        discardPastedWorkspaceImage: vi.fn()
      } as unknown as NonNullable<Parameters<typeof createEditorClipboardController>[0]['workspacePersistence']>
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'Diagram Missing'],
      ['text/html', '<p><img src="https://example.com/diagram.png" alt="Diagram"> <img src="https://example.com/missing.png" alt="Missing"></p>']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(pasteWithResources).toHaveBeenCalledOnce())
    expect(importRichPasteImages).toHaveBeenCalledWith({
      rootPath: state.workspace.rootPath,
      sourceFilePath: state.workspace.mainFilePath,
      images: [
        { id: 0, url: 'https://example.com/diagram.png' },
        { id: 1, url: 'https://example.com/missing.png' }
      ]
    })
    expect(prepareMarkdownPaste).toHaveBeenCalledWith(expect.objectContaining({
      markdown: '![Diagram](assets/diagram.png) Missing\n'
    }))
    expect(pasteWithResources).toHaveBeenCalledWith(
      '#image("assets/diagram.png", alt: "Diagram"); Missing',
      [resource]
    )
  })

  test('discards downloaded rich HTML images when the paste target becomes stale', async () => {
    let state = createCaretState('Before ', 7)
    let resolveImport!: (value: unknown) => void
    const importRichPasteImages = vi.fn(() => new Promise((resolve) => {
      resolveImport = resolve
    }))
    const discardPastedWorkspaceImage = vi.fn().mockResolvedValue(undefined)
    const resource = {
      path: '/untitled/assets/diagram.png',
      kind: 'image' as const,
      contentsBase64: 'iVBORw0K'
    }
    const prepareMarkdownPaste = vi.fn()
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste
      }),
      workspacePersistence: {
        importRichPasteImages,
        discardPastedWorkspaceImage
      } as unknown as NonNullable<Parameters<typeof createEditorClipboardController>[0]['workspacePersistence']>
    })

    expect(controller.paste({
      mode: 'rich-text',
      payload: {
        plainText: 'Diagram',
        html: '<p><img src="https://example.com/diagram.png" alt="Diagram"></p>'
      }
    })).toBe(true)
    state = createCaretState('Changed', 0)
    resolveImport({
      images: [{
        id: 0,
        status: 'written',
        resource,
        relativePath: 'assets/diagram.png'
      }]
    })

    await vi.waitFor(() => expect(discardPastedWorkspaceImage).toHaveBeenCalledOnce())
    expect(prepareMarkdownPaste).not.toHaveBeenCalled()
    expect(discardPastedWorkspaceImage).toHaveBeenCalledWith({
      rootPath: '/untitled',
      resourcePath: resource.path,
      contentsBase64: resource.contentsBase64
    })
  })

  test('keeps rich image paste inside a Preamble draft without writing resources', async () => {
    const model = createMonacoModel('ab')
    const editor = createMonacoEditor(model, { start: 1, end: 1 })
    const target = registerMonacoCommandTarget(editor, {
      surface: 'preamble',
      getFilePath: () => '/untitled/main.typ'
    })
    target.activate()
    const state = {
      ...createInitialEditorState('ab'),
      activeEditingSurface: 'preamble' as const
    }
    const importRichPasteImages = vi.fn()
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste: vi.fn().mockResolvedValue({
          source: 'Diagram',
          importedMath: { inline: false, display: false }
        })
      }),
      workspacePersistence: {
        importRichPasteImages,
        discardPastedWorkspaceImage: vi.fn()
      } as unknown as NonNullable<Parameters<
        typeof createEditorClipboardController
      >[0]['workspacePersistence']>
    })
    const event = createClipboardEvent('documentPreambleArea', new Map([
      ['text/plain', 'Diagram'],
      ['text/html', '<img src="https://example.com/diagram.png" alt="Diagram">']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(model.value).toBe('aDiagramb'))
    expect(importRichPasteImages).not.toHaveBeenCalled()
    expect(editor.selection).toEqual({ start: 1, end: 8 })
    target.dispose()
  })

  test('keeps an applied Source resource edit when restoring the Monaco selection is no longer possible', async () => {
    const model = createMonacoModel('ab')
    const editor = createMonacoEditor(model, { start: 1, end: 1 })
    const target = registerMonacoCommandTarget(editor, {
      surface: 'source',
      getFilePath: () => '/untitled/main.typ'
    })
    target.activate()
    const state = {
      ...createInitialEditorState('ab'),
      activeEditingSurface: 'source' as const
    }
    const resource = {
      path: '/untitled/assets/diagram.png',
      kind: 'image' as const,
      contentsBase64: 'iVBORw0K'
    }
    const repositorySnapshot = {
      id: 'workspace-test',
      rootPath: state.workspace.rootPath,
      mainFilePath: state.workspace.mainFilePath,
      revision: state.workspace.sourceRevision,
      files: new Map([[
        state.workspace.mainFilePath,
        {
          path: state.workspace.mainFilePath,
          text: { getText: () => model.value },
          version: 0,
          modelVersion: 1
        }
      ]]),
      resources: new Map()
    }
    const applyWorkspaceTextEdit = vi.fn((command: {
      files: Array<{ edits: Array<{ start: number; end: number; insert: string }> }>
    }) => {
      const edit = command.files[0].edits[0]
      model.value = model.value.slice(0, edit.start) + edit.insert + model.value.slice(edit.end)
      target.dispose()
      return {
        status: 'applied' as const,
        snapshot: { ...repositorySnapshot, revision: repositorySnapshot.revision + 1 }
      }
    })
    const discardPastedWorkspaceImage = vi.fn().mockResolvedValue(undefined)
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste: vi.fn().mockResolvedValue({
          source: '#image("assets/diagram.png");',
          importedMath: { inline: false, display: false }
        })
      }),
      workspacePersistence: {
        importRichPasteImages: vi.fn().mockResolvedValue({
          images: [{
            id: 0,
            status: 'written',
            resource,
            relativePath: 'assets/diagram.png'
          }]
        }),
        discardPastedWorkspaceImage
      } as unknown as NonNullable<Parameters<typeof createEditorClipboardController>[0]['workspacePersistence']>,
      sourceRepository: () => ({
        getSnapshot: () => repositorySnapshot,
        applyWorkspaceTextEdit
      } as unknown as ReturnType<NonNullable<Parameters<typeof createEditorClipboardController>[0]['sourceRepository']>>)
    })

    expect(controller.paste({
      mode: 'rich-text',
      payload: {
        plainText: 'Diagram',
        html: '<img src="https://example.com/diagram.png" alt="Diagram">'
      }
    })).toBe(true)
    await vi.waitFor(() => expect(applyWorkspaceTextEdit).toHaveBeenCalledOnce())

    expect(model.value).toBe('a#image("assets/diagram.png");b')
    expect(applyWorkspaceTextEdit).toHaveBeenCalledWith(expect.objectContaining({
      resources: [resource]
    }))
    expect(discardPastedWorkspaceImage).not.toHaveBeenCalled()
  })

  test('pastes into Source through Monaco and selects the complete insertion', () => {
    const model = createMonacoModel('ab')
    const editor = createMonacoEditor(model, { start: 1, end: 1 })
    const target = registerMonacoCommandTarget(editor, {
      surface: 'source',
      getFilePath: () => '/untitled/main.typ'
    })
    target.activate()
    const controller = createEditorClipboardController({
      editorState: () => ({
        ...createInitialEditorState('ab'),
        activeEditingSurface: 'source'
      }),
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence
    })
    const event = createClipboardEvent('sourcePaneShell', new Map([
      ['text/plain', '#let x = 1'],
      ['text/html', '<p><strong>#let x = 1</strong></p>']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    expect(model.value).toBe('a#let x = 1b')
    expect(editor.selection).toEqual({ start: 1, end: 11 })
    expect(editor.focus).toHaveBeenCalledOnce()
    target.dispose()
  })

  test('applies provider-converted Markdown to the captured Source model and selection', async () => {
    const model = createMonacoModel('ab')
    const editor = createMonacoEditor(model, { start: 1, end: 1 })
    const target = registerMonacoCommandTarget(editor, {
      surface: 'source',
      getFilePath: () => '/untitled/main.typ'
    })
    target.activate()
    const state = {
      ...createInitialEditorState('ab'),
      activeEditingSurface: 'source' as const
    }
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: '= Heading',
      importedMath: { inline: false, display: false }
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste
      })
    })

    expect(controller.paste({
      mode: 'markdown',
      payload: { plainText: '# Heading', html: '' }
    })).toBe(true)
    await vi.waitFor(() => expect(model.value).toBe('a= Headingb'))

    expect(prepareMarkdownPaste).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath: '/untitled/main.typ',
      startOffset: 1,
      endOffset: 1,
      markdown: '# Heading',
      mathConversionMode: 'native-typst'
    })
    expect(editor.selection).toEqual({ start: 1, end: 10 })
    target.dispose()
  })

  test('maps converted Markdown through the exact wrapped Lens draft document', async () => {
    const model = createMonacoModel('x')
    const editor = createMonacoEditor(model, { start: 1, end: 1 })
    const target = registerMonacoCommandTarget(editor, { surface: 'lens' })
    target.activate()
    const state = createCaretState('Before After', 'Before '.length)
    const context = createSourceLensLanguageContext({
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
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: '= Heading',
      importedMath: { inline: false, display: false }
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => true,
      sourceLensLanguageContext: () => context,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste
      })
    })

    expect(controller.paste({
      mode: 'markdown',
      payload: { plainText: '# Heading', html: '' }
    })).toBe(true)
    await vi.waitFor(() => expect(model.value).toBe('x= Heading'))

    expect(prepareMarkdownPaste).toHaveBeenCalledWith({
      workspace: {
        ...state.workspace,
        files: {
          ...state.workspace.files,
          [state.workspace.mainFilePath]: {
            path: state.workspace.mainFilePath,
            contents: 'Before #[x]After'
          }
        }
      },
      filePath: state.workspace.mainFilePath,
      startOffset: 'Before #['.length + 1,
      endOffset: 'Before #['.length + 1,
      markdown: '# Heading',
      mathConversionMode: 'native-typst'
    })
    target.dispose()
  })

  test('rejects a converted Markdown result after the Document target changes', async () => {
    let state = createCaretState('Before ', 7)
    let resolvePlan!: (plan: {
      source: string
      importedMath: { inline: boolean; display: boolean }
    }) => void
    const pendingPlan = new Promise<{
      source: string
      importedMath: { inline: boolean; display: boolean }
    }>((resolve) => {
      resolvePlan = resolve
    })
    const prepareMarkdownPaste = vi.fn(() => pendingPlan)
    const paste = vi.fn()
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: documentPasteCommands(paste),
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareMarkdownPaste
      })
    })

    expect(controller.paste({
      mode: 'markdown',
      payload: { plainText: '# Heading', html: '' }
    })).toBe(true)
    state = createCaretState('Changed', 0)
    resolvePlan({
      source: '= Heading',
      importedMath: { inline: false, display: false }
    })
    await Promise.resolve()
    await Promise.resolve()

    expect(paste).not.toHaveBeenCalled()
  })

  test('cuts a Source selection through the same atomic Monaco edit', () => {
    const model = createMonacoModel('abcd')
    const editor = createMonacoEditor(model, { start: 1, end: 3 })
    const target = registerMonacoCommandTarget(editor, { surface: 'source' })
    target.activate()
    const controller = createEditorClipboardController({
      editorState: () => ({
        ...createInitialEditorState('abcd'),
        activeEditingSurface: 'source'
      }),
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence
    })
    const event = createClipboardEvent('sourcePaneShell')

    expect(controller.handleCutCapture(event)).toBe(true)
    expect(event.values.get('text/plain')).toBe('bc')
    expect(model.value).toBe('ad')
    expect(editor.selection).toEqual({ start: 1, end: 1 })
    target.dispose()
  })
})
