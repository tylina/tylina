// @vitest-environment happy-dom
import { afterEach, beforeAll, expect, test } from 'vitest'
import { MonacoWorkspaceSourceRepository } from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-source-repository'
import { initializeTylinaMonacoServices } from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import { EditorSourceRuntime, type EditorSourceWorkspace } from '../../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'

const repositories: MonacoWorkspaceSourceRepository[] = []
beforeAll(() => { initializeTylinaMonacoServices() })
afterEach(() => { for (const repository of repositories.splice(0)) repository.dispose() })
function setup() {
  const root = `/mainless-${crypto.randomUUID()}`, file = `${root}/notes.txt`
  const repository = new MonacoWorkspaceSourceRepository({ id: root, rootPath: root,
    mainFilePath: null, files: {}, languageId: 'plaintext' })
  repositories.push(repository)
  return { repository, root, file }
}

test('an empty workspace creates and edits text with normal history without inventing a main file', async () => {
  const { repository, file } = setup()
  expect(repository.getSnapshot().mainFilePath).toBeNull()
  expect(repository.getSnapshot().files.size).toBe(0)
  repository.applyExternalSnapshot({ mainFilePath: null, files: { [file]: 'Notes' } })
  const model = repository.getModel(file)
  repository.applyExternalSnapshot({ mainFilePath: null, files: { [file]: 'Edited notes' } })
  expect((await repository.undo(file)).status).toBe('applied')
  expect(model.getValue()).toBe('Notes')
  expect((await repository.undo(file)).status).toBe('applied')
  expect(repository.getSnapshot().files.size).toBe(0)
  expect((await repository.redo(file)).status).toBe('applied')
  expect(repository.getModel(file)).toBe(model)
  expect(repository.getSnapshot().mainFilePath).toBeNull()
  expect((await repository.redo(file)).status).toBe('applied')
  expect(model.getValue()).toBe('Edited notes')
})

test('deleting the last main file restores its identity, bytes and main selection through Undo/Redo', async () => {
  const { repository, root } = setup(), main = `${root}/main.typ`
  repository.applyExternalSnapshot({ mainFilePath: main, files: { [main]: 'Hello' } })
  const model = repository.getModel(main)
  repository.applyExternalSnapshot({ mainFilePath: null, files: {} })
  expect(repository.getSnapshot().files.size).toBe(0)
  expect(repository.getSnapshot().mainFilePath).toBeNull()
  expect((await repository.undo(main)).status).toBe('applied')
  expect(repository.getSnapshot().mainFilePath).toBe(main)
  expect(repository.getModel(main)).toBe(model)
  expect(model.getValue()).toBe('Hello')
  expect((await repository.redo(main)).status).toBe('applied')
  expect(repository.getSnapshot().files.size).toBe(0)
  expect(repository.getSnapshot().mainFilePath).toBeNull()
})

test('explicit null clears main while an omitted main preserves it in a file command', () => {
  const { repository, root } = setup(), main = `${root}/main.typ`
  repository.applyExternalSnapshot({ mainFilePath: main, files: { [main]: 'Hello' } })
  const snapshot = repository.getSnapshot()
  const command = { workspaceId: snapshot.id, workspaceRevision: snapshot.revision,
    label: 'Remove main', code: 'test.removeMain', files: [], mainFilePath: null,
    deleteFiles: [{ filePath: main, fileVersion: snapshot.files.get(main)!.version }] }
  expect(repository.applyWorkspaceTextEdit({ ...command, mainFilePath: undefined }).status).toBe('invalid')
  expect(repository.applyWorkspaceTextEdit(command).status).toBe('applied')
  expect(repository.getSnapshot().mainFilePath).toBeNull()
  expect(repository.getSnapshot().files.size).toBe(0)
})

test('choosing and clearing main are reversible metadata changes on the existing source model', async () => {
  const { repository, root } = setup(), main = `${root}/main.typ`
  repository.applyExternalSnapshot({ mainFilePath: null, files: { [main]: 'Hello' } })
  const model = repository.getModel(main)
  repository.applyExternalSnapshot({ mainFilePath: main, files: { [main]: 'Hello' } })
  repository.applyExternalSnapshot({ mainFilePath: null, files: { [main]: 'Hello' } })
  expect((await repository.undo(main)).status).toBe('applied')
  expect(repository.getSnapshot().mainFilePath).toBe(main)
  expect((await repository.undo(main)).status).toBe('applied')
  expect(repository.getSnapshot().mainFilePath).toBeNull()
  expect(repository.getModel(main)).toBe(model)
  expect(model.getValue()).toBe('Hello')
})

test('mainless lazy admission preserves edits and invalid main selection changes no canonical state', async () => {
  const { repository, file, root } = setup()
  repository.applyExternalSnapshot({ mainFilePath: null, files: { [file]: 'Notes' } })
  repository.applyExternalSnapshot({ mainFilePath: null, files: { [file]: 'Edited' } })
  repository.admitSnapshot({ mainFilePath: null, files: { [file]: 'Edited', [`${root}/data.csv`]: 'a,b' } })
  const snapshot = repository.getSnapshot()
  expect(() => repository.setMainFilePath(`${root}/missing.typ`)).toThrow('does not exist')
  expect(repository.getSnapshot()).toBe(snapshot)
  expect(() => repository.applyExternalSnapshot({ mainFilePath: `${root}/missing.typ`, files: {} })).toThrow('missing')
  expect(repository.getSnapshot()).toBe(snapshot)
  expect((await repository.undo(file)).status).toBe('applied')
  expect(repository.getSnapshot().files.get(file)?.text.getText()).toBe('Notes')
  expect(repository.getSnapshot().files.get(`${root}/data.csv`)?.text.getText()).toBe('a,b')
})

test('the shared source runtime preserves repository and model ownership across main and no-main transitions', async () => {
  const root = `/runtime-mainless-${crypto.randomUUID()}`, main = `${root}/main.typ`
  const workspace: EditorSourceWorkspace = { rootPath: root, mainFilePath: null,
    files: {}, resources: {}, sourceRevision: 0, renderGeneration: 0 }
  const runtime = new EditorSourceRuntime({ workspace })
  try {
    const repository = runtime.repository
    runtime.syncWorkspace({ ...workspace, files: { [main]: { path: main, contents: 'Hello' } } }, { history: 'external' })
    const model = repository.getModel(main)
    runtime.syncWorkspace({ ...workspace, mainFilePath: main,
      files: { [main]: { path: main, contents: 'Hello' } } }, { history: 'external' })
    runtime.syncWorkspace(workspace, { history: 'external' })
    expect(runtime.repository).toBe(repository)
    expect(repository.getSnapshot().mainFilePath).toBeNull()
    await repository.undo(main)
    expect(repository.getModel(main)).toBe(model)
    expect(repository.getSnapshot().mainFilePath).toBe(main)
    await repository.undo(main)
    expect(repository.getSnapshot().mainFilePath).toBeNull()
    expect(repository.getModel(main)).toBe(model)
  } finally { runtime.dispose() }
})
