import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  bindSourceEditorDocumentToModel,
  createSourceEditorDocument,
  createSourceEditorDraftDocument,
  createSourceEditorInsertionRequestKey,
  createSourceEditorNativeSelection,
  lspPositionToSourceOffset,
  lspRangeToSourceSelection,
  sourceOffsetToLspPosition,
  sourceSelectionToLspRange
} from '../../../../../packages/editor/src/source-editor/model'

describe('source editor model', () => {
  test('keeps insertion request identities separate across editor tools', () => {
    expect(createSourceEditorInsertionRequestKey({ owner: 'symbol-palette', id: 1 }))
      .not.toBe(createSourceEditorInsertionRequestKey({ owner: 'quiver', id: 1 }))
  })

  test('creates a stable draft Typst document model from a timestamped draft workspace', () => {
    const workspace = createWorkspaceState({
      rootPath: '/drafts/20260706-154530',
      mainFilePath: '/drafts/20260706-154530/main.typ',
      files: {
        '/drafts/20260706-154530/main.typ': '= Draft\n'
      }
    })

    expect(createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })).toEqual({
      filePath: '/drafts/20260706-154530/main.typ',
      uri: 'untitled:///drafts/20260706-154530/main.typ',
      languageId: 'typst',
      version: 1,
      text: '= Draft\n'
    })
  })

  test('creates a stable untitled Typst document model from workspace state', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= 标题\nEnglish 😀 text\n'
      }
    })

    expect(createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })).toEqual({
      filePath: '/untitled/main.typ',
      uri: 'untitled:///main.typ',
      languageId: 'typst',
      version: 1,
      text: '= 标题\nEnglish 😀 text\n'
    })
  })

  test('opens managed Markdown with its Monaco language mode', () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': '= Main\n',
        '/workspace/README.md': '# Notes\n中文 😀\n'
      }
    })

    expect(createSourceEditorDocument({
      workspace,
      filePath: '/workspace/README.md'
    })).toEqual({
      filePath: '/workspace/README.md',
      uri: 'file:///workspace/README.md',
      languageId: 'markdown',
      version: 1,
      text: '# Notes\n中文 😀\n'
    })
  })

  test('selects built-in Monaco language modes without attaching Typst semantics', () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': '= Main\n',
        '/workspace/data.json': '{"answer": 42}\n',
        '/workspace/notes.txt': 'plain text\n'
      }
    })

    expect(createSourceEditorDocument({
      workspace,
      filePath: '/workspace/data.json'
    }).languageId).toBe('json')
    expect(createSourceEditorDocument({
      workspace,
      filePath: '/workspace/notes.txt'
    }).languageId).toBe('plaintext')
  })

  test('uses the attached Monaco model text and monotonic document version for LSP sync', () => {
    const document = {
      filePath: '/untitled/main.typ',
      uri: 'untitled:///main.typ',
      languageId: 'typst' as const,
      version: 1,
      text: '= Old\n'
    }

    expect(bindSourceEditorDocumentToModel(document, {
      uri: { toString: () => 'untitled:/main.typ' },
      getValue: () => '= New\n',
      getVersionId: () => 9
    })).toEqual({
      ...document,
      version: 9,
      text: '= New\n'
    })
  })

  test('rejects binding a source document to a different Monaco resource', () => {
    const document = {
      filePath: '/untitled/main.typ',
      uri: 'untitled:///main.typ',
      languageId: 'typst' as const,
      version: 1,
      text: ''
    }

    expect(() => bindSourceEditorDocumentToModel(document, {
      uri: { toString: () => 'untitled:///other.typ' },
      getValue: () => '',
      getVersionId: () => 1
    })).toThrow('model URI does not match document')
  })

  test('maps source offsets to zero-based UTF-16 LSP positions', () => {
    const text = 'A中😀B\n第二行 English'

    expect(sourceOffsetToLspPosition(text, 0)).toEqual({ line: 0, character: 0 })
    expect(sourceOffsetToLspPosition(text, 'A中😀'.length)).toEqual({
      line: 0,
      character: 4
    })
    expect(sourceOffsetToLspPosition(text, text.indexOf('English'))).toEqual({
      line: 1,
      character: '第二行 '.length
    })
  })

  test('maps zero-based UTF-16 LSP positions back to source offsets', () => {
    const text = 'A中😀B\n第二行 English'

    expect(lspPositionToSourceOffset(text, { line: 0, character: 4 })).toBe('A中😀'.length)
    expect(lspPositionToSourceOffset(text, { line: 1, character: 2 })).toBe(
      text.indexOf('第') + '第二'.length
    )
    expect(lspPositionToSourceOffset(text, { line: 99, character: 99 })).toBe(text.length)
  })

  test('round-trips source selections and LSP ranges across CJK and emoji', () => {
    const text = 'Intro 😀 line\n中文 mixed English\n'
    const selection = {
      start: text.indexOf('😀'),
      end: text.indexOf('English') + 'English'.length
    }

    const range = sourceSelectionToLspRange(text, selection)

    expect(range).toEqual({
      start: { line: 0, character: 'Intro '.length },
      end: { line: 1, character: '中文 mixed English'.length }
    })
    expect(lspRangeToSourceSelection(text, range)).toEqual(selection)
  })

  test('creates a lens draft document and maps lens-local selection into workspace source', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'Before #rect(width: 20pt) after'
      }
    })
    const document = createSourceEditorDocument({
      workspace,
      filePath: workspace.mainFilePath
    })
    const expressionStart = document.text.indexOf('#rect')
    const expressionEnd = document.text.indexOf(' after')
    const draft = createSourceEditorDraftDocument({
      document,
      replaceRange: { start: expressionStart, end: expressionEnd },
      value: '#rect(width: 30pt)[中文]',
      selection: { start: '#rect(width: '.length, end: '#rect(width: 30pt)'.length },
      version: 7
    })

    expect(draft.document).toEqual({
      ...document,
      version: 7,
      text: 'Before #rect(width: 30pt)[中文] after'
    })
    expect(draft.sourceSelection).toEqual({
      start: expressionStart + '#rect(width: '.length,
      end: expressionStart + '#rect(width: 30pt)'.length
    })
    expect(sourceSelectionToLspRange(draft.document.text, draft.sourceSelection)).toEqual({
      start: { line: 0, character: expressionStart + '#rect(width: '.length },
      end: { line: 0, character: expressionStart + '#rect(width: 30pt)'.length }
    })
  })

  test('keeps the Monaco native selection when Source is the active editor', () => {
    expect(
      createSourceEditorNativeSelection({
        sourceSelection: { start: 4, end: 12 },
        isActive: true
      })
    ).toEqual({ start: 4, end: 12 })
  })

  test('does not modify Monaco native selection when Source only mirrors Document selection', () => {
    expect(
      createSourceEditorNativeSelection({
        sourceSelection: { start: 4, end: 12 },
        isActive: false
      })
    ).toBeNull()
  })

  test('keeps a mirrored collapsed caret in passive decorations only', () => {
    expect(
      createSourceEditorNativeSelection({
        sourceSelection: { start: 8, end: 8 },
        isActive: false
      })
    ).toBeNull()
  })
})
