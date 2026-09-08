// @vitest-environment happy-dom
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { afterEach, expect, test } from 'vitest'
import { EditorSourceRuntime, type EditorSourceWorkspace } from '../../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'

const runtimes: EditorSourceRuntime[] = []
afterEach(() => runtimes.splice(0).forEach(runtime => runtime.dispose()))
function setup() {
  const rootPath = `/folder-history-${crypto.randomUUID()}`
  const workspace: EditorSourceWorkspace = { rootPath, mainFilePath: null, files: {}, resources: {}, folders: [], sourceRevision: 0, renderGeneration: 0 }
  const runtime = new EditorSourceRuntime({ workspace }); runtimes.push(runtime)
  return { runtime, workspace, folder: `${rootPath}/empty` }
}

test('empty directory history needs no source model or file bytes', async () => {
  const { runtime, workspace, folder } = setup(), models = monaco.editor.getModels().length
  runtime.syncWorkspace({ ...workspace, folders: [folder] }, { history: 'external' })
  expect(runtime.repository.getSnapshot().folders).toEqual([folder])
  expect((await runtime.repository.undo(folder)).status).toBe('applied')
  expect(runtime.repository.getSnapshot().folders).toEqual([])
  expect((await runtime.repository.redo(folder)).status).toBe('applied')
  expect(runtime.repository.getSnapshot().folders).toEqual([folder])
  expect(monaco.editor.getModels()).toHaveLength(models)
})

test('directory and contents restore together, retaining earlier human history', async () => {
  const { runtime, workspace, folder } = setup(), main = `${workspace.rootPath}/main.typ`, image = `${folder}/image.png`
  const initial = { ...workspace, mainFilePath: main, files: { [main]: { path: main, contents: 'Original' } } }
  runtime.syncWorkspace(initial)
  const model = runtime.repository.getModel(main)
  model.pushEditOperations(null, [{ range: new monaco.Range(1, 9, 1, 9), text: ' human' }], () => null)
  runtime.syncWorkspace({ ...initial, files: { [main]: { path: main, contents: 'Original human' } }, folders: [folder],
    resources: { [image]: { path: image, kind: 'image', contentsBase64: '' } } }, { history: 'external' })
  expect((await runtime.repository.undo(main)).status).toBe('applied')
  expect(runtime.repository.getSnapshot().folders).toEqual([])
  expect(runtime.repository.getSnapshot().resources.has(image)).toBe(false)
  expect(model.getValue()).toBe('Original human')
  await runtime.repository.undo(main)
  expect(model.getValue()).toBe('Original')
  await runtime.repository.redo(main); await runtime.repository.redo(main)
  expect(runtime.repository.getSnapshot().folders).toEqual([folder])
  expect(runtime.repository.getSnapshot().resources.get(image)?.contentsBase64).toBe('')
})

test('later directory discovery survives Undo and is not treated as an authored creation', async () => {
  const { runtime, workspace, folder } = setup(), discovered = `${workspace.rootPath}/existing`
  runtime.syncWorkspace({ ...workspace, folders: [folder] }, { history: 'external' })
  runtime.syncWorkspace({ ...workspace, folders: [folder, discovered] }, { history: 'admission' })
  expect((await runtime.repository.undo(folder)).status).toBe('applied')
  expect(runtime.repository.getSnapshot().folders).toEqual([discovered])
  expect((await runtime.repository.redo(folder)).status).toBe('applied')
  expect(new Set(runtime.repository.getSnapshot().folders)).toEqual(new Set([folder, discovered]))
})
