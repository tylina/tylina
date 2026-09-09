import { createWorkspaceState } from '@tylina/document-intelligence'
import { describe, expect, test, vi } from 'vitest'

import {
  loadTinymistSymbols,
  resolveTinymistSymbolInsertion,
  resolveTinymistSymbolInsertionText
} from '../../../../../packages/editor/src/symbols/language-service'
import type { SourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'
import { createSourceEditorDocument } from '../../../../../packages/editor/src/source-editor/model'

describe('symbol palette Tinymist bridge', () => {
  test('loads real symbol resources through tinymist.getResources', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': '= Title\n' }
    })
    const session = createSession({ symbols: [
      { id: 'sym.alpha', category: 'greek', value: 'α' }
    ] })

    await expect(loadTinymistSymbols({ session, workspace })).resolves.toEqual([
      { id: 'sym.alpha', category: 'greek', value: 'α' }
    ])
    expect(session.executeSyncedCommand).toHaveBeenCalledWith(expect.objectContaining({
      workspace,
      command: 'tinymist.getResources',
      args: ['/symbols']
    }))
  })

  test('asks Tinymist for the syntax mode at the exact source offset', async () => {
    const source = '= Title\n$ x $\n'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': source }
    })
    const session = createSession([{ mode: 'math' }])

    await expect(resolveTinymistSymbolInsertion({
      session,
      workspace,
      filePath: workspace.mainFilePath,
      startOffset: source.indexOf('x'),
      endOffset: source.indexOf('x') + 1,
      symbol: { id: 'sym.alpha', category: 'greek', value: 'α' },
      prepareSourceEdit: keepCandidateReplacement
    })).resolves.toBe('alpha')

    expect(session.executeSyncedCommand).toHaveBeenCalledWith(expect.objectContaining({
      command: 'tinymist.interactCodeContext',
      args: [expect.objectContaining({
        query: [{ kind: 'modeAt', position: { line: 1, character: 2 } }]
      })]
    }))
  })

  test('resolves a Lens-local symbol against the exact draft document', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': '$ x $' }
    })
    const originalDocument = createSourceEditorDocument({
      workspace,
      filePath: workspace.mainFilePath
    })
    const document = {
      ...originalDocument,
      version: originalDocument.version + 1,
      text: '$  $'
    }
    const session = createSession([{ mode: 'math' }])

    await expect(resolveTinymistSymbolInsertionText({
      session,
      workspace,
      document,
      startOffset: 2,
      endOffset: 2,
      symbol: { id: 'sym.alpha', category: 'greek', value: 'α' }
    })).resolves.toBe('alpha')

    expect(session.executeSyncedCommand).toHaveBeenCalledWith(expect.objectContaining({
      document,
      command: 'tinymist.interactCodeContext'
    }))
  })

  test('uses syntax mode work started while the palette is opening', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': '$  $' }
    })
    const document = createSourceEditorDocument({
      workspace,
      filePath: workspace.mainFilePath
    })
    const session = createSession([{ mode: 'markup' }])

    await expect(resolveTinymistSymbolInsertionText({
      session,
      workspace,
      document,
      startOffset: 2,
      endOffset: 2,
      symbol: { id: 'sym.alpha', category: 'greek', value: 'α' },
      syntaxMode: Promise.resolve('math')
    })).resolves.toBe('alpha')

    expect(session.executeSyncedCommand).not.toHaveBeenCalled()
  })

  test('terminates a markup symbol without inserting visible whitespace', async () => {
    const source = '中文\n'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': source }
    })

    await expect(resolveTinymistSymbolInsertion({
      session: createSession([{ mode: 'markup' }]),
      workspace,
      filePath: workspace.mainFilePath,
      startOffset: 1,
      endOffset: 1,
      symbol: { id: 'sym.alpha', category: 'greek', value: 'α' },
      prepareSourceEdit: async (request) => ({ replacement: request.replacement })
    })).resolves.toBe('#sym.alpha;')
  })

  test('preserves a following newline accepted by the source edit planner', async () => {
    const source = '中\n'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': source }
    })

    await expect(resolveTinymistSymbolInsertion({
      session: createSession([{ mode: 'markup' }]),
      workspace,
      filePath: workspace.mainFilePath,
      startOffset: 1,
      endOffset: 1,
      symbol: { id: 'sym.alpha', category: 'greek', value: 'α' },
      prepareSourceEdit: keepCandidateReplacement
    })).resolves.toBe('#sym.alpha;')
  })

  test('separates a math symbol from identifiers on both sides', async () => {
    const source = '$xy$'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': source }
    })

    await expect(resolveTinymistSymbolInsertion({
      session: createSession([{ mode: 'math' }]),
      workspace,
      filePath: workspace.mainFilePath,
      startOffset: 2,
      endOffset: 2,
      symbol: { id: 'sym.alpha', category: 'greek', value: 'α' },
      prepareSourceEdit: keepCandidateReplacement
    })).resolves.toBe(' alpha ')
  })
})

async function keepCandidateReplacement(request: { replacement: string }) {
  return { replacement: request.replacement }
}

function createSession(response: unknown): SourceEditorLanguageServiceSession {
  const executeSyncedCommand = vi.fn(async () => response) as unknown as
    SourceEditorLanguageServiceSession['executeSyncedCommand']
  return {
    client: {} as never,
    supportsCompletionItemResolve: () => false,
    whenDocumentReady: vi.fn(async () => true),
    syncDocument: vi.fn(),
    requestEphemeralCompletion: vi.fn(),
    exportDocument: vi.fn(),
    executeSyncedCommand,
    requestSyncedDocumentSymbols: vi.fn(),
    requestSyncedWorkspaceSymbols: vi.fn(),
    requestSyncedFileRename: vi.fn(),
    closeDocument: vi.fn(),
    closeWorkspaceDocuments: vi.fn(),
    dispose: vi.fn()
  }
}
