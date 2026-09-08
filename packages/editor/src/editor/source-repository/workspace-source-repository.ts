import { requireNonEmpty, copySelections } from './source-repository-values'
import { copyWorkspaceEntryModes, equalWorkspaceEntryModes } from '@tylina/editor-host/workspace-entry-modes'
import { SourceEventQueue } from './source-event-queue'
import { assertWorkspaceFolders, equalWorkspaceFolders } from './workspace-folders'
import {
  createReaderSourceTextSnapshot,
  createStringSourceTextSnapshot
} from './source-text-snapshot'
import { normalizeWorkspaceTextEdits } from './workspace-text-edits'
import { areResourcesEqual, areResourceMapsEqual } from './workspace-resources'
import type {
  Disposable,
  SourceTextChange,
  WorkspaceSourceChange,
  WorkspaceSourceBaseline,
  WorkspaceSourceCompositionPreview,
  WorkspaceSourceCompositionSnapshot,
  WorkspaceSourceEditCommand,
  WorkspaceSourceEditResult,
  WorkspaceSourceFileSnapshot,
  WorkspaceSourceRepositoryOptions,
  WorkspaceSourceResource,
  WorkspaceSourceSnapshot,
  WorkspaceTextModel,
  WorkspaceTextModelChangeEvent,
  WorkspaceTextSelection
} from './types'

export { normalizeWorkspaceTextEdits } from './workspace-text-edits'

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
  resultingSelections: WorkspaceTextSelection[] | null
}

interface WorkspaceMutation {
  origin: WorkspaceSourceChange['origin']
  changes: Map<string, PendingModelChange>
  foldersBefore?: readonly string[]
  entryModesBefore?: Readonly<Record<string, number>>
  resourceRestores: Map<string, WorkspaceSourceResource | null>
  fileSetChanged: boolean
}

export interface WorkspaceTextFileCreation {
  filePath: string
  contents: string
}

export interface WorkspaceTextFileLifecycle {
  readonly historyModels: readonly WorkspaceTextModel[]
  preflight(direction: 'undo' | 'redo'): string | null
  undo(): void
  redo(): void
}

export interface PreparedWorkspaceTextFileLifecycle {
  readonly historyModels: readonly WorkspaceTextModel[]
  readonly lifecycle: WorkspaceTextFileLifecycle
  commit(): void
  rollback(): void
}

interface SourceComposition {
  file: MaterializedSourceFile
  startModelVersion: number
  committedText: WorkspaceSourceFileSnapshot['text']
  committedTextLength: number
  changed: boolean
}

type WorkspaceSourceSubscriber = (change: WorkspaceSourceChange) => void
type WorkspaceSourceCompositionPreviewSubscriber = (
  preview: WorkspaceSourceCompositionPreview
) => void

export class WorkspaceSourceRepository {
  readonly #id: string
  readonly #rootPath: string
  #mainFilePath: string | null
  readonly #modelFactory: WorkspaceSourceRepositoryOptions['modelFactory']
  readonly #files = new Map<string, SourceFile>()
  readonly #detachedFiles = new Set<MaterializedSourceFile>()
  readonly #resources = new Map<string, WorkspaceSourceResource>()
  #resourceSnapshot: ReadonlyMap<string, WorkspaceSourceResource> = new Map()
  readonly #events = new SourceEventQueue<WorkspaceSourceChange>()
  #folders: readonly string[] = []
  #entryModes: Readonly<Record<string, number>> = Object.freeze({})
  readonly #compositionPreviewSubscribers =
    new Set<WorkspaceSourceCompositionPreviewSubscriber>()

  #revision = 0
  #sourceRevision = 0
  #snapshot: WorkspaceSourceSnapshot
  #mutation: WorkspaceMutation | null = null
  #composition: SourceComposition | null = null
  #disposed = false

