import {
  createReaderSourceTextSnapshot,
  createStringSourceTextSnapshot
} from './source-text-snapshot'
import type {
  Disposable,
  SourceTextChange,
  WorkspaceSourceChange,
  WorkspaceSourceEditCommand,
  WorkspaceSourceEditResult,
  WorkspaceSourceFileSnapshot,
  WorkspaceSourceRepositoryOptions,
  WorkspaceSourceSnapshot,
  WorkspaceTextEdit,
  WorkspaceTextModel,
  WorkspaceTextModelChangeEvent
} from './types'

interface RawSourceFile {
  kind: 'raw'
  path: string
  contents: string
  version: number
}

interface MaterializedSourceFile {
  kind: 'model'
  path: string
  model: WorkspaceTextModel
  modelSubscription: Disposable
  text: WorkspaceSourceFileSnapshot['text']
  version: number
}

type SourceFile = RawSourceFile | MaterializedSourceFile

interface PendingModelChange {
  file: MaterializedSourceFile
  changes: SourceTextChange[]
  isUndoing: boolean
  isRedoing: boolean
}

type WorkspaceSourceSubscriber = (change: WorkspaceSourceChange) => void

export class WorkspaceSourceRepository {
  readonly #id: string
  readonly #rootPath: string
  readonly #mainFilePath: string
  readonly #modelFactory: WorkspaceSourceRepositoryOptions['modelFactory']
  readonly #files = new Map<string, SourceFile>()
  readonly #resources: WorkspaceSourceSnapshot['resources']
  readonly #subscribers = new Set<WorkspaceSourceSubscriber>()
  readonly #notificationQueue: WorkspaceSourceChange[] = []

  #revision = 0
  #snapshot: WorkspaceSourceSnapshot
  #pendingCommandChange: PendingModelChange | null = null
  #publishing = false
  #disposed = false

