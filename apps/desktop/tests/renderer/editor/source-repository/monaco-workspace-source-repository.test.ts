// @vitest-environment happy-dom
import { requireMainFile } from '../../helpers/main-file'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { MonacoWorkspaceSourceRepository } from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-source-repository'
import { initializeTylinaMonacoServices } from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'

let workspaceId = 0
const repositories: MonacoWorkspaceSourceRepository[] = []

beforeAll(() => {
  initializeTylinaMonacoServices()
})

afterEach(() => {
  for (const repository of repositories.splice(0)) {
    repository.dispose()
  }
  for (const model of monaco.editor.getModels()) {
    model.dispose()
  }
})

function createRepository(): MonacoWorkspaceSourceRepository {
  workspaceId += 1
  const rootPath = `/workspace-${workspaceId}`
  const repository = new MonacoWorkspaceSourceRepository({
    id: `workspace-${workspaceId}`,
    rootPath,
    mainFilePath: `${rootPath}/main.typ`,
    files: {
      [`${rootPath}/main.typ`]: 'Main',
      [`${rootPath}/chapter.typ`]: 'Chapter'
    },
    languageId: 'plaintext'
  })
  repositories.push(repository)
  return repository
}

function createTwoFileCommand(repository: MonacoWorkspaceSourceRepository) {
  const snapshot = repository.getSnapshot()
  const mainPath = requireMainFile(snapshot)
  const chapterPath = `${snapshot.rootPath}/chapter.typ`
  return {
    workspaceId: snapshot.id,
    workspaceRevision: snapshot.revision,
    label: 'Update workspace',
    code: 'tylina.workspaceEdit',
    files: [
      {
        filePath: mainPath,
        fileVersion: snapshot.files.get(mainPath)?.version ?? -1,
        edits: [{ start: 4, end: 4, insert: '!' }]
      },
      {
        filePath: chapterPath,
        fileVersion: snapshot.files.get(chapterPath)?.version ?? -1,
        edits: [{ start: 7, end: 7, insert: '?' }]
      }
    ]
  }
}

test('external mixed endings share canonical admission and an equivalent refresh creates no extra history step', async () => {
  const repository = createRepository()
  const before = repository.getSnapshot()
  const file = requireMainFile(before)
  const mixed = '\ufeff= Title\r\n\n中文.\rEnd.\n'
  const canonical = '\ufeff= Title\r\n\r\n中文.\r\nEnd.\r\n'
  const baseline = { rootPath: before.rootPath, mainFilePath: file,
    files: { [file]: mixed, [`${before.rootPath}/chapter.typ`]: 'Chapter' } }
  repository.applyExternalSnapshot(baseline)
  const admitted = repository.getSnapshot()
  expect(admitted.files.get(file)?.text.getText()).toBe(canonical)
  repository.applyExternalSnapshot(baseline)
  expect(repository.getSnapshot().revision).toBe(admitted.revision)
  expect(await repository.undo(file)).toMatchObject({ status: 'applied' })
  expect(repository.getSnapshot().files.get(file)?.text.getText()).toBe('Main')
  expect(await repository.redo(file)).toMatchObject({ status: 'applied' })
  expect(repository.getSnapshot().files.get(file)?.text.getText()).toBe(canonical)
})

