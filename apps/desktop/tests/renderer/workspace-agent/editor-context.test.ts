import { expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { createInitialEditorState } from '../../../../../packages/editor/src/editor/initial-state'
import { createSourceRangeForSelection } from '../../../../../packages/editor/src/editor/source-pane'
import { readTylinaEditorContext } from '../../../../../packages/editor/src/document-tools/editor-context'
import { normalizeEditorContext } from '@tylina/editor-host/editor-context'
import type { WorkspaceSourceSnapshot } from '../../../../../packages/editor/src/editor/source-repository/types'

const hash = async (text: string) => createHash('sha256').update(text).digest('hex')
test('mainless Source context uses the live model, rejects stale bytes and never leaks the retained Document', async () => {
  const state = createInitialEditorState('Previous workspace')
  state.mode = 'split'
  const path = '/notes/notes.txt', text = 'Notes 中文\r\n'
  const canonical: WorkspaceSourceSnapshot = { id: 'notes', rootPath: '/notes', mainFilePath: null,
    revision: 2, sourceRevision: 2, folders: [], resources: new Map(), files: new Map([[path,
      { path, version: 1, modelVersion: 1, text: { getText: () => text } }]]) }
  const monaco = { surface: 'source' as const, filePath: path, value: text, start: 6, end: 8 }
  expect(await readTylinaEditorContext(state, monaco, null, hash, canonical)).toMatchObject({
    mainFile: null, activeFile: 'notes.txt', surface: 'source', revision: 2, selectionStatus: 'available',
    selection: { file: 'notes.txt', text: '中文', sourceSha256: await hash(text) }
  })
  expect((await readTylinaEditorContext(state, { ...monaco, value: 'Old' }, null, hash, canonical)).selection).toBeNull()
  expect((await readTylinaEditorContext(state, { ...monaco, filePath: '/other/notes.txt' }, null, hash, canonical)).activeFile).toBeNull()
  state.mode = 'document'
  expect((await readTylinaEditorContext(state, monaco, null, hash, canonical)).selection).toBeNull()
})
test('a mainless workspace never exposes the retained Document view or selection from another workspace', async () => {
  const state = createInitialEditorState('Private previous document')
  const canonical: WorkspaceSourceSnapshot = { id: 'empty', rootPath: '/new-project', mainFilePath: null,
    revision: 7, sourceRevision: 7, files: new Map(), resources: new Map(), folders: [] }
  const context = await readTylinaEditorContext(state, null, null, hash, canonical)
  expect(context).toMatchObject({ mainFile: null, activeFile: null, revision: 7, selectionStatus: 'none', selection: null })
  expect(normalizeEditorContext(context)).toEqual(context)
})
test('Document context uses canonical source ranges and carries a hash suitable for precise edits', async () => {
  const state = createInitialEditorState()
  const filePath = state.workspace.mainFilePath
  const source = state.workspace.files[filePath]!.contents
  state.selectedSourceRange = createSourceRangeForSelection({ source, mainFilePath: filePath, selection: { start: 1, end: 5 } })
  const context = await readTylinaEditorContext(state, null, null, hash)
  expect(context.selection).toMatchObject({ kind: 'source', start: 1, end: 5, text: source.slice(1, 5), sourceSha256: await hash(source) })
  expect(normalizeEditorContext(context)).toEqual(context)
})

test('Source context survives chat focus, rejects another file or outdated model and preserves caret', async () => {
  const state = createInitialEditorState()
  state.activeEditingSurface = 'source'; state.mode = 'split'
  const filePath = state.activeSourceFilePath
  const value = state.workspace.files[filePath]!.contents
  const monaco = { surface: 'source' as const, filePath, value, start: 2, end: 2 }
  expect((await readTylinaEditorContext(state, monaco, null, hash)).selection).toMatchObject({ start: 2, end: 2, text: '' })
  expect((await readTylinaEditorContext(state, { ...monaco, value: 'old' }, null, hash)).selectionStatus).toBe('unavailable')
  expect((await readTylinaEditorContext(state, { ...monaco, filePath: '/other/main.typ' }, null, hash)).selection).toBeNull()
})

test('Lens selections are explicit draft offsets, never a hash-authorized canonical edit', async () => {
  const state = createInitialEditorState(), filePath = state.activeSourceFilePath
  const source = state.workspace.files[filePath]!.contents
  const range = createSourceRangeForSelection({ source, mainFilePath: filePath, selection: { start: 0, end: 4 } })!
  const draft = { range, value: '新 😀 内容', originalValue: source.slice(0, 4), sourceRevision: state.workspace.sourceRevision, anchorBoxes: [] }
  const context = await readTylinaEditorContext(state, { surface: 'lens', filePath: null, value: draft.value, start: 0, end: 4 }, draft, hash)
  expect(context).toMatchObject({ surface: 'lens', selection: { kind: 'draft', text: '新 😀', sourceSha256: null } })
  expect(normalizeEditorContext(context)).toEqual(context)
  expect(normalizeEditorContext({ ...context, selection: { ...context.selection, kind: 'source' } })).toBeNull()
})

test('pending canonical revisions invalidate Document selection without reading unrelated source', async () => {
  const state = createInitialEditorState(), filePath = state.activeSourceFilePath
  const source = state.workspace.files[filePath]!.contents
  state.selectedSourceRange = createSourceRangeForSelection({ source, mainFilePath: filePath, selection: { start: 1, end: 5 } })
  const snapshot: WorkspaceSourceSnapshot = { id: 'context', rootPath: state.workspace.rootPath,
    mainFilePath: filePath, revision: state.workspace.sourceRevision + 1, sourceRevision: state.workspace.sourceRevision + 1, folders: [], resources: new Map(),
    files: new Map([[filePath, { path: filePath, version: 2, modelVersion: 2, text: { getText: () => source + ' changed' } }],
      ['/unrelated.typ', { path: '/unrelated.typ', version: 1, modelVersion: 1,
        text: { getText() { throw new Error('Unrelated source must remain lazy') } } }]]) }
  expect(await readTylinaEditorContext(state, null, null, hash, snapshot)).toMatchObject({
    revision: snapshot.revision, selectionStatus: 'unavailable', selection: null
  })
})
