// @vitest-environment happy-dom
import { expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { EditorSourceRuntime } from '../../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'

test('an admitted file rename preserves the original model and its earlier human Undo', async () => {
  const rootPath = `/rename-${crypto.randomUUID()}`, main = `${rootPath}/main.typ`, next = `${rootPath}/renamed.typ`
  const workspace = { rootPath, mainFilePath: main, files: { [main]: { path: main, contents: 'Original' } },
    resources: {}, sourceRevision: 0, renderGeneration: 0 }
  const runtime = new EditorSourceRuntime({ workspace })
  try {
    const repository = runtime.repository, model = repository.getModel(main)
    model.pushEditOperations(null, [{ range: new monaco.Range(1, 1, 1, 9), text: 'Human edit' }], () => null)
    runtime.syncWorkspace({ ...workspace, mainFilePath: next, files: { [next]: { path: next, contents: model.getValue() } } }, { history: 'external' })
    expect((await repository.undo(next)).status).toBe('applied')
    expect(repository.getSnapshot().mainFilePath).toBe(main)
    expect(repository.getModel(main)).toBe(model)
    expect((await repository.undo(main)).status).toBe('applied')
    expect(model.getValue()).toBe('Original')
    await repository.redo(main); await repository.redo(main)
    expect(repository.getSnapshot().mainFilePath).toBe(next)
    expect(repository.getModel(next).getValue()).toBe('Human edit')
  } finally { runtime.dispose() }
})