describe('MonacoWorkspaceSourceRepository', () => {
  test('keeps non-Typst language modes independent from the Typst language', () => {
    monaco.languages.register({ id: 'test-typst-initial' })
    monaco.languages.register({ id: 'test-typst-updated' })
    workspaceId += 1
    const rootPath = `/workspace-${workspaceId}`
    const mainFilePath = `${rootPath}/main.typ`
    const readmePath = `${rootPath}/README.md`
    const repository = new MonacoWorkspaceSourceRepository({
      id: `workspace-${workspaceId}`,
      rootPath,
      mainFilePath,
      files: {
        [mainFilePath]: '= Main',
        [readmePath]: '# Notes'
      },
      languageId: 'test-typst-initial'
    })
    repositories.push(repository)

    expect(repository.getModel(mainFilePath).getLanguageId()).toBe('test-typst-initial')
    expect(repository.getModel(readmePath).getLanguageId()).toBe('markdown')

    repository.setLanguageId('test-typst-updated')

    expect(repository.getModel(mainFilePath).getLanguageId()).toBe('test-typst-updated')
    expect(repository.getModel(readmePath).getLanguageId()).toBe('markdown')
  })

  test('publishes multi-file apply, undo, and redo as one workspace transaction each', async () => {
    const repository = createRepository()
    const events: Array<{
      origin: string
      revision: number
      fileVersions: number[]
      paths: string[]
    }> = []
    repository.subscribe((change) => {
      events.push({
        origin: change.origin,
        revision: change.workspaceRevision,
        fileVersions: change.files.map((file) => file.fileVersion),
        paths: change.files.map((file) => file.filePath)
      })
    })
    const command = createTwoFileCommand(repository)

    expect(repository.applyWorkspaceTextEdit(command).status).toBe('applied')
    expect(repository.getSnapshot().revision).toBe(1)
    expect(repository.getSnapshot().files.get(command.files[0].filePath)?.text.getText()).toBe(
      'Main!'
    )
    expect(repository.getSnapshot().files.get(command.files[1].filePath)?.text.getText()).toBe(
      'Chapter?'
    )

    expect(await repository.undo(command.files[1].filePath)).toMatchObject({ status: 'applied' })
    expect(repository.getSnapshot().revision).toBe(2)
    expect(repository.getSnapshot().files.get(command.files[0].filePath)?.text.getText()).toBe(
      'Main'
    )
    expect(repository.getSnapshot().files.get(command.files[1].filePath)?.text.getText()).toBe(
      'Chapter'
    )

    expect(await repository.redo(command.files[0].filePath)).toMatchObject({ status: 'applied' })
    expect(repository.getSnapshot().revision).toBe(3)
    expect(events).toEqual([
      {
        origin: 'command',
        revision: 1,
        fileVersions: [1, 1],
        paths: command.files.map((file) => file.filePath)
      },
      {
        origin: 'undo',
        revision: 2,
        fileVersions: [2, 2],
        paths: command.files.map((file) => file.filePath)
      },
      {
        origin: 'redo',
        revision: 3,
        fileVersions: [3, 3],
        paths: command.files.map((file) => file.filePath)
      }
    ])
  })

  test('publishes a pasted resource with its source reference in one revision', async () => {
    const repository = createRepository()
    const before = repository.getSnapshot()
    const filePath = requireMainFile(before)
    const resourcePath = `${before.rootPath}/assets/image.png`
    const changes: import('../../../../../../packages/editor/src/editor/source-repository').WorkspaceSourceChange[] = []
    repository.subscribe((change) => changes.push(change))

    const result = repository.applyWorkspaceTextEdit({
      workspaceId: before.id,
      workspaceRevision: before.revision,
      label: 'Paste image',
      code: 'tylina.image.paste',
      files: [{
        filePath,
        fileVersion: before.files.get(filePath)?.version ?? -1,
        edits: [{ start: 4, end: 4, insert: '#image("assets/image.png")' }]
      }],
      resources: [{
        path: resourcePath,
        kind: 'image',
        contentsBase64: 'aW1hZ2U='
      }]
    })

    expect(result.status).toBe('applied')
    if (result.status !== 'applied') return
    expect(before.resources.has(resourcePath)).toBe(false)
    expect(result.snapshot.revision).toBe(1)
    expect(result.snapshot.files.get(filePath)?.text.getText()).toBe(
      'Main#image("assets/image.png")'
    )
    expect(result.snapshot.resources.get(resourcePath)).toEqual({
      path: resourcePath,
      kind: 'image',
      contentsBase64: 'aW1hZ2U='
    })
    expect(changes).toHaveLength(1)
    expect(changes[0].resourcesChanged).toBe(true)
    expect(changes[0].snapshot.resources.has(resourcePath)).toBe(true)

    await expect(repository.undo(filePath)).resolves.toMatchObject({ status: 'applied' })
    expect(repository.getSnapshot().files.get(filePath)?.text.getText()).toBe('Main')
    expect(repository.getSnapshot().resources.has(resourcePath)).toBe(false)
    await expect(repository.redo(resourcePath)).resolves.toMatchObject({ status: 'applied' })
    expect(repository.getSnapshot().resources.get(resourcePath)?.contentsBase64).toBe('aW1hZ2U=')
    expect(repository.getSnapshot().files.get(filePath)?.text.getText()).toBe('Main#image("assets/image.png")')
  })

  test('rejects conflicting resources before applying source edits', () => {
    const repository = createRepository()
    const snapshot = repository.replaceBaseline({
      mainFilePath: repository.getSnapshot().mainFilePath,
      files: Object.fromEntries(
        [...repository.getSnapshot().files].map(([path, file]) => [path, file.text.getText()])
      ),
      resources: {
        [`${repository.getSnapshot().rootPath}/assets/image.png`]: {
          path: `${repository.getSnapshot().rootPath}/assets/image.png`,
          kind: 'image',
          contentsBase64: 'b2xk'
        }
      }
    })
    const filePath = requireMainFile(snapshot)

    const result = repository.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: 'Paste image',
      code: 'tylina.image.paste',
      files: [{
        filePath,
        fileVersion: snapshot.files.get(filePath)?.version ?? -1,
        edits: [{ start: 4, end: 4, insert: '!' }]
      }],
      resources: [{
        path: `${snapshot.rootPath}/assets/image.png`,
        kind: 'image',
        contentsBase64: 'bmV3'
      }]
    })

    expect(result).toMatchObject({ status: 'invalid' })
    expect(repository.getSnapshot().files.get(filePath)?.text.getText()).toBe('Main')
  })

  test('publishes Monaco resulting selections for headless Document undo', async () => {
    const repository = createRepository()
    const snapshot = repository.getSnapshot()
    const filePath = requireMainFile(snapshot)
    const changes: import('../../../../../../packages/editor/src/editor/source-repository').WorkspaceSourceChange[] = []
    repository.subscribe((change) => changes.push(change))
    repository.applyDocumentTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath,
      fileVersion: 0,
      edits: [{ start: 4, end: 4, insert: '!' }],
      operation: { kind: 'typing', text: '!' },
      beforeSelection: { anchor: 4, head: 4 },
      afterSelection: { anchor: 5, head: 5 }
    })

    await repository.undo(filePath)

    expect(changes.at(-1)?.files[0]?.resultingSelections).toEqual([
      { anchor: 4, head: 4 }
    ])
  })

  test('restores workspace-command selections across undo and redo', async () => {
    const repository = createRepository()
    const snapshot = repository.getSnapshot()
    const filePath = requireMainFile(snapshot)
    const changes: import('../../../../../../packages/editor/src/editor/source-repository').WorkspaceSourceChange[] = []
    repository.subscribe((change) => changes.push(change))

    expect(repository.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: 'Move node',
      code: 'tylina.documentNodes.move',
      files: [{
        filePath,
        fileVersion: 0,
        edits: [{ start: 0, end: 4, insert: 'Index' }],
        beforeSelections: [{ anchor: 0, head: 4 }],
        afterSelections: [{ anchor: 0, head: 5 }]
      }]
    }).status).toBe('applied')

    await repository.undo(filePath)
    expect(changes.at(-1)?.files[0]?.resultingSelections).toEqual([
      { anchor: 0, head: 4 }
    ])

    await repository.redo(filePath)
    expect(changes.at(-1)?.files[0]?.resultingSelections).toEqual([
      { anchor: 0, head: 5 }
    ])
  })

  test('rejects stale or invalid commands before materializing any Monaco model', () => {
    const repository = createRepository()
    const command = createTwoFileCommand(repository)

    expect(
      repository.applyWorkspaceTextEdit({ ...command, workspaceRevision: 99 })
    ).toMatchObject({ status: 'stale' })
    expect(
      repository.applyWorkspaceTextEdit({
        ...command,
        files: [
          command.files[0],
          { ...command.files[1], edits: [{ start: 0, end: 99, insert: '' }] }
        ]
      })
    ).toMatchObject({ status: 'invalid' })
    expect(monaco.editor.getModels()).toHaveLength(0)
    expect(repository.getSnapshot().revision).toBe(0)
  })

  test('suppresses apply and rollback model events when an atomic edit fails', () => {
    const repository = createRepository()
    const command = createTwoFileCommand(repository)
    const main = repository.getModel(command.files[0].filePath)
    const chapter = repository.getModel(command.files[1].filePath)
    const subscriber = vi.fn()
    repository.subscribe(subscriber)
    vi.spyOn(chapter, 'applyEdits').mockImplementationOnce(() => {
      throw new Error('fixture model failure')
    })

    expect(() => repository.applyWorkspaceTextEdit(command)).toThrow('fixture model failure')

    expect(main.getValue()).toBe('Main')
    expect(chapter.getValue()).toBe('Chapter')
    expect(repository.getSnapshot().revision).toBe(0)
    expect(repository.getSnapshot().files.get(command.files[0].filePath)?.version).toBe(0)
    expect(repository.getSnapshot().files.get(command.files[1].filePath)?.version).toBe(0)
    expect(subscriber).not.toHaveBeenCalled()
  })

  test('keeps a diverged atomic history intact and does not publish a rejected undo', async () => {
    const repository = createRepository()
    const command = createTwoFileCommand(repository)
    repository.applyWorkspaceTextEdit(command)
    const chapter = repository.getModel(command.files[1].filePath)
    const end = chapter.getPositionAt(chapter.getValueLength())
    chapter.pushEditOperations(
      null,
      [
        {
          range: new monaco.Range(end.lineNumber, end.column, end.lineNumber, end.column),
          text: '!'
        }
      ],
      () => null
    )
    const revisionBeforeUndo = repository.getSnapshot().revision
    const subscriber = vi.fn()
    repository.subscribe(subscriber)

    const result = await repository.undo(command.files[0].filePath)

    expect(result.status).toBe('conflict')
    expect(repository.getSnapshot().revision).toBe(revisionBeforeUndo)
    expect(subscriber).not.toHaveBeenCalled()
  })

  test('clears Monaco history ownership before the same paths are reopened', async () => {
    const first = createRepository()
    const command = createTwoFileCommand(first)
    first.applyWorkspaceTextEdit(command)
    const options = first.getSnapshot()
    first.dispose()
    repositories.splice(repositories.indexOf(first), 1)

    const reopened = new MonacoWorkspaceSourceRepository({
      id: `${options.id}-reopened`,
      rootPath: options.rootPath,
      mainFilePath: requireMainFile(options),
      files: Object.fromEntries(
        [...options.files].map(([path, file]) => [path, file.text.getText()])
      ),
      languageId: 'plaintext'
    })
    repositories.push(reopened)

    expect(await reopened.undo(requireMainFile(options))).toMatchObject({ status: 'noop' })
    expect(reopened.getSnapshot().revision).toBe(0)
  })

  test('invalidates every branch coupled to an externally replaced atomic resource', async () => {
    const repository = createRepository()
    const command = createTwoFileCommand(repository)
    repository.applyWorkspaceTextEdit(command)
    const snapshot = repository.getSnapshot()

    repository.replaceBaseline({
      mainFilePath: requireMainFile(snapshot),
      files: {
        [command.files[0].filePath]: 'External',
        [command.files[1].filePath]: 'Chapter?'
      }
    })

    expect(await repository.undo(command.files[1].filePath)).toMatchObject({ status: 'noop' })
    expect(repository.getSnapshot().files.get(command.files[0].filePath)?.text.getText())
      .toBe('External')
    expect(repository.getSnapshot().files.get(command.files[1].filePath)?.text.getText())
      .toBe('Chapter?')
  })

  test('preserves native history when a baseline refresh changes only resources', async () => {
    const repository = createRepository()
    const snapshot = repository.getSnapshot()
    const model = repository.getModel(requireMainFile(snapshot))
    const end = model.getPositionAt(model.getValueLength())
    model.pushEditOperations(null, [{
      range: new monaco.Range(end.lineNumber, end.column, end.lineNumber, end.column),
      text: '!'
    }], () => null)
    const edited = repository.getSnapshot()

    repository.replaceBaseline({
      mainFilePath: requireMainFile(edited),
      files: Object.fromEntries(
        [...edited.files].map(([path, file]) => [path, file.text.getText()])
      ),
      resources: {
        [`${edited.rootPath}/image.svg`]: {
          path: `${edited.rootPath}/image.svg`,
          kind: 'image',
          contentsBase64: 'PHN2Zy8+'
        }
      }
    })

    expect(repository.getModel(requireMainFile(edited))).toBe(model)
    expect(await repository.undo(requireMainFile(edited))).toMatchObject({ status: 'applied' })
    expect(repository.getSnapshot().files.get(requireMainFile(edited))?.text.getText()).toBe('Main')
  })

  test('publishes every Document input synchronously while Monaco groups word-level undo', async () => {
    const repository = createRepository()
    const initial = repository.getSnapshot()
    const filePath = requireMainFile(initial)
    let offset = initial.files.get(filePath)?.text.getText().length ?? 0

    for (const character of 'abc def') {
      const snapshot = repository.getSnapshot()
      const fileVersion = snapshot.files.get(filePath)?.version ?? -1
      const result = repository.applyDocumentTextEdit({
        workspaceId: snapshot.id,
        workspaceRevision: snapshot.revision,
        filePath,
        fileVersion,
        edits: [{ start: offset, end: offset, insert: character }],
        operation: { kind: 'typing', text: character },
        beforeSelection: { anchor: offset, head: offset },
        afterSelection: { anchor: offset + 1, head: offset + 1 }
      })
      expect(result.status).toBe('applied')
      offset += 1
    }

    expect(repository.getSnapshot().revision).toBe(7)
    expect(repository.getSnapshot().files.get(filePath)?.text.getText()).toBe('Mainabc def')

    await repository.undo(filePath)
    expect(repository.getSnapshot().revision).toBe(8)
    expect(repository.getSnapshot().files.get(filePath)?.text.getText()).toBe('Mainabc')
    await repository.undo(filePath)
    expect(repository.getSnapshot().revision).toBe(9)
    expect(repository.getSnapshot().files.get(filePath)?.text.getText()).toBe('Main')
  })
})
