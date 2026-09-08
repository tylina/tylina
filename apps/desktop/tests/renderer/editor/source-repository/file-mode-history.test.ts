// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { EditorSourceRuntime, type EditorSourceWorkspace } from '../../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { remapPersistedWorkspaceRecordPaths } from '../../../../../../packages/editor/src/workspace/path-move'

const runtimes: EditorSourceRuntime[] = []
afterEach(() => runtimes.splice(0).forEach(runtime => runtime.dispose()))
function setup() {
  const root = '/permissions', file = `${root}/old/run.sh`, binary = `${root}/old/tool.bin`
  const workspace: EditorSourceWorkspace = { rootPath: root, mainFilePath: null,
    files: { [file]: { path: file, contents: '#!/bin/sh\ntrue\n' } },
    resources: { [binary]: { path: binary, kind: 'other', contentsBase64: 'AP+A' } }, folders: [`${root}/old`],
    entryModes: { [`${root}/old`]: 0o770, [file]: 0o750, [binary]: 0o700 }, sourceRevision: 0, renderGeneration: 0 }
  const runtime = new EditorSourceRuntime({ workspace }); runtimes.push(runtime)
  return { runtime, workspace, file }
}
test('directory path changes carry file permissions through the same Undo and Redo as original bytes', async () => {
  const { runtime, workspace, file } = setup()
  const moved = remapPersistedWorkspaceRecordPaths({ ...workspace, activeSourceFilePath: file },
    { fromPath: '/permissions/old', toPath: '/permissions/new' })
  runtime.syncWorkspace(moved, { history: 'external' })
  expect(runtime.repository.getSnapshot().entryModes).toEqual({ '/permissions/new': 0o770,
    '/permissions/new/run.sh': 0o750, '/permissions/new/tool.bin': 0o700 })
  expect((await runtime.repository.undo('/permissions/new/run.sh')).status).toBe('applied')
  expect(runtime.repository.getSnapshot().entryModes).toEqual(workspace.entryModes)
  expect(runtime.repository.getSnapshot().files.get(file)?.text.getText()).toBe('#!/bin/sh\ntrue\n')
  expect((await runtime.repository.redo(file)).status).toBe('applied')
  expect(runtime.repository.getSnapshot().entryModes).toEqual(moved.entryModes)
})
test('a later permission change prevents Undo from overwriting that metadata', async () => {
  const { runtime, workspace, file } = setup()
  const moved = remapPersistedWorkspaceRecordPaths({ ...workspace, activeSourceFilePath: file },
    { fromPath: '/permissions/old', toPath: '/permissions/new' })
  runtime.syncWorkspace(moved, { history: 'external' })
  const target = '/permissions/new/run.sh'
  runtime.syncWorkspace({ ...moved, entryModes: { ...moved.entryModes, [target]: 0o640 } }, { history: 'admission' })
  expect((await runtime.repository.undo(target)).status).not.toBe('applied')
  expect(runtime.repository.getSnapshot().entryModes?.[target]).toBe(0o640)
})
test('permission readback never inserts an extra Undo step ahead of human text', async () => {
  const { runtime, workspace, file } = setup(), model = runtime.repository.getModel(file)
  model.pushEditOperations(null, [{ range: new monaco.Range(1, 1, 1, 1), text: 'x' }], () => null)
  const before = runtime.repository.getSnapshot()
  runtime.syncWorkspace({ ...workspace, files: { ...workspace.files, [file]: { path: file, contents: model.getValue() } },
    entryModes: { ...workspace.entryModes, [file]: 0o640 } }, { history: 'external' })
  const admitted = runtime.repository.getSnapshot()
  expect(admitted.revision).toBeGreaterThan(before.revision)
  expect(admitted.sourceRevision).toBe(before.revision)
  expect(runtime.repository.applyWorkspaceTextEdit({ workspaceId: before.id, workspaceRevision: before.revision,
    label: 'Stale transaction', code: 'test.stale', files: [{ filePath: file,
      fileVersion: before.files.get(file)!.version, edits: [{ start: 0, end: 1, insert: 'z' }] }]
  }).status).toBe('stale')
  expect((await runtime.repository.undo(file)).status).toBe('applied')
  expect(model.getValue()).toBe(workspace.files[file].contents)
  expect(runtime.repository.getSnapshot().sourceRevision).toBeGreaterThan(admitted.sourceRevision)
  expect(runtime.repository.getSnapshot().entryModes?.[file]).toBe(0o640)
})
test.each([-1, 0o4755, 1.5, NaN])('invalid native permission %s cannot enter canonical state or history', mode => {
  const { runtime, workspace, file } = setup(), before = runtime.repository.getSnapshot()
  expect(() => runtime.syncWorkspace({ ...workspace, entryModes: { [file]: mode } }, { history: 'external' })).toThrow('Invalid workspace file permissions')
  expect(runtime.repository.getSnapshot()).toBe(before)
})
