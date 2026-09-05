// @vitest-environment happy-dom

import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  WorkspaceSourceRepository
} from '../../../../../../packages/editor/src/editor/source-repository'
import {
  MonacoWorkspaceTextModelFactory,
  requireMonacoTextModel
} from '../../../../../../packages/editor/src/editor/source-repository/monaco-text-model'
import {
  initializeTylinaMonacoServices
} from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'

const repositories: WorkspaceSourceRepository[] = []

beforeAll(() => initializeTylinaMonacoServices())

afterEach(() => {
  for (const repository of repositories.splice(0)) {
    repository.dispose()
  }
  for (const model of monaco.editor.getModels()) {
    model.dispose()
  }
})

function createRepository(): WorkspaceSourceRepository {
  const repository = new WorkspaceSourceRepository({
    id: 'workspace-monaco',
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    files: {
      '/workspace/main.typ': '中😀文'
    },
    modelFactory: new MonacoWorkspaceTextModelFactory('plaintext')
  })
  repositories.push(repository)
  return repository
}

describe('MonacoWorkspaceTextModel', () => {
  test.each([
    ['First\nSecond\n', '\ufeff= Changed\r\n\r\n中文。\r\n'],
    ['First\r\nSecond\r\n', '\ufeff= Changed\n\n中文。\n']
  ])('external baseline changes preserve EOL and exact offsets through Undo and Redo: %j', async (before, after) => {
    const repository = createRepository()
    repository.replaceBaseline({ mainFilePath: '/workspace/main.typ', files: { '/workspace/main.typ': before } })
    const model = requireMonacoTextModel(repository.getModel('/workspace/main.typ'))
    const subscriber = vi.fn()
    repository.subscribe(subscriber)
    repository.replaceBaseline({ mainFilePath: '/workspace/main.typ', files: { '/workspace/main.typ': after } })
    expect(model.getValue()).toBe(after)
    expect(subscriber).toHaveBeenCalledTimes(1)
    expect(repository.getSnapshot().files.get('/workspace/main.typ')?.text.getText()).toBe(after)
    await model.undo()
    expect(model.getValue()).toBe(before)
    await model.redo()
    expect(model.getValue()).toBe(after)
  })
  test('keeps a UTF-8 BOM in canonical text and offset edits instead of hidden model metadata', () => {
    const factory = new MonacoWorkspaceTextModelFactory('plaintext')
    const contents = '\ufeffFirst\r\nSecond'
    const model = factory.createModel({ filePath: '/workspace/bom.typ', uri: factory.createUri('/workspace/bom.typ'), contents })
    expect(model.getValue()).toBe(contents)
    expect(model.model.getValue(undefined, true)).toBe(contents)
    expect(model.model.getPositionAt(1).column).toBe(2)
    model.applyEdits([{ start: 1, end: 6, insert: 'Edited' }])
    expect(model.getValue()).toBe('\ufeffEdited\r\nSecond')
    model.dispose()
  })
  test('uses LF for content without an existing line ending on every host platform', () => {
    const factory = new MonacoWorkspaceTextModelFactory('plaintext')
    const model = factory.createModel({
      filePath: '/workspace/empty.typ',
      uri: factory.createUri('/workspace/empty.typ'),
      contents: ''
    })

    expect(model.model.getEOL()).toBe('\n')
    model.dispose()
  })

  test('preserves an existing CRLF line ending', () => {
    const factory = new MonacoWorkspaceTextModelFactory('plaintext')
    const model = factory.createModel({
      filePath: '/workspace/windows.typ',
      uri: factory.createUri('/workspace/windows.typ'),
      contents: 'First\r\nSecond'
    })

    expect(model.model.getEOL()).toBe('\r\n')
    expect(model.getValue()).toBe('First\r\nSecond')
    model.dispose()
  })

  test('uses a real file URI and refuses a second owner for the same model', () => {
    const factory = new MonacoWorkspaceTextModelFactory('plaintext')
    const uri = factory.createUri('/workspace/main.typ')
    const first = factory.createModel({
      filePath: '/workspace/main.typ',
      uri,
      contents: 'Main'
    })

    expect(first.model.uri.scheme).toBe('file')
    expect(first.model.uri.path).toBe('/workspace/main.typ')
    expect(() =>
      factory.createModel({
        filePath: '/workspace/main.typ',
        uri,
        contents: 'Other'
      })
    ).toThrow('already owns')

    first.dispose()
  })

  test('applies UTF-16 offset edits through Monaco and publishes exact content changes', () => {
    const repository = createRepository()
    const subscriber = vi.fn()
    const initialModelVersion = requireMonacoTextModel(
      repository.getModel('/workspace/main.typ')
    ).getVersionId()
    repository.subscribe(subscriber)

    const result = repository.applyTextEdit({
      workspaceId: 'workspace-monaco',
      workspaceRevision: 0,
      filePath: '/workspace/main.typ',
      fileVersion: 0,
      edits: [{ start: 1, end: 3, insert: '🙂' }]
    })

    expect(result.status).toBe('applied')
    expect(repository.getSnapshot().files.get('/workspace/main.typ')?.text.getText()).toBe(
      '中🙂文'
    )
    expect(subscriber).toHaveBeenCalledTimes(1)
    expect(subscriber.mock.calls[0]?.[0]).toMatchObject({
      files: [{
        changes: [{ rangeOffset: 1, rangeLength: 2, text: '🙂' }],
        modelVersion: initialModelVersion + 1,
        fileVersion: 1
      }]
    })
  })

  test('keeps Monaco undo as the inverse store and observes undo as one new repository revision', async () => {
    const repository = createRepository()
    const events: Array<{ revision: number; undoing: boolean; text: string }> = []
    repository.subscribe((change) => {
      const file = change.files[0]
      if (!file) {
        throw new Error('Expected source file change')
      }
      events.push({
        revision: change.workspaceRevision,
        undoing: file.isUndoing,
        text: change.snapshot.files.get(file.filePath)?.text.getText() ?? ''
      })
    })
    repository.applyTextEdit({
      workspaceId: 'workspace-monaco',
      workspaceRevision: 0,
      filePath: '/workspace/main.typ',
      fileVersion: 0,
      edits: [{ start: 0, end: 0, insert: 'A' }]
    })

    const model = requireMonacoTextModel(repository.getModel('/workspace/main.typ'))
    await model.undo()

    expect(events).toEqual([
      { revision: 1, undoing: false, text: 'A中😀文' },
      { revision: 2, undoing: true, text: '中😀文' }
    ])
    expect(repository.getSnapshot().files.get('/workspace/main.typ')).toMatchObject({
      version: 2
    })
  })

  test('disposes the Monaco model only when its workspace repository closes', () => {
    const repository = createRepository()
    const model = requireMonacoTextModel(repository.getModel('/workspace/main.typ'))

    expect(model.isDisposed()).toBe(false)
    repository.dispose()
    repositories.splice(repositories.indexOf(repository), 1)

    expect(model.isDisposed()).toBe(true)
  })
})
