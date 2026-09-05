// @vitest-environment happy-dom

import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { MonacoWorkspaceSourceRepository } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-source-repository'
import { initializeTylinaMonacoServices } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import { createQuiverInsertionSource } from '../../../../../packages/editor/src/quiver/model'

const repositories: MonacoWorkspaceSourceRepository[] = []

beforeAll(() => initializeTylinaMonacoServices())

afterEach(() => {
  for (const repository of repositories.splice(0)) repository.dispose()
  for (const model of monaco.editor.getModels()) model.dispose()
})

describe('Quiver source transaction', () => {
  test('inserts editable Fletcher source as one undoable workspace command', async () => {
    const filePath = '/quiver-workspace/main.typ'
    const original = '= Diagram\n\n'
    const repository = new MonacoWorkspaceSourceRepository({
      id: 'quiver-workspace',
      rootPath: '/quiver-workspace',
      mainFilePath: filePath,
      files: { [filePath]: original },
      languageId: 'plaintext'
    })
    repositories.push(repository)
    const snapshot = repository.getSnapshot()
    const replacement = createQuiverInsertionSource(
      '#align(center, diagram({\n  node((0, 0), [$A$])\n}))'
    )

    const result = repository.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: 'Insert commutative diagram',
      code: 'tylina.quiver.insert',
      files: [{
        filePath,
        fileVersion: snapshot.files.get(filePath)?.version ?? -1,
        edits: [{ start: original.length, end: original.length, insert: replacement }]
      }]
    })

    expect(result.status).toBe('applied')
    expect(repository.getSnapshot().files.get(filePath)?.text.getText()).toBe(
      original + replacement
    )
    expect(await repository.undo(filePath)).toMatchObject({ status: 'applied' })
    expect(repository.getSnapshot().files.get(filePath)?.text.getText()).toBe(original)
  })
})
