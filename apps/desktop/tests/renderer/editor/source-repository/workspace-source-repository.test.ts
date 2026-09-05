import { describe, expect, test, vi } from 'vitest'

import {
  WorkspaceSourceRepository,
  type SourceTextChange,
  type WorkspaceTextEdit,
  type WorkspaceTextModel,
  type WorkspaceTextModelChangeEvent,
  type WorkspaceTextModelFactory
} from '../../../../../../packages/editor/src/editor/source-repository'

class TestTextModel implements WorkspaceTextModel {
  readonly uri: string
  readonly #listeners = new Set<(event: WorkspaceTextModelChangeEvent) => void>()
  #value: string
  #version = 1
  #disposed = false

  constructor(uri: string, contents: string) {
    this.uri = uri
    this.#value = contents
  }

  getValue(): string {
    return this.#value
  }

  getVersionId(): number {
    return this.#version
  }

  createSnapshot(): { read(): string | null } {
    const value = this.#value
    let offset = 0

    return {
      read() {
        if (offset >= value.length) {
          return null
        }
        const chunk = value.slice(offset, offset + 2)
        offset += chunk.length
        return chunk
      }
    }
  }

  applyEdits(edits: readonly WorkspaceTextEdit[]): void {
    let nextValue = this.#value
    const changes: SourceTextChange[] = []

    for (const edit of edits) {
      changes.push({
        rangeOffset: edit.start,
        rangeLength: edit.end - edit.start,
        text: edit.insert
      })
      nextValue = `${nextValue.slice(0, edit.start)}${edit.insert}${nextValue.slice(edit.end)}`
    }

    this.#acceptValue(nextValue, { changes })
  }

  type(offset: number, text: string): void {
    this.#acceptValue(`${this.#value.slice(0, offset)}${text}${this.#value.slice(offset)}`, {
      changes: [{ rangeOffset: offset, rangeLength: 0, text }]
    })
  }

  onDidChangeContent(
    listener: (event: WorkspaceTextModelChangeEvent) => void
  ): { dispose(): void } {
    this.#listeners.add(listener)
    return { dispose: () => this.#listeners.delete(listener) }
  }

  dispose(): void {
    this.#disposed = true
    this.#listeners.clear()
  }

  isDisposed(): boolean {
    return this.#disposed
  }

  #acceptValue(nextValue: string, event: WorkspaceTextModelChangeEvent): void {
    this.#value = nextValue
    this.#version += 1
    for (const listener of [...this.#listeners]) {
      listener(event)
    }
  }
}

class TestTextModelFactory implements WorkspaceTextModelFactory {
  readonly models = new Map<string, TestTextModel>()
  readonly createModel = vi.fn(
    ({ uri, contents }: { filePath: string; uri: string; contents: string }) => {
      const model = new TestTextModel(uri, contents)
      this.models.set(uri, model)
      return model
    }
  )

  createUri(filePath: string): string {
    return `file://${filePath}`
  }
}

function createRepository(factory = new TestTextModelFactory()): {
  repository: WorkspaceSourceRepository
  factory: TestTextModelFactory
} {
  return {
    repository: new WorkspaceSourceRepository({
      id: 'workspace-1',
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': 'Main',
        '/workspace/chapter.typ': 'Chapter'
      },
      modelFactory: factory
    }),
    factory
  }
}

