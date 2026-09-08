// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createInitialLoadingEditorStateFromWorkspace } from '../../../../../packages/editor/src/editor/state'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { projectWorkspaceSourceChange } from '../../../../../packages/editor/src/editor/source-repository/editor-state-projection'
import { createMainlessSourceOwner } from '../../../../../packages/editor/src/workspace/mainless-source-owner'

const runtimes: EditorSourceRuntime[] = []
afterEach(() => runtimes.splice(0).forEach((runtime) => runtime.dispose()))
function setup() {
  const root = `/owner-${crypto.randomUUID()}`, main = `${root}/main.typ`
  const workspace = createWorkspaceState({ rootPath: root, mainFilePath: main, files: { [main]: 'Original' } })
  const editorState = { current: createInitialLoadingEditorStateFromWorkspace(workspace) }
  const runtime = new EditorSourceRuntime({ workspace })
  runtimes.push(runtime)
  const record = { current: null as PersistedWorkspaceRecord | null }
  const owner = createMainlessSourceOwner({ runtime: { current: runtime }, editorState, record,
    renderRecord() {}, setEditorState: (state) => { editorState.current = state }, folderPaths: () => [`${root}/assets`] })
  runtime.setChangeHandler((event) => {
    if (!owner.project(event)) editorState.current = projectWorkspaceSourceChange(editorState.current, event)
  })
  const browsing: PersistedWorkspaceRecord = { rootPath: root, mainFilePath: null,
    activeSourceFilePath: main, files: workspace.files, resources: {}, folders: [`${root}/assets`], filePaths: [main] }
  return { root, main, runtime, record, owner, editorState, browsing }
}

test('clearing main, Undo and Redo project one canonical repository and preserve source model identity', async () => {
  const { main, runtime, record, owner, editorState, browsing } = setup()
  const repository = runtime.repository, model = repository.getModel(main)
  owner.setRecord(browsing)
  expect(record.current?.mainFilePath).toBeNull()
  expect(owner.historyTarget()).toBe(main)
  expect(runtime.repository).toBe(repository)
  await repository.undo(main)
  expect(record.current).toBeNull()
  expect(editorState.current.workspace.mainFilePath).toBe(main)
  expect(repository.getModel(main)).toBe(model)
  await repository.redo(main)
  expect(record.current?.mainFilePath).toBeNull()
  expect(record.current?.files[main].contents).toBe('Original')
  expect(record.current?.folders).toEqual(browsing.folders)
})

test('deleting the final main file projects an empty workspace and Undo/Redo never resurrect a stale copy', async () => {
  const { main, runtime, record, owner, editorState, browsing } = setup()
  owner.setRecord({ ...browsing, files: {}, filePaths: [], activeSourceFilePath: null })
  expect(record.current?.files).toEqual({})
  await runtime.repository.undo(main)
  expect(record.current).toBeNull()
  expect(editorState.current.workspace.files[main].contents).toBe('Original')
  await runtime.repository.redo(main)
  expect(record.current?.files).toEqual({})
  expect(record.current?.filePaths).toEqual([])
})

test('a new mainless workspace disposes old source ownership and later promotes the same new repository', () => {
  const { runtime, record, owner, editorState, browsing } = setup()
  const previous = runtime.repository, root = `/second-${crypto.randomUUID()}`, main = `${root}/main.typ`
  owner.setRecord({ ...browsing, rootPath: root, activeSourceFilePath: null, files: {}, filePaths: [], folders: [] })
  const repository = runtime.repository
  expect(repository).not.toBe(previous)
  expect(repository.getSnapshot().files.size).toBe(0)
  owner.setRecord({ ...record.current!, files: { [main]: { path: main, contents: 'New document' } } })
  repository.setMainFilePath(main)
  expect(runtime.repository).toBe(repository)
  expect(record.current).toBeNull()
  expect(editorState.current.workspace.rootPath).toBe(root)
  expect(Object.keys(editorState.current.workspace.files)).toEqual([main])
})

test('mainless global Undo targets the latest authored file creation, not an earlier selected file', async () => {
  const { owner, runtime, record, browsing, root } = setup()
  owner.setRecord(browsing)
  const created = `${root}/new.typ`
  owner.setRecord({ ...record.current!, files: { ...record.current!.files,
    [created]: { path: created, contents: 'New file' } } })
  expect(owner.historyTarget()).toBe(created)
  await runtime.repository.undo(owner.historyTarget()!)
  expect(record.current?.files[created]).toBeUndefined()
  expect(record.current?.files[browsing.activeSourceFilePath!].contents).toBe('Original')
  await runtime.repository.redo(owner.historyTarget()!)
  expect(record.current?.files[created].contents).toBe('New file')
})
