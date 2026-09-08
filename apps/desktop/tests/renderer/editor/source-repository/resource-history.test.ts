// @vitest-environment happy-dom
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { afterEach, expect, test } from 'vitest'
import { EditorSourceRuntime, type EditorSourceWorkspace } from '../../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'

const runtimes: EditorSourceRuntime[] = []
afterEach(() => runtimes.splice(0).forEach((runtime) => runtime.dispose()))
function setup() {
  const root = `/resource-history-${crypto.randomUUID()}`, image = `${root}/image.png`
  const workspace: EditorSourceWorkspace = { rootPath: root, mainFilePath: null, files: {}, resources: {},
    sourceRevision: 0, renderGeneration: 0 }
  const runtime = new EditorSourceRuntime({ workspace })
  runtimes.push(runtime)
  return { runtime, workspace, image }
}

test('resource creation, replacement and deletion are undoable without creating any text model', async () => {
  const { runtime, workspace, image } = setup()
  const models = monaco.editor.getModels().length
  const update = (contentsBase64?: string) => runtime.syncWorkspace({ ...workspace,
    resources: contentsBase64 === undefined ? {} : { [image]: { path: image, kind: 'image', contentsBase64 } }
  }, { history: 'external' })
  const bytes = () => runtime.repository.getSnapshot().resources.get(image)?.contentsBase64
  update('AQI='); update('AwQ='); update()
  expect(bytes()).toBeUndefined()
  expect((await runtime.repository.undo(image)).status).toBe('applied')
  expect(bytes()).toBe('AwQ=')
  await runtime.repository.undo(image)
  expect(bytes()).toBe('AQI=')
  await runtime.repository.undo(image)
  expect(bytes()).toBeUndefined()
  for (let i = 0; i < 3; i++) expect((await runtime.repository.redo(image)).status).toBe('applied')
  expect(bytes()).toBeUndefined()
  expect(runtime.repository.getSnapshot().files.size).toBe(0)
  expect(runtime.repository.getSnapshot().mainFilePath).toBeNull()
  expect(monaco.editor.getModels()).toHaveLength(models)
})

test('a resource and text transaction cannot undo past a newer edit on either participant', async () => {
  const { runtime, workspace, image } = setup(), main = `${workspace.rootPath}/main.typ`
  runtime.syncWorkspace({ ...workspace, mainFilePath: main, files: { [main]: { path: main, contents: 'Original' } } })
  runtime.syncWorkspace({ ...workspace, mainFilePath: main, files: { [main]: { path: main, contents: 'Updated' } },
    resources: { [image]: { path: image, kind: 'image', contentsBase64: 'AQI=' } }
  }, { history: 'external' })
  const model = runtime.repository.getModel(main)
  model.pushEditOperations(null, [{ range: new monaco.Range(1, 8, 1, 8), text: ' typed' }], () => null)
  expect((await runtime.repository.undo(image)).status).toBe('conflict')
  expect(model.getValue()).toBe('Updated typed')
  await runtime.repository.undo(main)
  expect((await runtime.repository.undo(image)).status).toBe('applied')
  expect(model.getValue()).toBe('Original')
  expect(runtime.repository.getSnapshot().resources.has(image)).toBe(false)
})

test('a resource-only command publishes one revision and releases its history on disposal', async () => {
  const { runtime, image } = setup(), repository = runtime.repository
  const before = repository.getSnapshot()
  const result = repository.applyWorkspaceTextEdit({ workspaceId: before.id, workspaceRevision: before.revision,
    label: 'Import image', code: 'tylina.import', files: [], resources: [{ path: image, kind: 'image', contentsBase64: 'AQI=' }] })
  expect(result.status).toBe('applied')
  expect(repository.getSnapshot().revision).toBe(before.revision + 1)
  expect((await repository.undo(image)).status).toBe('applied')
  expect(repository.getSnapshot().resources.has(image)).toBe(false)
  expect((await repository.redo(image)).status).toBe('applied')
  expect(repository.getSnapshot().resources.get(image)?.contentsBase64).toBe('AQI=')
  runtime.dispose(); runtimes.splice(runtimes.indexOf(runtime), 1)
  const { getMonacoUndoRedoService } = await import('../../../../../../packages/editor/src/editor/source-repository/monaco-private')
  expect(getMonacoUndoRedoService().getElements(monaco.Uri.file(image))).toEqual({ past: [], future: [] })
})

test('resource creation cannot shadow an existing or newly created source file', () => {
  const { runtime, workspace, image } = setup(), repository = runtime.repository
  runtime.syncWorkspace({ ...workspace, files: { [image]: { path: image, contents: 'Text' } } })
  const before = repository.getSnapshot()
  const result = repository.applyWorkspaceTextEdit({ workspaceId: before.id, workspaceRevision: before.revision,
    label: 'Import', code: 'tylina.import', files: [], resources: [{ path: image, kind: 'image', contentsBase64: 'AQI=' }] })
  expect(result.status).toBe('invalid')
  expect(repository.getSnapshot()).toBe(before)
  expect(repository.getSnapshot().resources.size).toBe(0)
  const other = `${workspace.rootPath}/other.png`
  expect(repository.applyWorkspaceTextEdit({ workspaceId: before.id, workspaceRevision: before.revision,
    label: 'Import', code: 'tylina.import', files: [], createFiles: [{ filePath: other, contents: 'Text' }],
    resources: [{ path: other, kind: 'image', contentsBase64: 'AQI=' }] }).status).toBe('invalid')
  expect(repository.getSnapshot()).toBe(before)
})