describe('WorkspaceSourceRepository', () => {
  test('keeps untouched files lazy and materializes one stable model per file', () => {
    const { repository, factory } = createRepository()

    expect(repository.getSnapshot().files.get('/workspace/main.typ')?.text.getText()).toBe(
      'Main'
    )
    expect(factory.createModel).not.toHaveBeenCalled()

    const first = repository.getModel('/workspace/main.typ')
    const second = repository.getModel('/workspace/main.typ')

    expect(first).toBe(second)
    expect(factory.createModel).toHaveBeenCalledTimes(1)
    expect(repository.getSnapshot().revision).toBe(0)
  })

  test('publishes every native model change synchronously without a second writable string', () => {
    const { repository } = createRepository()
    const model = repository.getModel('/workspace/main.typ') as TestTextModel
    const changes: Array<{ revision: number; fileVersion: number; text: string }> = []
    repository.subscribe((change) => {
      const file = change.files[0]
      if (!file) {
        throw new Error('Expected source file change')
      }
      changes.push({
        revision: change.workspaceRevision,
        fileVersion: file.fileVersion,
        text: change.snapshot.files.get(file.filePath)?.text.getText() ?? ''
      })
    })

    for (const character of ['t', 'e', 's', 't']) {
      model.type(model.getValue().length, character)
    }

    expect(changes).toEqual([
      { revision: 1, fileVersion: 1, text: 'Maint' },
      { revision: 2, fileVersion: 2, text: 'Mainte' },
      { revision: 3, fileVersion: 3, text: 'Maintes' },
      { revision: 4, fileVersion: 4, text: 'Maintest' }
    ])
    expect(repository.getSnapshot().files.get('/workspace/main.typ')).toMatchObject({
      version: 4,
      modelVersion: 5
    })
  })

  test('reuses the immutable resource index across text-only revisions', () => {
    const factory = new TestTextModelFactory()
    const resources = Object.fromEntries(
      Array.from({ length: 6_000 }, (_, index) => {
        const path = `/workspace/assets/image-${index}.png`
        return [path, { path, kind: 'image' as const }]
      })
    )
    const repository = new WorkspaceSourceRepository({
      id: 'workspace-1',
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': 'Main' },
      resources,
      modelFactory: factory
    })
    const resourceSnapshot = repository.getSnapshot().resources
    const subscriber = vi.fn()
    repository.subscribe(subscriber)

    const model = repository.getModel('/workspace/main.typ') as TestTextModel
    model.type(model.getValue().length, '!')

    expect(repository.getSnapshot().resources).toBe(resourceSnapshot)
    expect(subscriber).toHaveBeenCalledWith(
      expect.objectContaining({ resourcesChanged: false })
    )
  })

  test('keeps old source snapshots stable and reads each model snapshot lazily once', () => {
    const { repository } = createRepository()
    const model = repository.getModel('/workspace/main.typ') as TestTextModel
    model.type(4, '!')
    const accepted = repository.getSnapshot()
    const text = accepted.files.get('/workspace/main.typ')?.text

    model.type(5, '?')

    expect(text?.getText()).toBe('Main!')
    expect(text?.getText()).toBe('Main!')
    expect(repository.getSnapshot().files.get('/workspace/main.typ')?.text.getText()).toBe(
      'Main!?'
    )
  })

  test('queues subscriber reentrancy so every subscriber observes ordered change events', () => {
    const { repository } = createRepository()
    const model = repository.getModel('/workspace/main.typ') as TestTextModel
    const first: number[] = []
    const second: number[] = []

    repository.subscribe((change) => {
      first.push(change.workspaceRevision)
      if (change.workspaceRevision === 1) {
        model.type(model.getValue().length, '2')
      }
    })
    repository.subscribe((change) => {
      second.push(change.workspaceRevision)
    })

    model.type(model.getValue().length, '1')

    expect(first).toEqual([1, 2])
    expect(second).toEqual([1, 2])
  })

  test('applies a validated multi-splice command as one repository revision', () => {
    const { repository } = createRepository()
    const changes = vi.fn()
    repository.subscribe(changes)

    const result = repository.applyTextEdit({
      workspaceId: 'workspace-1',
      workspaceRevision: 0,
      filePath: '/workspace/main.typ',
      fileVersion: 0,
      edits: [
        { start: 0, end: 1, insert: 'm' },
        { start: 4, end: 4, insert: '!' }
      ]
    })

    expect(result.status).toBe('applied')
    expect(repository.getSnapshot().revision).toBe(1)
    expect(repository.getSnapshot().files.get('/workspace/main.typ')?.text.getText()).toBe(
      'main!'
    )
    expect(changes).toHaveBeenCalledTimes(1)
    expect(changes.mock.calls[0]?.[0]).toMatchObject({
      origin: 'command',
      workspaceRevision: 1,
      files: [{ fileVersion: 1 }]
    })
  })

  test('rejects stale, out-of-range, overlapping, and ambiguous insertion edits before materializing', () => {
    const { repository, factory } = createRepository()
    const base = {
      workspaceId: 'workspace-1',
      workspaceRevision: 0,
      filePath: '/workspace/main.typ',
      fileVersion: 0
    }

    expect(repository.applyTextEdit({ ...base, workspaceRevision: 1, edits: [] })).toEqual({
      status: 'stale',
      currentRevision: 0,
      currentFileVersion: 0
    })
    expect(
      repository.applyTextEdit({ ...base, edits: [{ start: 0, end: 99, insert: '' }] })
    ).toMatchObject({ status: 'invalid' })
    expect(
      repository.applyTextEdit({
        ...base,
        edits: [
          { start: 0, end: 2, insert: '' },
          { start: 1, end: 3, insert: '' }
        ]
      })
    ).toMatchObject({ status: 'invalid' })
    expect(
      repository.applyTextEdit({
        ...base,
        edits: [
          { start: 2, end: 2, insert: 'a' },
          { start: 2, end: 2, insert: 'b' }
        ]
      })
    ).toMatchObject({ status: 'invalid' })
    expect(factory.createModel).not.toHaveBeenCalled()
  })

  test('returns noop without changing versions or materializing a model', () => {
    const { repository, factory } = createRepository()

    const result = repository.applyTextEdit({
      workspaceId: 'workspace-1',
      workspaceRevision: 0,
      filePath: '/workspace/main.typ',
      fileVersion: 0,
      edits: [{ start: 0, end: 4, insert: 'Main' }]
    })

    expect(result.status).toBe('noop')
    expect(repository.getSnapshot().revision).toBe(0)
    expect(factory.createModel).not.toHaveBeenCalled()
  })

  test('keeps Monaco-style preedit transient and publishes composition end once', () => {
    const { repository } = createRepository()
    const model = repository.getModel('/workspace/main.typ') as TestTextModel
    const subscriber = vi.fn()
    const previewSubscriber = vi.fn()
    repository.subscribe(subscriber)
    repository.subscribeCompositionPreview(previewSubscriber)

    const started = repository.beginComposition('/workspace/main.typ')
    model.type(4, 'n')
    model.type(5, 'i')

    expect(started.text.getText()).toBe('Main')
    expect(repository.getSnapshot().revision).toBe(0)
    expect(repository.getSnapshot().files.get('/workspace/main.typ')?.text.getText()).toBe(
      'Main'
    )
    expect(repository.getCompositionSnapshot()).toMatchObject({
      filePath: '/workspace/main.typ',
      startModelVersion: 1,
      currentModelVersion: 3
    })
    expect(repository.getCompositionSnapshot().text.getText()).toBe('Mainni')
    expect(subscriber).not.toHaveBeenCalled()
    expect(previewSubscriber).toHaveBeenCalledTimes(2)
    expect(previewSubscriber.mock.calls.map(([preview]) => preview.text.getText())).toEqual([
      'Mainn',
      'Mainni'
    ])
    expect(previewSubscriber.mock.calls.at(-1)?.[0]).toMatchObject({
      origin: 'composition-preview',
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      workspaceRevision: 0,
      filePath: '/workspace/main.typ',
      startModelVersion: 1,
      currentModelVersion: 3
    })

    repository.endComposition('/workspace/main.typ')

    expect(repository.getSnapshot().revision).toBe(1)
    expect(repository.getSnapshot().files.get('/workspace/main.typ')?.version).toBe(1)
    expect(repository.getSnapshot().files.get('/workspace/main.typ')?.text.getText()).toBe(
      'Mainni'
    )
    expect(subscriber).toHaveBeenCalledTimes(1)
    expect(subscriber.mock.calls[0]?.[0]).toMatchObject({
      origin: 'composition',
      files: [
        {
          changes: [{ rangeOffset: 0, rangeLength: 4, text: 'Mainni' }]
        }
      ]
    })
  })

  test('publishes nothing when Monaco restores the committed text before composition cancel', () => {
    const { repository } = createRepository()
    const model = repository.getModel('/workspace/main.typ') as TestTextModel
    const subscriber = vi.fn()
    const previewSubscriber = vi.fn()
    repository.subscribe(subscriber)
    repository.subscribeCompositionPreview(previewSubscriber)
    repository.beginComposition('/workspace/main.typ')
    model.type(4, 'x')
    model.applyEdits([{ start: 4, end: 5, insert: '' }])

    repository.cancelComposition('/workspace/main.typ')

    expect(repository.getSnapshot().revision).toBe(0)
    expect(repository.getSnapshot().files.get('/workspace/main.typ')?.text.getText()).toBe(
      'Main'
    )
    expect(subscriber).not.toHaveBeenCalled()
    expect(previewSubscriber.mock.calls.map(([preview]) => preview.text.getText())).toEqual([
      'Mainx',
      'Main'
    ])
  })

  test('blocks canonical commands until active composition ends or cancels', () => {
    const { repository } = createRepository()
    repository.beginComposition('/workspace/main.typ')

    expect(() =>
      repository.applyTextEdit({
        workspaceId: 'workspace-1',
        workspaceRevision: 0,
        filePath: '/workspace/main.typ',
        fileVersion: 0,
        edits: [{ start: 0, end: 0, insert: 'A' }]
      })
    ).toThrow('active composition')
  })

  test('reconciles an external baseline without replacing unchanged materialized models', () => {
    const { repository } = createRepository()
    const model = repository.getModel('/workspace/main.typ') as TestTextModel
    const subscriber = vi.fn()
    repository.subscribe(subscriber)

    repository.replaceBaseline({
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': 'Main',
        '/workspace/new.typ': 'New'
      },
      resources: {
        '/workspace/image.svg': {
          path: '/workspace/image.svg',
          kind: 'image',
          contentsBase64: 'PHN2Zy8+'
        }
      }
    })

    expect(repository.getModel('/workspace/main.typ')).toBe(model)
    expect(model.isDisposed()).toBe(false)
    expect(repository.getSnapshot().files.has('/workspace/chapter.typ')).toBe(false)
    expect(repository.getSnapshot().files.get('/workspace/new.typ')?.text.getText()).toBe('New')
    expect(repository.getSnapshot().resources.has('/workspace/image.svg')).toBe(true)
    expect(repository.getSnapshot().revision).toBe(1)
    expect(subscriber).toHaveBeenCalledWith(expect.objectContaining({ origin: 'workspace' }))
  })

  test('replaces a changed materialized baseline in one workspace revision', () => {
    const { repository } = createRepository()
    const model = repository.getModel('/workspace/main.typ') as TestTextModel
    const subscriber = vi.fn()
    repository.subscribe(subscriber)

    repository.replaceBaseline({
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': 'External',
        '/workspace/chapter.typ': 'Chapter'
      }
    })

    expect(repository.getModel('/workspace/main.typ')).toBe(model)
    expect(model.getValue()).toBe('External')
    expect(repository.getSnapshot().files.get('/workspace/main.typ')).toMatchObject({
      version: 1
    })
    expect(repository.getSnapshot().revision).toBe(1)
    expect(subscriber).toHaveBeenCalledTimes(1)
  })

  test('disposes models and ignores stale model events after workspace close', () => {
    const { repository } = createRepository()
    const model = repository.getModel('/workspace/main.typ') as TestTextModel
    const subscriber = vi.fn()
    repository.subscribe(subscriber)

    repository.dispose()

    expect(model.isDisposed()).toBe(true)
    expect(() => repository.getSnapshot()).toThrow('disposed')
    expect(subscriber).not.toHaveBeenCalled()
  })
})
