// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest'

import { createEditorClipboardController } from '../../../../../packages/editor/src/clipboard/controller'
import type { DocumentCopySession } from '../../../../../packages/editor/src/clipboard/document-copy-model'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection
} from '../../../../../packages/editor/src/editor/state'
import type { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { TYLINA_TYPST_SOURCE_MIME } from '@tylina/editor-host/clipboard'
import { createClipboardEvent, pasteProvider } from './controller-test-utils'

const mainFilePath = '/untitled/main.typ'
const source = 'Before\n\n#table(columns: 2, [test], [text])\n\nAfter\n'
const start = source.indexOf('test')
const end = source.lastIndexOf('text') + 4
const tableStart = source.indexOf('#table')
const tableEnd = source.indexOf('\n\nAfter')

function selectedState() {
  return applySelectedSourceRange(
    createInitialEditorState(source),
    createSourceRangeForSelection({
      source,
      mainFilePath,
      selection: { start, end }
    })
  )
}

function completeRange() {
  return createSourceRangeForSelection({
    source,
    mainFilePath,
    selection: { start: tableStart, end: tableEnd }
  })!
}

describe('document structural copy controller', () => {
  test('copies exactly first, then rewrites the clipboard only when complete is chosen', async () => {
    const state = selectedState()
    let session: DocumentCopySession | null = null
    const writeSystemClipboard = vi.fn(() => true)
    const standaloneCopyCandidateForSourceRange = vi.fn().mockResolvedValue({
      ...completeRange(),
      clipboardText: 'test\ttext'
    })
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({ standaloneCopyCandidateForSourceRange }),
      copySession: () => session,
      onCopySessionChange: (next) => { session = next },
      writeSystemClipboard
    })
    const event = createClipboardEvent('documentSurface')

    expect(controller.handleCopyCapture(event)).toBe(true)
    expect(event.values.get('text/plain')).toBe('test], [text')
    expect(event.values.get(TYLINA_TYPST_SOURCE_MIME)).toBe('test], [text')
    await vi.waitFor(() => expect(session).toMatchObject({
      activeChoice: 'exact',
      exact: { source: 'test], [text', plainText: 'test], [text' },
      complete: {
        source: '#table(columns: 2, [test], [text])',
        plainText: 'test\ttext'
      }
    }))
    expect(standaloneCopyCandidateForSourceRange).toHaveBeenCalledWith({
      workspace: expect.objectContaining({ sourceRevision: state.workspace.sourceRevision }),
      filePath: mainFilePath,
      startOffset: start,
      endOffset: end
    })

    expect(controller.selectCopyChoice('complete')).toBe(true)
    expect(writeSystemClipboard).toHaveBeenCalledWith(
      '#table(columns: 2, [test], [text])',
      'test\ttext'
    )
    expect(session).toBeNull()
  })

  test('dismisses the picker after rewriting the exact representation', () => {
    const state = selectedState()
    let session: DocumentCopySession | null = {
      filePath: mainFilePath,
      start,
      end,
      sourceRevision: state.workspace.sourceRevision,
      activeChoice: 'exact',
      exact: { source: 'test], [text', plainText: 'test], [text' },
      complete: {
        source: '#table(columns: 2, [test], [text])',
        plainText: 'test\ttext'
      }
    }
    const writeSystemClipboard = vi.fn(() => true)
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({}),
      copySession: () => session,
      onCopySessionChange: (next) => { session = next },
      writeSystemClipboard
    })

    expect(controller.selectCopyChoice('exact')).toBe(true)
    expect(writeSystemClipboard).toHaveBeenCalledWith(
      'test], [text',
      'test], [text'
    )
    expect(session).toBeNull()
  })

  test('offers a complete quote while retaining an already selected heading', async () => {
    const quoteSource = '== 随手记\n\n#quote(block: true)[\n  好的内容\n]\n\nAfter\n'
    const quoteStart = quoteSource.indexOf('== 随手记')
    const quoteSelectionEnd = quoteSource.indexOf('好的内') + '好的内'.length
    const quoteEnd = quoteSource.indexOf('\n]\n\nAfter') + 2
    const quoteState = applySelectedSourceRange(
      createInitialEditorState(quoteSource),
      createSourceRangeForSelection({
        source: quoteSource,
        mainFilePath,
        selection: { start: quoteStart, end: quoteSelectionEnd }
      })
    )
    let session: DocumentCopySession | null = null
    const controller = createEditorClipboardController({
      editorState: () => quoteState,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        standaloneCopyCandidateForSourceRange: vi.fn(async () =>
          createSourceRangeForSelection({
            source: quoteSource,
            mainFilePath,
            selection: { start: quoteStart, end: quoteEnd }
          }))
      }),
      copySession: () => session,
      onCopySessionChange: (next) => { session = next }
    })

    expect(controller.handleCopyCapture(createClipboardEvent('documentSurface'))).toBe(true)
    await vi.waitFor(() => expect(session).toMatchObject({
      exact: { source: '== 随手记\n\n#quote(block: true)[\n  好的内' },
      complete: { source: '== 随手记\n\n#quote(block: true)[\n  好的内容\n]' }
    }))
  })

  test('drops a delayed candidate after the source revision changes', async () => {
    let resolveCandidate: (candidate: ReturnType<typeof completeRange>) => void = () => undefined
    const candidatePromise = new Promise<ReturnType<typeof completeRange>>((resolve) => {
      resolveCandidate = resolve
    })
    let state = selectedState()
    let session: DocumentCopySession | null = null
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        standaloneCopyCandidateForSourceRange: vi.fn(() => candidatePromise)
      }),
      copySession: () => session,
      onCopySessionChange: (next) => { session = next }
    })

    expect(controller.handleCopyCapture(createClipboardEvent('documentSurface'))).toBe(true)
    state = {
      ...state,
      workspace: {
        ...state.workspace,
        sourceRevision: state.workspace.sourceRevision + 1
      }
    }
    resolveCandidate(completeRange())
    await Promise.resolve()
    await Promise.resolve()
    expect(session).toBeNull()
  })

  test('cuts exact source without requesting or showing an alternative structure', () => {
    const state = selectedState()
    let session: DocumentCopySession | null = null
    const cutDocumentSelection = vi.fn(() => true)
    const writeSystemClipboard = vi.fn(() => true)
    const standaloneCopyCandidateForSourceRange = vi.fn()
    const controller = createEditorClipboardController({
      editorState: () => state,
      sourceCommands: {} as DocumentSourceCommands,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({ standaloneCopyCandidateForSourceRange }),
      copySession: () => session,
      onCopySessionChange: (next) => { session = next },
      writeSystemClipboard,
      cutDocumentSelection
    })

    expect(controller.cutDocumentSelection()).toBe(true)
    expect(writeSystemClipboard).toHaveBeenCalledWith('test], [text', 'test], [text')
    expect(cutDocumentSelection).toHaveBeenCalledOnce()
    expect(standaloneCopyCandidateForSourceRange).not.toHaveBeenCalled()
    expect(session).toBeNull()
  })
})