  constructor(options: WorkspaceSourceRepositoryOptions) {
    this.#id = requireNonEmpty(options.id, 'workspace id')
    this.#rootPath = requireNonEmpty(options.rootPath, 'workspace root path')
    this.#mainFilePath = options.mainFilePath === null ? null : requireNonEmpty(options.mainFilePath, 'main file path')
    this.#modelFactory = options.modelFactory

    for (const [path, contents] of Object.entries(options.files)) {
      this.#files.set(path, {
        kind: 'raw',
        path,
        contents,
        version: 0
      })
    }

    if (this.#mainFilePath !== null && !this.#files.has(this.#mainFilePath)) {
      throw new Error(`Workspace main file does not exist: ${this.#mainFilePath}`)
    }

    for (const [path, resource] of Object.entries(options.resources ?? {})) {
      this.#resources.set(path, Object.freeze({ ...resource, path }))
    }
    this.#resourceSnapshot = new Map(this.#resources)
    this.#folders = Object.freeze([...(options.folders ?? [])])
    this.#entryModes = copyWorkspaceEntryModes(this.#rootPath, options.entryModes)
    assertWorkspaceFolders(this.#rootPath, this.#folders, [...this.#files.keys(), ...this.#resources.keys()])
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
    this.#events.subscribers.add(subscriber)

    return {
      dispose: () => {
        this.#events.subscribers.delete(subscriber)
      }
    }
  }

  subscribeCompositionPreview(
    subscriber: WorkspaceSourceCompositionPreviewSubscriber
  ): Disposable {
    this.#assertActive()
    this.#compositionPreviewSubscribers.add(subscriber)

    return {
      dispose: () => {
        this.#compositionPreviewSubscribers.delete(subscriber)
      }
    }
  }

  getMaterializedModels(): readonly WorkspaceTextModel[] {
    this.#assertActive()
    return [...this.#files.values()].flatMap((file) =>
      file.kind === 'model' ? [file.model] : []
    )
  }

  getMaterializedModel(filePath: string): WorkspaceTextModel | null {
    this.#assertActive()
    const file = this.#files.get(filePath)
    return file?.kind === 'model' ? file.model : null
  }

  /** Retained models participate in Undo only; they never reappear in canonical snapshots. */
  getRetainedHistoryModel(path: string): WorkspaceTextModel | null {
    this.#assertActive()
    return [...this.#detachedFiles].find((file) => file.path === path)?.model ?? null
  }

  hasDetachedFile(path: string): boolean {
    return [...this.#detachedFiles].some((file) => file.path === path)
  }

  discardDetachedFiles(): void {
    this.#assertActive()
    for (const file of this.#detachedFiles) {
      file.modelSubscription.dispose()
      file.model.dispose()
    }
    this.#detachedFiles.clear()
  }

  replaceBaseline(baseline: WorkspaceSourceBaseline): WorkspaceSourceSnapshot {
    this.#assertActive()
    if (this.#composition || this.#mutation) {
      throw new Error('Cannot replace workspace baseline during an active edit')
    }
    if (baseline.mainFilePath !== null && baseline.files[baseline.mainFilePath] === undefined) {
      throw new Error(`Workspace baseline main file does not exist: ${baseline.mainFilePath}`)
    }

    const nextResources = new Map(
      Object.entries(baseline.resources ?? {}).map(([path, resource]) => [
        path,
        Object.freeze({ ...resource, path })
      ])
    )
    const changedPaths = new Set<string>()
    for (const [path, file] of this.#files) {
      if (baseline.files[path] !== this.#readFileText(file)) {
        changedPaths.add(path)
      }
    }
    for (const path of Object.keys(baseline.files)) {
      if (!this.#files.has(path)) {
        changedPaths.add(path)
      }
    }
    const entryModes = copyWorkspaceEntryModes(this.#rootPath, baseline.entryModes ?? this.#entryModes)
    const modesChanged = !equalWorkspaceEntryModes(this.#entryModes, entryModes)
    const folders = baseline.folders ?? this.#folders
    assertWorkspaceFolders(this.#rootPath, folders, [...Object.keys(baseline.files), ...Object.keys(baseline.resources ?? {})])
    const foldersChanged = !equalWorkspaceFolders(this.#folders, folders)
    const resourcesChanged = !areResourceMapsEqual(this.#resources, nextResources)
    if (
      changedPaths.size === 0 &&
      !resourcesChanged && !foldersChanged && !modesChanged &&
      baseline.mainFilePath === this.#mainFilePath
    ) {
      return this.#snapshot
    }

    const changedModels: Array<{ file: MaterializedSourceFile; before: string }> = []
    this.#mutation = {
      origin: 'workspace',
      changes: new Map(),
      resourceRestores: new Map(),
      fileSetChanged: false
    }
    try {
      for (const path of changedPaths) {
        const current = this.#files.get(path)
        const nextText = baseline.files[path]
        if (current?.kind !== 'model' || nextText === undefined) {
          continue
        }
        const before = current.model.getValue()
        changedModels.push({ file: current, before })
        current.model.applyEdits([{ start: 0, end: before.length, insert: nextText }], null, null,
          nextText.includes('\r\n') ? '\r\n' : '\n')
      }
    } catch (error) {
      for (const { file, before } of changedModels.reverse()) {
        const current = file.model.getValue()
        if (current !== before) {
          file.model.applyEdits([{ start: 0, end: current.length, insert: before }], null, null,
            before.includes('\r\n') ? '\r\n' : '\n')
        }
      }
      this.#mutation = null
      throw error
    }

    const mutation = this.#mutation
    this.#mutation = null
    for (const [path, current] of [...this.#files]) {
      const nextText = baseline.files[path]
      if (nextText === undefined) {
        if (current.kind === 'model') {
          current.modelSubscription.dispose()
          current.model.dispose()
        }
        this.#files.delete(path)
      } else if (current.kind === 'raw' && current.contents !== nextText) {
        this.#files.set(path, {
          ...current,
          contents: nextText,
          version: current.version + 1
        })
      }
    }
    for (const [path, contents] of Object.entries(baseline.files)) {
      if (!this.#files.has(path)) {
        this.#files.set(path, { kind: 'raw', path, contents, version: 0 })
      }
    }
    this.#resources.clear()
    for (const [path, resource] of nextResources) {
      this.#resources.set(path, resource)
    }
    this.#folders = Object.freeze([...folders])
    this.#entryModes = entryModes
    const mainChanged = this.#mainFilePath !== baseline.mainFilePath
    this.#mainFilePath = baseline.mainFilePath

    const pendingChanges = [...(mutation?.changes.values() ?? [])]
    for (const pending of pendingChanges) {
      pending.file.version += 1
      pending.file.text = createReaderSourceTextSnapshot(pending.file.model.createSnapshot())
    }
    this.#revision += 1
    if (changedPaths.size || resourcesChanged || foldersChanged || mainChanged) this.#sourceRevision += 1
    if (resourcesChanged) {
      this.#resourceSnapshot = new Map(this.#resources)
    }
    this.#snapshot = this.#createSnapshot()
    this.#events.pending.push({
      workspaceId: this.#id,
      workspaceRevision: this.#revision,
      files: pendingChanges.map((pending) => ({
        filePath: pending.file.path,
        fileVersion: pending.file.version,
        modelVersion: pending.file.model.getVersionId(),
        changes: pending.changes,
        isUndoing: false,
        isRedoing: false,
        resultingSelections: null
      })),
      origin: 'workspace',
      fileSetChanged: changedPaths.size > 0 || foldersChanged || modesChanged,
      resourcesChanged,
      snapshot: this.#snapshot
    })
    this.#events.flush()
    return this.#snapshot
  }

  setMainFilePath(filePath: string | null): WorkspaceSourceSnapshot {
    this.#assertActive()
    if (this.#composition || this.#mutation) {
      throw new Error('Cannot switch workspace main file during an active edit')
    }
    if (filePath !== null && !this.#files.has(filePath)) {
      throw new Error(`Workspace main file does not exist: ${filePath}`)
    }
    if (filePath === this.#mainFilePath) {
      return this.#snapshot
    }

    this.#mainFilePath = filePath
    this.#revision += 1
    this.#sourceRevision += 1
    this.#snapshot = this.#createSnapshot()
    this.#events.pending.push({
      workspaceId: this.#id,
      workspaceRevision: this.#revision,
      files: [],
      origin: 'workspace',
      fileSetChanged: false,
      resourcesChanged: false,
      snapshot: this.#snapshot
    })
    this.#events.flush()
    return this.#snapshot
  }

  beginComposition(filePath: string): WorkspaceSourceCompositionSnapshot {
    this.#assertActive()
    if (this.#mutation) {
      throw new Error('Cannot start source composition during a workspace mutation')
    }
    if (this.#composition) {
      throw new Error('Workspace source repository already has an active composition')
    }

    const model = this.getModel(filePath)
    const file = this.#requireMaterializedFile(filePath)
    const committedText = file.text
    this.#composition = {
      file,
      startModelVersion: model.getVersionId(),
      committedText,
      committedTextLength: committedText.getText().length,
      changed: false
    }
    return this.getCompositionSnapshot()
  }

  getCompositionSnapshot(): WorkspaceSourceCompositionSnapshot {
    this.#assertActive()
    const composition = this.#composition
    if (!composition) {
      throw new Error('Workspace source repository has no active composition')
    }

    return Object.freeze({
      filePath: composition.file.path,
      startModelVersion: composition.startModelVersion,
      currentModelVersion: composition.file.model.getVersionId(),
      text: createReaderSourceTextSnapshot(composition.file.model.createSnapshot())
    })
  }

  hasActiveComposition(): boolean {
    this.#assertActive()
    return this.#composition !== null
  }

  endComposition(filePath: string): WorkspaceSourceSnapshot {
    const composition = this.#requireComposition(filePath)
    this.#composition = null

    const finalText = composition.file.model.getValue()
    if (!composition.changed || finalText === composition.committedText.getText()) {
      return this.#snapshot
    }

    this.#publishChanges('composition', [
      {
        file: composition.file,
        changes: [
          {
            rangeOffset: 0,
            rangeLength: composition.committedTextLength,
            text: finalText
          }
        ],
        isUndoing: false,
        isRedoing: false,
        resultingSelections: null
      }
    ])
    return this.#snapshot
  }

  cancelComposition(filePath: string): WorkspaceSourceSnapshot {
    const composition = this.#requireComposition(filePath)
    if (composition.file.model.getValue() !== composition.committedText.getText()) {
      throw new Error('Monaco did not restore the committed source before composition cancel')
    }
    this.#composition = null
    return this.#snapshot
  }

  runWorkspaceMutation<Result>(
    origin: Exclude<WorkspaceSourceChange['origin'], 'native'>,
    operation: () => Result
  ): Result {
    this.#beginMutation(origin)
    try {
      const result = operation()
      this.#finishMutation()
      return result
    } catch (error) {
      this.#cancelMutation()
      throw error
    }
  }

  async runWorkspaceMutationAsync<Result>(
    origin: Exclude<WorkspaceSourceChange['origin'], 'native'>,
    operation: () => Promise<Result>
  ): Promise<Result> {
    this.#beginMutation(origin)
    try {
      const result = await operation()
      this.#finishMutation()
      return result
    } catch (error) {
      this.#cancelMutation()
      throw error
    }
  }

  stageEntryModes(modes: Readonly<Record<string, number>>): void {
    this.#assertActive()
    const next = copyWorkspaceEntryModes(this.#rootPath, modes), mutation = this.#mutation
    if (!mutation) throw new Error('Workspace permissions must change inside a workspace mutation')
    if (equalWorkspaceEntryModes(this.#entryModes, next)) return
    mutation.entryModesBefore ??= this.#entryModes
    this.#entryModes = next
  }

  stageFolders(folders: readonly string[]): void {
    this.#assertActive()
    const mutation = this.#mutation
    if (!mutation) throw new Error('Workspace folders must change inside a workspace mutation')
    if (equalWorkspaceFolders(this.#folders, folders)) return
    mutation.foldersBefore ??= this.#folders
    this.#folders = Object.freeze([...new Set(folders)])
    mutation.fileSetChanged = true
  }

  stageResourceCreations(resources: readonly WorkspaceSourceResource[]): void {
    this.#assertActive()
    const mutation = this.#mutation
    if (!mutation) {
      throw new Error('Workspace resources must be staged inside a workspace mutation')
    }
    for (const resource of resources) {
      const existing = this.#resources.get(resource.path)
      if (existing && !areResourcesEqual(existing, resource)) {
        throw new Error(`Workspace resource already exists: ${resource.path}`)
      }
      if (existing) continue
      mutation.resourceRestores.set(resource.path, null)
      this.#resources.set(resource.path, Object.freeze({ ...resource }))
    }
  }

  stageResourceChanges(changes: ReadonlyMap<string, WorkspaceSourceResource | null>): void {
    this.#assertActive()
    const mutation = this.#mutation
    if (!mutation) throw new Error('Workspace resources must change inside a workspace mutation')
    for (const [path, resource] of changes) {
      if (!mutation.resourceRestores.has(path)) mutation.resourceRestores.set(path, this.#resources.get(path) ?? null)
      if (resource) this.#resources.set(path, Object.freeze({ ...resource, path }))
      else this.#resources.delete(path)
    }
  }

  prepareTextFileLifecycle({
    createFiles,
    deleteFilePaths,
    nextMainFilePath
  }: {
    createFiles: readonly WorkspaceTextFileCreation[]
    deleteFilePaths: readonly string[]
    nextMainFilePath: string | null
  }): PreparedWorkspaceTextFileLifecycle {
    this.#assertActive()
    const mutation = this.#mutation
    if (!mutation) {
      throw new Error('Workspace text file lifecycle must be staged inside a mutation')
    }

    const previousMainFilePath = this.#mainFilePath
    const created: MaterializedSourceFile[] = []
    const deleted: MaterializedSourceFile[] = []
    let completed = false

    const rollbackCreatedFiles = (): void => {
      for (const file of created.reverse()) {
        if (this.#files.get(file.path) === file) this.#files.delete(file.path)
        this.#detachedFiles.delete(file)
        file.modelSubscription.dispose()
        file.model.dispose()
      }
    }

    try {
      for (const creation of createFiles) {
        if (this.#files.has(creation.filePath) || this.#resources.has(creation.filePath)) {
          throw new Error(`Workspace path already exists: ${creation.filePath}`)
        }
        this.#files.set(creation.filePath, {
          kind: 'raw',
          path: creation.filePath,
          contents: creation.contents,
          version: 0
        })
        this.getModel(creation.filePath)
        created.push(this.#requireMaterializedFile(creation.filePath))
      }

      for (const filePath of deleteFilePaths) {
        this.getModel(filePath)
        deleted.push(this.#requireMaterializedFile(filePath))
      }
    } catch (error) {
      rollbackCreatedFiles()
      throw error
    }

    const historyModels = [...created, ...deleted].map((file) => file.model)
    const preflight = (direction: 'undo' | 'redo'): string | null => {
      const expectAfter = direction === 'undo'
      const expectedMain = expectAfter ? nextMainFilePath : previousMainFilePath
      if (this.#mainFilePath !== expectedMain) {
        return `Workspace ${direction} main file changed: ${this.#mainFilePath}`
      }
      for (const file of created) {
        const attached = this.#files.get(file.path) === file
        if (attached !== expectAfter) {
          return `Workspace ${direction} file lifecycle changed: ${file.path}`
        }
      }
      for (const file of deleted) {
        const attached = this.#files.get(file.path) === file
        if (attached === expectAfter) {
          return `Workspace ${direction} file lifecycle changed: ${file.path}`
        }
      }
      return null
    }
    const applyState = (state: 'before' | 'after'): void => {
      const activeMutation = this.#mutation
      if (!activeMutation) {
        throw new Error('Workspace text file lifecycle changed outside a mutation')
      }
      if (state === 'before') {
        for (const file of created) this.#detachFile(file)
        for (const file of deleted) this.#attachFile(file)
        this.#mainFilePath = previousMainFilePath
      } else {
        for (const file of created) this.#attachFile(file)
        for (const file of deleted) this.#detachFile(file)
        this.#mainFilePath = nextMainFilePath
      }
      activeMutation.fileSetChanged = true
    }
    const lifecycle: WorkspaceTextFileLifecycle = {
      historyModels,
      preflight,
      undo: () => applyState('before'),
      redo: () => applyState('after')
    }
    return {
      historyModels,
      lifecycle,
      rollback: () => {
        if (completed) return
        completed = true
        rollbackCreatedFiles()
      },
      commit: () => {
        if (completed) {
          throw new Error('Workspace text file lifecycle was already completed')
        }
        completed = true
        for (const file of deleted) this.#detachFile(file)
        this.#mainFilePath = nextMainFilePath
        mutation.fileSetChanged = true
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
    const validatedEdits = normalizeWorkspaceTextEdits(command.edits, currentText.length)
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
    const changeCount = this.runWorkspaceMutation('command', () => {
      model.applyEdits(
        validatedEdits.edits,
        command.beforeSelections,
        command.afterSelections
      )
      return this.#mutation?.changes.size ?? 0
    })

    if (changeCount === 0) {
      throw new Error('Workspace text model applied an edit without a content change event')
    }

    return { status: 'applied', snapshot: this.#snapshot }
  }

  dispose(): void {
    if (this.#disposed) {
      return
    }

    this.discardDetachedFiles()
    this.#disposed = true
    this.#composition = null
    this.#events.subscribers.clear()
    this.#compositionPreviewSubscribers.clear()
    this.#events.pending.length = 0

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

    if (this.#composition?.file === file) {
      this.#composition.changed = true
      this.#publishCompositionPreview(this.#composition)
      return
    }

    if (this.#mutation) {
      const pending = this.#mutation.changes.get(file.path)
      if (pending) {
        pending.changes.push(...changes)
        pending.isUndoing ||= event.isUndoing === true
        pending.isRedoing ||= event.isRedoing === true
        pending.resultingSelections = copySelections(event.resultingSelections)
      } else {
        this.#mutation.changes.set(file.path, {
          file,
          changes,
          isUndoing: event.isUndoing === true,
          isRedoing: event.isRedoing === true,
          resultingSelections: copySelections(event.resultingSelections)
        })
      }
      return
    }

    this.#publishChanges('native', [
      {
        file,
        changes,
        isUndoing: event.isUndoing === true,
        isRedoing: event.isRedoing === true,
        resultingSelections: copySelections(event.resultingSelections)
      }
    ])
  }

  #publishCompositionPreview(composition: SourceComposition): void {
    if (this.#compositionPreviewSubscribers.size === 0) {
      return
    }

    const preview: WorkspaceSourceCompositionPreview = Object.freeze({
      origin: 'composition-preview',
      sourceRevision: this.#sourceRevision,
      workspaceId: this.#id,
      rootPath: this.#rootPath,
      mainFilePath: this.#mainFilePath,
      workspaceRevision: this.#revision,
      filePath: composition.file.path,
      startModelVersion: composition.startModelVersion,
      currentModelVersion: composition.file.model.getVersionId(),
      text: createReaderSourceTextSnapshot(composition.file.model.createSnapshot())
    })
    for (const subscriber of [...this.#compositionPreviewSubscribers]) {
      if (this.#compositionPreviewSubscribers.has(subscriber)) {
        subscriber(preview)
      }
    }
  }

  #publishChanges(
    origin: WorkspaceSourceChange['origin'],
    pendingChanges: readonly PendingModelChange[],
    resourcesChanged = false,
    fileSetChanged = false,
    metadataChanged = false
  ): void {
    if (pendingChanges.length === 0 && !resourcesChanged && !fileSetChanged && !metadataChanged) {
      return
    }

    for (const pending of pendingChanges) {
      pending.file.version += 1
      pending.file.text = createReaderSourceTextSnapshot(pending.file.model.createSnapshot())
    }
    this.#revision += 1
    if (pendingChanges.length || resourcesChanged || fileSetChanged) this.#sourceRevision += 1
    if (resourcesChanged) {
      this.#resourceSnapshot = new Map(this.#resources)
    }
    this.#snapshot = this.#createSnapshot()

    this.#events.pending.push({
      workspaceId: this.#id,
      workspaceRevision: this.#revision,
      files: pendingChanges.map((pending) => ({
        filePath: pending.file.path,
        fileVersion: pending.file.version,
        modelVersion: pending.file.model.getVersionId(),
        changes: pending.changes,
        isUndoing: pending.isUndoing,
        isRedoing: pending.isRedoing,
        resultingSelections: pending.resultingSelections
      })),
      origin,
      fileSetChanged: fileSetChanged || metadataChanged,
      resourcesChanged,
      snapshot: this.#snapshot
    })
    this.#events.flush()
  }

  #beginMutation(origin: Exclude<WorkspaceSourceChange['origin'], 'native'>): void {
    this.#assertActive()
    if (this.#composition) {
      throw new Error('Cannot mutate canonical source during an active composition')
    }
    if (this.#mutation) {
      throw new Error('Workspace source repository already has an active mutation')
    }
    this.#mutation = {
      origin,
      changes: new Map(),
      resourceRestores: new Map(),
      fileSetChanged: false
    }
  }

  #finishMutation(): void {
    const mutation = this.#mutation
    if (!mutation) {
      throw new Error('Workspace source repository has no active mutation')
    }
    this.#mutation = null
    this.#publishChanges(
      mutation.origin,
      [...mutation.changes.values()],
      mutation.resourceRestores.size > 0,
      mutation.fileSetChanged,
      mutation.entryModesBefore !== undefined
    )
  }

  #cancelMutation(): void {
    if (this.#mutation?.entryModesBefore) this.#entryModes = this.#mutation.entryModesBefore
    if (this.#mutation?.foldersBefore) this.#folders = this.#mutation.foldersBefore
    for (const [path, resource] of this.#mutation?.resourceRestores ?? []) {
      if (resource) this.#resources.set(path, resource)
      else this.#resources.delete(path)
    }
    this.#mutation = null
  }

  #createSnapshot(): WorkspaceSourceSnapshot {
    return Object.freeze({
      id: this.#id,
      rootPath: this.#rootPath,
      mainFilePath: this.#mainFilePath,
      files: new Map(
        [...this.#files].map(([path, file]) => [path, this.#createFileSnapshot(file)])
      ),
      resources: this.#resourceSnapshot,
      folders: this.#folders, entryModes: this.#entryModes,
      revision: this.#revision, sourceRevision: this.#sourceRevision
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

  #detachFile(file: MaterializedSourceFile): void {
    if (this.#files.get(file.path) === file) this.#files.delete(file.path)
    this.#detachedFiles.add(file)
  }

  #attachFile(file: MaterializedSourceFile): void {
    this.#detachedFiles.delete(file)
    this.#files.set(file.path, file)
  }

  #requireMaterializedFile(filePath: string): MaterializedSourceFile {
    const file = this.#files.get(filePath)
    if (file?.kind !== 'model') {
      throw new Error(`Workspace source file is not materialized: ${filePath}`)
    }
    return file
  }

  #requireComposition(filePath: string): SourceComposition {
    this.#assertActive()
    const composition = this.#composition
    if (!composition || composition.file.path !== filePath) {
      throw new Error(`Workspace source composition does not own file: ${filePath}`)
    }
    return composition
  }

  #assertActive(): void {
    if (this.#disposed) {
      throw new Error('Workspace source repository has been disposed')
    }
  }
}
