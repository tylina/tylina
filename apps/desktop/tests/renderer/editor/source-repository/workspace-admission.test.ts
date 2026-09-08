// @vitest-environment happy-dom
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { afterEach, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { EditorSourceRuntime } from '../../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'

const runtimes: EditorSourceRuntime[] = []
afterEach(() => { for (const runtime of runtimes.splice(0)) runtime.dispose() })
function setup() {
  const workspace = createWorkspaceState({ rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': 'Main' } })
  const runtime = new EditorSourceRuntime({ workspace }); runtimes.push(runtime)
  const model = runtime.repository.getModel(workspace.mainFilePath)
  model.pushEditOperations(null, [{ range: new monaco.Range(1, 5, 1, 5), text: ' typed' }], () => null)
  const next = { ...workspace, files: { ...workspace.files,
    [workspace.mainFilePath]: { path: workspace.mainFilePath, contents: 'Main typed' },
    '/workspace/chapter.typ': { path: '/workspace/chapter.typ', contents: 'A loaded chapter' } } }
  return { workspace, runtime, model, next }
}

test('loading another file preserves native Undo and does not turn reading into a file creation edit', async () => {
  const { runtime, model, next } = setup()
  runtime.syncWorkspace(next, { history: 'admission' })
  expect(runtime.repository.getModel(next.mainFilePath)).toBe(model)
  expect((await runtime.repository.undo(next.mainFilePath)).status).toBe('applied')
  expect(model.getValue()).toBe('Main')
  expect(runtime.repository.getSnapshot().files.get('/workspace/chapter.typ')?.text.getText()).toBe('A loaded chapter')
  expect((await runtime.repository.redo(next.mainFilePath)).status).toBe('applied')
  expect(model.getValue()).toBe('Main typed')
})

test('a late materialization cannot overwrite an edit made while the read was pending', async () => {
  const { runtime, model, next } = setup()
  next.files[next.mainFilePath].contents = 'Stale contents'
  expect(() => runtime.syncWorkspace(next, { history: 'admission' })).toThrow('existing source')
  expect(runtime.repository.getSnapshot().files.has('/workspace/chapter.typ')).toBe(false)
  expect(model.getValue()).toBe('Main typed')
  expect((await runtime.repository.undo(next.mainFilePath)).status).toBe('applied')
  expect(model.getValue()).toBe('Main')
})

test('loading another file keeps an atomic external edit reversible without removing the loaded file', async () => {
  const { runtime, next } = setup()
  const repository = runtime.repository
  repository.applyExternalSnapshot({ mainFilePath: next.mainFilePath,
    files: { [next.mainFilePath]: 'Agent text', '/workspace/created.typ': 'Created by Agent' }, resources: {} })
  runtime.syncWorkspace({ ...next, files: {
    ...next.files, [next.mainFilePath]: { path: next.mainFilePath, contents: 'Agent text' },
    '/workspace/created.typ': { path: '/workspace/created.typ', contents: 'Created by Agent' }
  } }, { history: 'admission' })
  expect((await repository.undo(next.mainFilePath)).status).toBe('applied')
  expect(repository.getSnapshot().files.has('/workspace/created.typ')).toBe(false)
  expect(repository.getSnapshot().files.get('/workspace/chapter.typ')?.text.getText()).toBe('A loaded chapter')
  expect((await repository.redo(next.mainFilePath)).status).toBe('applied')
  expect(repository.getSnapshot().files.get('/workspace/created.typ')?.text.getText()).toBe('Created by Agent')
})

test('loading bytes cannot resurrect a file retained by Undo after a deletion', async () => {
  const { runtime, next } = setup()
  runtime.syncWorkspace(next, { history: 'admission' })
  runtime.repository.getModel('/workspace/chapter.typ')
  runtime.repository.applyExternalSnapshot({ mainFilePath: next.mainFilePath,
    files: { [next.mainFilePath]: 'Main typed' }, resources: {} })
  expect(() => runtime.syncWorkspace(next, { history: 'admission' })).toThrow('retained Undo history')
  expect(runtime.repository.getSnapshot().files.has('/workspace/chapter.typ')).toBe(false)
  expect((await runtime.repository.undo(next.mainFilePath)).status).toBe('applied')
  expect(runtime.repository.getSnapshot().files.get('/workspace/chapter.typ')?.text.getText()).toBe('A loaded chapter')
})

test('resource materialization retains exact known bytes and existing source Undo', async () => {
  const { runtime, next, model } = setup()
  const image = '/workspace/image.png'
  runtime.syncWorkspace({ ...next, resources: { [image]: { path: image, kind: 'image' } } }, { history: 'admission' })
  const loaded = { ...next, resources: { [image]: { path: image, kind: 'image' as const, contentsBase64: 'AQID' } } }
  runtime.syncWorkspace(loaded, { history: 'admission' })
  expect(() => runtime.syncWorkspace({ ...loaded, resources: {
    [image]: { ...loaded.resources[image], contentsBase64: 'BAUG' }
  } }, { history: 'admission' })).toThrow('existing resource')
  expect((await runtime.repository.undo(next.mainFilePath)).status).toBe('applied')
  expect(model.getValue()).toBe('Main')
  expect(runtime.repository.getSnapshot().resources.get(image)?.contentsBase64).toBe('AQID')
})

test('a disk refresh classifying an unloaded resource does not add a spurious Undo step after an Agent edit', async () => {
  const { runtime, next } = setup()
  runtime.syncWorkspace(next, { history: 'admission' })
  const changed = { mainFilePath: next.mainFilePath, files: {
    [next.mainFilePath]: 'Main typed', '/workspace/chapter.typ': 'Agent chapter' }, resources: {} }
  runtime.repository.applyExternalSnapshot(changed)
  runtime.repository.applyExternalSnapshot({ ...changed, resources: {
    '/workspace/resource.bin': { path: '/workspace/resource.bin', kind: 'other' }
  } })
  expect((await runtime.repository.undo(next.mainFilePath)).status).toBe('applied')
  expect(runtime.repository.getSnapshot().files.get('/workspace/chapter.typ')?.text.getText()).toBe('A loaded chapter')
  expect(runtime.repository.getSnapshot().resources.has('/workspace/resource.bin')).toBe(true)
})
test('reading text from an unloaded resource placeholder preserves earlier human Undo', async () => {
  const { runtime, model, next } = setup()
  const path = '/workspace/notes.txt'
  runtime.syncWorkspace({ ...next, resources: { [path]: { path, kind: 'other' } } }, { history: 'admission' })
  runtime.syncWorkspace({ ...next, files: { ...next.files, [path]: { path, contents: '' } }, resources: {} }, { history: 'admission' })
  expect(runtime.repository.getSnapshot().files.get(path)?.text.getText()).toBe('')
  expect(runtime.repository.getSnapshot().resources.has(path)).toBe(false)
  expect((await runtime.repository.undo(next.mainFilePath)).status).toBe('applied')
  expect(model.getValue()).toBe('Main')
  expect(runtime.repository.getSnapshot().files.has(path)).toBe(true)
})

test('loaded zero-byte resource contents cannot be reclassified as text through admission', () => {
  const { runtime, next } = setup()
  const path = '/workspace/empty.bin'
  runtime.syncWorkspace({ ...next, resources: { [path]: { path, kind: 'other', contentsBase64: '' } } }, { history: 'admission' })
  expect(() => runtime.syncWorkspace({ ...next, files: { ...next.files, [path]: { path, contents: '' } }, resources: {} },
    { history: 'admission' })).toThrow('cannot replace an existing resource')
})
