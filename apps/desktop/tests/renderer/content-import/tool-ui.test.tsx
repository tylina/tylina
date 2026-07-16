// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContentImportTool } from '../../../src/renderer/src/content-import/tool-ui'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection
} from '../../../src/renderer/src/editor/state'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('content import tool', () => {
  let container: HTMLDivElement | null = null

  afterEach(() => {
    container?.remove()
    container = null
  })

  test('converts with the provider, compiles a real preview workspace, and inserts the active candidate', async () => {
    const source = 'Before '
    const initial = createInitialEditorState(source)
    const state = applySelectedSourceRange(initial, createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: source.length, end: source.length }
    }))
    const prepareContentPaste = vi.fn().mockResolvedValue({
      detectedFormat: 'markdown',
      plainSource: '\\# Heading',
      markdownSource: '= Heading',
      typstSource: '# Heading',
      importedMath: { inline: false, display: false }
    })
    const compileToSvgPages = vi.fn().mockResolvedValue([{
      pageIndex: 0,
      pageSize: { width: 100, height: 140 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140"></svg>'
    }])
    const onInsert = vi.fn(() => true)
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <ContentImportTool
          state={state}
          documentIntelligence={{
            prepareContentPaste,
            prepareMarkdownPaste: vi.fn(),
            compileToSvgPages
          } as never}
          locale="en"
          mathConversionMode="native-typst"
          onClose={vi.fn()}
          onInsert={onInsert}
        />
      )
    })

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value'
      )?.set
      valueSetter?.call(textarea, '# Heading')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })

    await vi.waitFor(() => expect(prepareContentPaste).toHaveBeenCalledOnce())
    expect(prepareContentPaste).toHaveBeenCalledWith(expect.objectContaining({
      mathConversionMode: 'native-typst'
    }))
    await vi.waitFor(() => expect(compileToSvgPages).toHaveBeenCalledOnce())
    const formatSelect = container.querySelector(
      '.contentImportFormatSelect select'
    ) as HTMLSelectElement
    expect(formatSelect.value).toBe('auto')
    expect(formatSelect.selectedOptions[0].textContent).toBe('Auto · Markdown')
    expect(Array.from(formatSelect.options).map((option) => option.textContent)).toEqual([
      'Auto · Markdown',
      'Plain Text',
      'Markdown',
      'Typst',
      'HTML',
      'TeX',
      'RTF',
      'MathML'
    ])
    expect(Array.from(formatSelect.options).every((option) => !option.disabled)).toBe(true)
    expect(Array.from(container.querySelectorAll('.editorToolResultTabs [role="tab"]'))
      .map((tab) => tab.textContent)).toEqual([
      'Preview',
      'Source'
    ])
    expect(compileToSvgPages).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: {
            path: state.workspace.mainFilePath,
            contents: 'Before = Heading'
          }
        })
      })
    })

    const blankPreview = container.querySelector(
      '.editorToolBlankDocumentOption input'
    ) as HTMLInputElement
    await act(async () => blankPreview.click())
    await vi.waitFor(() => expect(compileToSvgPages).toHaveBeenCalledTimes(2))
    expect(compileToSvgPages).toHaveBeenLastCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: {
            path: state.workspace.mainFilePath,
            contents: '= Heading'
          }
        })
      })
    })

    const insert = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Insert'))
    await vi.waitFor(() => expect(insert?.disabled).toBe(false))
    act(() => insert?.click())
    expect(onInsert).toHaveBeenCalledWith('= Heading', [])
    act(() => root.unmount())
  })

  test('converts and previews against a captured Source caret without a Document selection', async () => {
    const source = 'Before'
    const initial = createInitialEditorState(source)
    const state = {
      ...initial,
      mode: 'split' as const,
      activeEditingSurface: 'source' as const,
      selectedSourceRange: null
    }
    const prepareContentPaste = vi.fn().mockResolvedValue({
      detectedFormat: 'markdown',
      plainSource: '\\# Heading',
      markdownSource: '= Heading',
      typstSource: '# Heading',
      importedMath: { inline: false, display: false }
    })
    const compileToSvgPages = vi.fn().mockResolvedValue([])
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <ContentImportTool
          state={state}
          target={{
            surface: 'source',
            filePath: state.workspace.mainFilePath,
            startOffset: 3,
            endOffset: 3,
            expectedSource: source,
            expectedRevision: state.workspace.sourceRevision
          }}
          documentIntelligence={{
            prepareContentPaste,
            prepareMarkdownPaste: vi.fn(),
            compileToSvgPages
          } as never}
          locale="en"
          onClose={vi.fn()}
          onInsert={vi.fn(() => true)}
        />
      )
    })

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value'
      )?.set
      valueSetter?.call(textarea, '# Heading')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })

    await vi.waitFor(() => expect(prepareContentPaste).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: state.workspace.mainFilePath,
        startOffset: 3,
        endOffset: 3
      })
    ))
    await vi.waitFor(() => expect(compileToSvgPages).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: {
            path: state.workspace.mainFilePath,
            contents: 'Bef= Headingore'
          }
        })
      })
    }))
    act(() => root.unmount())
  })

  test('keeps clipboard representations as source tabs and prefers exact code-editor text', async () => {
    const initial = createInitialEditorState('')
    const state = applySelectedSourceRange(initial, createSourceRangeForSelection({
      source: '',
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    }))
    const prepareContentPaste = vi.fn().mockResolvedValue({
      detectedFormat: 'plain',
      plainSource: 'Heading',
      markdownSource: 'Heading',
      typstSource: 'Heading',
      importedMath: { inline: false, display: false }
    })
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: '= Heading',
      importedMath: { inline: false, display: false }
    })
    const compileToSvgPages = vi.fn().mockResolvedValue([{
      pageIndex: 0,
      pageSize: { width: 100, height: 140 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140"></svg>'
    }])
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <ContentImportTool
          state={state}
          documentIntelligence={{
            prepareContentPaste,
            prepareMarkdownPaste,
            compileToSvgPages
          } as never}
          locale="en"
          readClipboard={vi.fn().mockResolvedValue({
            plainText: 'Heading',
            html: '<h1>Heading</h1>',
            codeEditor: true,
            codeEditorLanguage: 'typescript',
            representations: [
              { mimeType: 'text/plain', text: 'Heading' },
              { mimeType: 'text/html', text: '<h1>Heading</h1>' },
              {
                mimeType: 'application/vnd.code.copymetadata',
                text: '{"providerCopyMimeTypes":[]}'
              },
              { mimeType: 'vscode-editor-data', text: '{"mode":"plaintext"}' }
            ]
          })}
          onClose={vi.fn()}
          onInsert={vi.fn(() => true)}
        />
      )
    })

    const pasteClipboard = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Paste clipboard contents'))
    await act(async () => pasteClipboard?.click())

    await vi.waitFor(() => expect(prepareContentPaste).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Heading' })
    ))
    await vi.waitFor(() => expect(compileToSvgPages).toHaveBeenCalled())
    expect(Array.from(container.querySelectorAll('.contentImportSourceTabButton'))
      .map((button) => button.textContent)).toEqual([
      'text/plain',
      'text/html',
      'application/vnd.code.copymetadata',
      'vscode-editor-data'
    ])
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value)
      .toBe('Heading')
    expect((container.querySelector('.contentImportFormatSelect select') as HTMLSelectElement).value)
      .toBe('plain')
    expect(container.querySelectorAll('.contentImportResultPane')).toHaveLength(1)
    const previewTab = Array.from(container.querySelectorAll('[role="tab"]'))
      .find((button) => button.textContent?.includes('Preview'))
    expect(previewTab?.getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('.contentImportConvertedSource')).toBeNull()
    const htmlSource = Array.from(container.querySelectorAll('.contentImportSourceTabButton'))
      .find((button) => button.textContent === 'text/html') as HTMLButtonElement
    act(() => htmlSource.click())
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value)
      .toBe('<h1>Heading</h1>')
    await vi.waitFor(() => expect(prepareContentPaste).toHaveBeenCalledWith(
      expect.objectContaining({ text: '<h1>Heading</h1>' })
    ))
    await vi.waitFor(() => expect(
      (container?.querySelector('.contentImportFormatSelect select') as HTMLSelectElement).value
    ).toBe('html'))

    const convertedSource = Array.from(container.querySelectorAll('[role="tab"]'))
      .find((button) => button.textContent?.includes('Source')) as HTMLButtonElement
    act(() => convertedSource.click())
    expect(container.querySelector('.contentImportConvertedSource')?.textContent?.trim())
      .toBe('= Heading')

    const plainSource = Array.from(container.querySelectorAll('.contentImportSourceTabButton'))
      .find((button) => button.textContent === 'text/plain') as HTMLButtonElement
    act(() => plainSource.click())
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Heading')
    await vi.waitFor(() => expect(
      (container?.querySelector('.contentImportFormatSelect select') as HTMLSelectElement).value
    ).toBe('plain'))

    const formatSelect = container.querySelector(
      '.contentImportFormatSelect select'
    ) as HTMLSelectElement
    act(() => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        'value'
      )?.set
      valueSetter?.call(formatSelect, 'html')
      formatSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await vi.waitFor(() => expect(prepareMarkdownPaste).toHaveBeenCalledTimes(2))
    expect(formatSelect.value).toBe('html')
    act(() => root.unmount())
  })

  test('creates and closes source tabs while always retaining one editable source', () => {
    const initial = createInitialEditorState('')
    const state = applySelectedSourceRange(initial, createSourceRangeForSelection({
      source: '',
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    }))
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <ContentImportTool
          state={state}
          documentIntelligence={{
            prepareContentPaste: vi.fn(),
            prepareMarkdownPaste: vi.fn(),
            compileToSvgPages: vi.fn()
          } as never}
          locale="en"
          onClose={vi.fn()}
          onInsert={vi.fn(() => true)}
        />
      )
    })

    const newSource = container.querySelector('[aria-label="New source"]') as HTMLButtonElement
    act(() => newSource.click())
    expect(container.querySelectorAll('.contentImportSourceTab')).toHaveLength(2)

    const closeButtons = (): HTMLButtonElement[] =>
      Array.from(container?.querySelectorAll('.contentImportSourceTabClose') ?? []) as HTMLButtonElement[]
    act(() => closeButtons()[0].click())
    act(() => closeButtons()[0].click())
    expect(container?.querySelectorAll('.contentImportSourceTab')).toHaveLength(1)
    expect(container?.querySelector('.contentImportSourceTabButton')?.textContent).toBe('Untitled')
    expect((container?.querySelector('textarea') as HTMLTextAreaElement).value).toBe('')
    act(() => root.unmount())
  })

  test('loads every clipboard representation when pasting into an empty source', async () => {
    const initial = createInitialEditorState('')
    const state = applySelectedSourceRange(initial, createSourceRangeForSelection({
      source: '',
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    }))
    const readClipboard = vi.fn().mockResolvedValue({
      plainText: 'Exact source',
      html: '<strong>Exact source</strong>',
      codeEditor: true,
      representations: [
        { mimeType: 'text/plain', text: 'Exact source' },
        { mimeType: 'text/html', text: '<strong>Exact source</strong>' }
      ]
    })
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <ContentImportTool
          state={state}
          documentIntelligence={{
            prepareContentPaste: vi.fn().mockResolvedValue({
              detectedFormat: 'plain',
              plainSource: 'Exact source',
              markdownSource: 'Exact source',
              typstSource: 'Exact source',
              importedMath: { inline: false, display: false }
            }),
            prepareMarkdownPaste: vi.fn(),
            compileToSvgPages: vi.fn().mockResolvedValue([])
          } as never}
          locale="en"
          readClipboard={readClipboard}
          onClose={vi.fn()}
          onInsert={vi.fn(() => true)}
        />
      )
    })

    const paste = new Event('paste', { bubbles: true, cancelable: true })
    act(() => {
      container?.querySelector('textarea')?.dispatchEvent(paste)
    })

    expect(paste.defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(readClipboard).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(
      Array.from(container?.querySelectorAll('.contentImportSourceTabButton') ?? [])
        .map((button) => button.textContent)
    ).toEqual(['text/plain', 'text/html']))
    expect((container?.querySelector('textarea') as HTMLTextAreaElement).value)
      .toBe('Exact source')
    act(() => root.unmount())
  })

  test('keeps RTF as a selectable source format and converts it through the semantic parser', async () => {
    const initial = createInitialEditorState('')
    const state = applySelectedSourceRange(initial, createSourceRangeForSelection({
      source: '',
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    }))
    const rtf = '{\\rtf1\\ansi \\b Bold\\b0 and \\i italic\\i0}'
    const prepareMarkdownPaste = vi.fn().mockResolvedValue({
      source: '#strong[Bold] and #emph[italic]',
      importedMath: { inline: false, display: false }
    })
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <ContentImportTool
          state={state}
          documentIntelligence={{
            prepareContentPaste: vi.fn().mockResolvedValue({
              detectedFormat: 'plain',
              plainSource: rtf,
              markdownSource: rtf,
              typstSource: rtf,
              texSource: rtf,
              importedMath: { inline: false, display: false }
            }),
            prepareMarkdownPaste,
            compileToSvgPages: vi.fn().mockResolvedValue([])
          } as never}
          locale="en"
          readClipboard={vi.fn().mockResolvedValue({
            plainText: 'Bold and italic',
            html: '',
            rtf,
            representations: [
              { mimeType: 'text/plain', text: 'Bold and italic' },
              { mimeType: 'text/rtf', text: rtf }
            ]
          })}
          onClose={vi.fn()}
          onInsert={vi.fn(() => true)}
        />
      )
    })

    const pasteClipboard = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Paste clipboard contents'))
    await act(async () => pasteClipboard?.click())

    await vi.waitFor(() => expect(
      Array.from(container?.querySelectorAll('.contentImportSourceTabButton') ?? [])
        .map((button) => button.textContent)
    ).toEqual(['text/plain', 'text/rtf']))
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value)
      .toBe('Bold and italic')
    expect(
      (container.querySelector('.contentImportFormatSelect select') as HTMLSelectElement).value
    ).not.toBe('rtf')

    const rtfSource = Array.from(container.querySelectorAll('.contentImportSourceTabButton'))
      .find((button) => button.textContent === 'text/rtf') as HTMLButtonElement
    act(() => rtfSource.click())
    await vi.waitFor(() => expect(
      (container?.querySelector('.contentImportFormatSelect select') as HTMLSelectElement).value
    ).toBe('rtf'))
    await vi.waitFor(() => expect(prepareMarkdownPaste).toHaveBeenCalledWith(
      expect.objectContaining({ markdown: expect.stringContaining('**Bold**') })
    ))
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe(rtf)
    act(() => root.unmount())
  })
})