  constructor(options: WorkspaceSourceRepositoryOptions) {
    this.#id = requireNonEmpty(options.id, 'workspace id')
    this.#rootPath = requireNonEmpty(options.rootPath, 'workspace root path')
    this.#mainFilePath = requireNonEmpty(options.mainFilePath, 'main file path')
    this.#modelFactory = options.modelFactory

    for (const [path, contents] of Object.entries(options.files)) {
      this.#files.set(path, {
        kind: 'raw',
        path,
        contents,
        version: 0
      })
    }

    if (!this.#files.has(this.#mainFilePath)) {
      throw new Error(`Workspace main file does not exist: ${this.#mainFilePath}`)
    }

    this.#resources = new Map(
      Object.entries(options.resources ?? {}).map(([path, resource]) => [
        path,
        Object.freeze({ ...resource, path })
      ])
    )
    this.#snapshot = this.#createSnapshot()
  }

  getSnapshot(): WorkspaceSourceSnapshot {
    this.#assertActive()
    return this.#snapshot
  }

  getModel(filePath: string): WorkspaceTextModel {
    this.#assertActive()
    const current = this.#files.get(filePath)

    if (!current) {
      throw new Error(`Workspace source file does not exist: ${filePath}`)
    }

    if (current.kind === 'model') {
      return current.model
    }

    const model = this.#modelFactory.createModel({
      filePath,
      uri: this.#modelFactory.createUri(filePath),
      contents: current.contents
    })

    if (model.getValue() !== current.contents) {
      model.dispose()
      throw new Error(`Workspace text model did not preserve initial contents: ${filePath}`)
    }

    const materialized: MaterializedSourceFile = {
      kind: 'model',
      path: filePath,
      model,
      modelSubscription: { dispose() {} },
      text: createStringSourceTextSnapshot(current.contents),
      version: current.version
    }
    materialized.modelSubscription = model.onDidChangeContent((event) => {
      this.#acceptModelChange(materialized, event)
    })
    this.#files.set(filePath, materialized)

    return model
  }

  subscribe(subscriber: WorkspaceSourceSubscriber): Disposable {
    this.#assertActive()
    this.#subscribers.add(subscriber)

    return {
      dispose: () => {
        this.#subscribers.delete(subscriber)
      }
    }
  }

  applyTextEdit(command: WorkspaceSourceEditCommand): WorkspaceSourceEditResult {
    this.#assertActive()
    const currentFile = this.#files.get(command.filePath)

    if (!currentFile) {
      return {
        status: 'invalid',
        reason: `Workspace source file does not exist: ${command.filePath}`
      }
    }

    if (
      command.workspaceId !== this.#id ||
      command.workspaceRevision !== this.#revision ||
      command.fileVersion !== currentFile.version
    ) {
      return {
        status: 'stale',
        currentRevision: this.#revision,
        currentFileVersion: currentFile.version
      }
    }

    const currentText = this.#readFileText(currentFile)
    const validatedEdits = validateTextEdits(command.edits, currentText.length)
    if ('reason' in validatedEdits) {
      return { status: 'invalid', reason: validatedEdits.reason }
    }

    if (
      validatedEdits.edits.length === 0 ||
      validatedEdits.edits.every(
        (edit) => currentText.slice(edit.start, edit.end) === edit.insert
      )
    ) {
      return { status: 'noop', snapshot: this.#snapshot }
    }

    const model = this.getModel(command.filePath)
    this.#pendingCommandChange = {
      file: this.#requireMaterializedFile(command.filePath),
      changes: [],
      isUndoing: false,
      isRedoing: false
    }

    try {
      model.applyEdits(validatedEdits.edits)
    } catch (error) {
      this.#pendingCommandChange = null
      throw error
    }

    const pendingChange = this.#pendingCommandChange
    this.#pendingCommandChange = null

    if (!pendingChange || pendingChange.changes.length === 0) {
      throw new Error('Workspace text model applied an edit without a content change event')
    }

    this.#publishModelChange(pendingChange, 'command')
    return { status: 'applied', snapshot: this.#snapshot }
  }

  dispose(): void {
    if (this.#disposed) {
      return
    }

    this.#disposed = true
    this.#subscribers.clear()
    this.#notificationQueue.length = 0

    for (const file of this.#files.values()) {
      if (file.kind === 'model') {
        file.modelSubscription.dispose()
        file.model.dispose()
      }
    }

    this.#files.clear()
  }

  #acceptModelChange(
    file: MaterializedSourceFile,
    event: WorkspaceTextModelChangeEvent
  ): void {
    if (this.#disposed || this.#files.get(file.path) !== file) {
      return
    }

    const changes = event.changes.map((change) => ({ ...change }))
    if (changes.length === 0) {
      return
    }

    if (this.#pendingCommandChange) {
      if (this.#pendingCommandChange.file !== file) {
        throw new Error('A single-file source command changed an unrelated model')
      }

      this.#pendingCommandChange.changes.push(...changes)
      this.#pendingCommandChange.isUndoing ||= event.isUndoing === true
      this.#pendingCommandChange.isRedoing ||= event.isRedoing === true
      return
    }

    this.#publishModelChange(
      {
        file,
        changes,
        isUndoing: event.isUndoing === true,
        isRedoing: event.isRedoing === true
      },
      'native'
    )
  }

  #publishModelChange(
    pending: PendingModelChange,
    origin: WorkspaceSourceChange['origin']
  ): void {
    pending.file.version += 1
    pending.file.text = createReaderSourceTextSnapshot(pending.file.model.createSnapshot())
    this.#revision += 1
    this.#snapshot = this.#createSnapshot()

    this.#notificationQueue.push({
      workspaceId: this.#id,
      workspaceRevision: this.#revision,
      filePath: pending.file.path,
      fileVersion: pending.file.version,
      modelVersion: pending.file.model.getVersionId(),
      changes: pending.changes,
      origin,
      isUndoing: pending.isUndoing,
      isRedoing: pending.isRedoing,
      snapshot: this.#snapshot
    })
    this.#flushNotifications()
  }

  #flushNotifications(): void {
    if (this.#publishing) {
      return
    }

    this.#publishing = true
    try {
      while (this.#notificationQueue.length > 0) {
        const change = this.#notificationQueue.shift()
        if (!change) {
          continue
        }

        for (const subscriber of [...this.#subscribers]) {
          if (this.#subscribers.has(subscriber)) {
            subscriber(change)
          }
        }
      }
    } finally {
      this.#publishing = false
    }
  }

  #createSnapshot(): WorkspaceSourceSnapshot {
    return Object.freeze({
      id: this.#id,
      rootPath: this.#rootPath,
      mainFilePath: this.#mainFilePath,
      files: new Map(
        [...this.#files].map(([path, file]) => [path, this.#createFileSnapshot(file)])
      ),
      resources: this.#resources,
      revision: this.#revision
    })
  }

  #createFileSnapshot(file: SourceFile): WorkspaceSourceFileSnapshot {
    if (file.kind === 'raw') {
      return Object.freeze({
        path: file.path,
        text: createStringSourceTextSnapshot(file.contents),
        version: file.version,
        modelVersion: null
      })
    }

    return Object.freeze({
      path: file.path,
      text: file.text,
      version: file.version,
      modelVersion: file.model.getVersionId()
    })
  }

  #readFileText(file: SourceFile): string {
    return file.kind === 'raw' ? file.contents : file.model.getValue()
  }

  #requireMaterializedFile(filePath: string): MaterializedSourceFile {
    const file = this.#files.get(filePath)
    if (file?.kind !== 'model') {
      throw new Error(`Workspace source file is not materialized: ${filePath}`)
    }
    return file
  }

  #assertActive(): void {
    if (this.#disposed) {
      throw new Error('Workspace source repository has been disposed')
    }
  }
}

function validateTextEdits(
  edits: readonly WorkspaceTextEdit[],
  textLength: number
): { edits: WorkspaceTextEdit[] } | { reason: string } {
  const normalized = edits.map((edit) => ({ ...edit }))

  for (const edit of normalized) {
    if (
      !Number.isInteger(edit.start) ||
      !Number.isInteger(edit.end) ||
      edit.start < 0 ||
      edit.end < edit.start ||
      edit.end > textLength
    ) {
      return { reason: `Invalid UTF-16 source range: ${edit.start}..${edit.end}` }
    }
  }

  normalized.sort((left, right) => left.start - right.start || left.end - right.end)

  for (let index = 1; index < normalized.length; index += 1) {
    const previous = normalized[index - 1]
    const current = normalized[index]
    if (
      current.start < previous.end ||
      (current.start === previous.start &&
        (current.start === current.end || previous.start === previous.end))
    ) {
      return { reason: 'Source edits overlap or have an ambiguous shared insertion point' }
    }
  }

  return {
    edits: normalized.sort((left, right) => right.start - left.start || right.end - left.end)
  }
}

function requireNonEmpty(value: string, label: string): string {
  if (value.length === 0) {
    throw new Error(`Expected a non-empty ${label}`)
  }
  return value
}
