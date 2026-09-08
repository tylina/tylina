import { describe, expect, test, vi } from 'vitest'
import { createDocumentFormattingPlan, formatDocumentSource, type DocumentFormattingOptions } from '../../../../../packages/editor/src/source-editor/document-formatting'
import { createInitialEditorState, createSourceRangeForSelection } from '../../../../../packages/editor/src/editor/state'

const edit = { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, newText: 'Formatted' }

describe('Document formatting response boundary', () => {
  test('uses UTF-16 LSP coordinates across Unicode and CRLF', () => {
    expect(createDocumentFormattingPlan('😀\r\n中文', [{ range: {
      start: { line: 1, character: 1 }, end: { line: 1, character: 2 }
    }, newText: '字' }]).edits).toEqual([{ startOffset: 5, endOffset: 6, replacement: '字' }])
  })
  test.each([
    [{ ...edit, range: { start: { line: 8, character: 0 }, end: { line: 8, character: 1 } } }],
    [{ ...edit, range: { start: { line: 0, character: -1 }, end: { line: 0, character: 1 } } }],
    [{ ...edit, range: { start: { line: 0, character: 3 }, end: { line: 0, character: 1 } } }],
    [edit, edit], [edit, { ...edit, newText: null }]
  ].map((response) => ({ response })))('rejects the complete malformed response', ({ response }) => {
    expect(() => createDocumentFormattingPlan('Old', response)).toThrow()
  })
})

for (const stage of ['format', 'validation'] as const) {
  test.each(['edit', 'selection', 'cancel', 'workspace'] as const)(`rejects %s during ${stage}`, async (change) => {
    let state = createInitialEditorState('Old')
    let snapshot = { id: 'current', rootPath: state.workspace.rootPath, mainFilePath: state.workspace.mainFilePath,
      revision: 0, sourceRevision: 0, folders: [], resources: new Map(), files: new Map([[state.workspace.mainFilePath, {
        path: state.workspace.mainFilePath, version: 1, modelVersion: 1, text: { getText: () => 'Old' }
      }]]) }
    let current = true
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const apply = vi.fn()
    const repository = { getSnapshot: () => snapshot, hasActiveComposition: () => false, applyWorkspaceTextEdit: apply }
    let activeRepository = repository
    const requestFormatting = vi.fn(async () => { if (stage === 'format') await gate; return [edit] })
    const validateWorkspace = vi.fn(async () => { if (stage === 'validation') await gate; return { valid: true } })
    const options = { repository: () => activeRepository, getState: () => state, setState: vi.fn(), isCurrent: () => current,
      refinePlan: async (_path: string, plan: unknown) => plan, provider: { validateWorkspace }, session: { syncDocument: async () => {}, whenDocumentReady: async () => true, client: { requestFormatting } }
    } as unknown as DocumentFormattingOptions
    const pending = formatDocumentSource(options)
    await vi.waitFor(() => expect(stage === 'format' ? requestFormatting : validateWorkspace).toHaveBeenCalledOnce())
    if (change === 'edit') snapshot = { ...snapshot, revision: 1 }
    if (change === 'selection') state = { ...state, selectedSourceRange: createSourceRangeForSelection({ source: 'Old',
      mainFilePath: state.workspace.mainFilePath, selection: { start: 1, end: 1 } }) }
    if (change === 'cancel') current = false
    if (change === 'workspace') activeRepository = { ...repository }
    release()
    expect(await pending).toBe(false)
    expect(apply).not.toHaveBeenCalled()
  })
}
