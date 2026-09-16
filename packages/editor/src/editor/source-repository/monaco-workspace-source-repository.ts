import { assertWorkspaceAdmission } from './workspace-admission'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import './monaco-builtin-languages'

import {
  MonacoUndoAdapter,
  type MonacoAtomicModelEdit,
  type MonacoUndoRedoResult
} from './monaco-undo-adapter'
import {
  MonacoDocumentHistoryController,
  type DocumentHistoryOperation,
  type DocumentHistorySelection
} from './monaco-document-history'
import {
  MonacoWorkspaceTextModelFactory,
  requireMonacoTextModel
} from './monaco-text-model'
import {
  WorkspaceSourceRepository,
  normalizeWorkspaceTextEdits
} from './workspace-source-repository'
import { createWorkspaceSourceLanguageId } from './source-language'
import { applyExternalWorkspaceEdit } from './external-workspace-edit'
import { createWorkspaceResourceLifecycle } from './workspace-resources'
import type {
  Disposable,
  WorkspaceSourceChange,
  WorkspaceSourceBaseline,
  WorkspaceSourceCompositionPreview,
  WorkspaceSourceCompositionSnapshot,
  WorkspaceSourceEditResult,
  WorkspaceSourceRepositoryOptions,
  WorkspaceSourceResource,
  WorkspaceSourceSnapshot,
  WorkspaceTextEdit,
  WorkspaceTextSelection
} from './types'

export interface MonacoWorkspaceFileEdit {
  filePath: string
  fileVersion: number
  edits: readonly WorkspaceTextEdit[]
  beforeSelections?: readonly WorkspaceTextSelection[] | null
  afterSelections?: readonly WorkspaceTextSelection[] | null
}

export interface MonacoWorkspaceFileCreation {
  filePath: string
  contents: string
}

export interface MonacoWorkspaceFileDeletion {
  filePath: string
  fileVersion: number
}

export interface MonacoWorkspaceTextEditCommand {
  workspaceId: string
  workspaceRevision: number
  label: string
  code: string
  files: readonly MonacoWorkspaceFileEdit[]
  createFiles?: readonly MonacoWorkspaceFileCreation[]
  deleteFiles?: readonly MonacoWorkspaceFileDeletion[]
  mainFilePath?: string | null
  resources?: readonly WorkspaceSourceResource[]
}

export interface MonacoDocumentTextEditCommand {
  workspaceId: string
  workspaceRevision: number
  filePath: string
  fileVersion: number
  edits: readonly WorkspaceTextEdit[]
  operation: DocumentHistoryOperation
  beforeSelection: DocumentHistorySelection
  afterSelection: DocumentHistorySelection
}

export interface MonacoTemporaryDocumentTextEditSession {
  readonly kind: 'monaco-temporary-document-text-edit'
}

export interface MonacoTemporaryDocumentTextEditResult {
  result: WorkspaceSourceEditResult
  session: MonacoTemporaryDocumentTextEditSession | null
}

interface TemporaryDocumentTextEditState {
  workspaceId: string
  filePath: string
  fileVersion: number
  historyElement: object
}

export type MonacoWorkspaceUndoRedoResult =
  | { status: 'applied' | 'noop'; snapshot: WorkspaceSourceSnapshot }
  | { status: 'conflict' | 'invalid'; reason: string }

export class MonacoWorkspaceSourceRepository {
  readonly #repository: WorkspaceSourceRepository
  readonly #undoAdapter: MonacoUndoAdapter
  readonly #documentHistory: MonacoDocumentHistoryController
  readonly #resourceUri: (path: string) => monaco.Uri
  readonly #temporaryDocumentEdits =
    new WeakMap<MonacoTemporaryDocumentTextEditSession, TemporaryDocumentTextEditState>()

  constructor(
    options: Omit<WorkspaceSourceRepositoryOptions, 'modelFactory'> & {
      languageId: string
      createModelUri?: (filePath: string) => string
      undoAdapter?: MonacoUndoAdapter
      documentHistory?: MonacoDocumentHistoryController
    }
  ) {
    const {
      languageId,
      createModelUri,
      undoAdapter,
      documentHistory,
      ...repositoryOptions
    } = options
    this.#repository = new WorkspaceSourceRepository({
      ...repositoryOptions,
      modelFactory: new MonacoWorkspaceTextModelFactory(
        (filePath) => createWorkspaceSourceLanguageId(filePath, languageId),
        createModelUri
      )
    })
    this.#undoAdapter = undoAdapter ?? new MonacoUndoAdapter()
    this.#resourceUri = (path) => createModelUri ? monaco.Uri.parse(createModelUri(path)) : monaco.Uri.file(path)
    this.#documentHistory = documentHistory ?? new MonacoDocumentHistoryController()
  }

  getSnapshot(): WorkspaceSourceSnapshot {
    return this.#repository.getSnapshot()
  }

  getModel(filePath: string): monaco.editor.ITextModel {
    return requireMonacoTextModel(this.#repository.getModel(filePath))
  }

  setLanguageId(languageId: string): void {
    for (const filePath of this.#repository.getSnapshot().files.keys()) {
      if (filePath.endsWith('.typ')) {
        monaco.editor.setModelLanguage(this.getModel(filePath), languageId)
      }
    }
  }

  setMainFilePath(filePath: string | null): WorkspaceSourceSnapshot {
    const snapshot = this.#repository.getSnapshot()
    if (snapshot.mainFilePath === filePath) return snapshot
    const result = this.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: 'Switch workspace main file',
      code: 'tylina.switchMainFile',
      files: [],
      mainFilePath: filePath
    })
    if (result.status === 'invalid') throw new Error(result.reason)
    if (result.status === 'stale') {
      throw new Error('Workspace changed while switching its main file')
    }
    return result.snapshot
  }

  replaceBaseline(baseline: WorkspaceSourceBaseline): WorkspaceSourceSnapshot {
    const current = this.#repository.getSnapshot()
    const currentPaths = [...current.files.keys()].sort()
    const baselinePaths = Object.keys(baseline.files).sort()
    const fileSetChanged =
      currentPaths.length !== baselinePaths.length ||
      currentPaths.some((path, index) => path !== baselinePaths[index])
    if (fileSetChanged) {
      for (const model of this.#repository.getMaterializedModels()) {
        this.#undoAdapter.invalidate(requireMonacoTextModel(model))
      }
      this.#repository.discardDetachedFiles()
    }
    for (const [path, file] of current.files) {
      if (fileSetChanged) continue
      if (baseline.files[path] === file.text.getText()) {
        continue
      }
      const model = this.#repository.getMaterializedModel(path)
      if (model) {
        this.#undoAdapter.invalidate(requireMonacoTextModel(model))
      }
    }
    this.#documentHistory.reset()
    return this.#repository.replaceBaseline(baseline)
  }

  admitSnapshot(baseline: WorkspaceSourceBaseline): WorkspaceSourceSnapshot {
    assertWorkspaceAdmission(this.#repository.getSnapshot(), baseline, (path) => this.#repository.hasDetachedFile(path))
    const snapshot = this.#repository.replaceBaseline(baseline)
    this.#documentHistory.reset()
    return snapshot
  }

  applyExternalSnapshot(baseline: WorkspaceSourceBaseline): WorkspaceSourceSnapshot {
    applyExternalWorkspaceEdit(this.#repository, this.#undoAdapter, baseline, this.#resourceUri)
    this.#documentHistory.reset()
    return this.#repository.getSnapshot()
  }

  subscribe(subscriber: (change: WorkspaceSourceChange) => void): Disposable {
    return this.#repository.subscribe(subscriber)
  }

  subscribeCompositionPreview(
    subscriber: (preview: WorkspaceSourceCompositionPreview) => void
  ): Disposable {
    return this.#repository.subscribeCompositionPreview(subscriber)
  }

  beginComposition(filePath: string): WorkspaceSourceCompositionSnapshot {
    return this.#repository.beginComposition(filePath)
  }

  getCompositionSnapshot(): WorkspaceSourceCompositionSnapshot {
    return this.#repository.getCompositionSnapshot()
  }

  hasActiveComposition(): boolean {
    return this.#repository.hasActiveComposition()
  }

  endComposition(filePath: string): WorkspaceSourceSnapshot {
    return this.#repository.endComposition(filePath)
  }

  cancelComposition(filePath: string): WorkspaceSourceSnapshot {
    return this.#repository.cancelComposition(filePath)
  }

  applyWorkspaceTextEdit(
    command: MonacoWorkspaceTextEditCommand
  ): WorkspaceSourceEditResult {
    const snapshot = this.#repository.getSnapshot()
    if (
      command.workspaceId !== snapshot.id ||
      command.workspaceRevision !== snapshot.revision
    ) {
      return {
        status: 'stale',
        currentRevision: snapshot.revision,
        currentFileVersion: null
      }
    }

    const createFiles = command.createFiles ?? []
    const deleteFiles = command.deleteFiles ?? []
    const createPaths = new Set<string>()
    for (const creation of createFiles) {
      if (!creation.filePath) {
        return { status: 'invalid', reason: 'Workspace source file path is empty' }
      }
      if (createPaths.has(creation.filePath)) {
        return {
          status: 'invalid',
          reason: `Workspace edit repeats source file creation: ${creation.filePath}`
        }
      }
      createPaths.add(creation.filePath)
      if (snapshot.files.has(creation.filePath) || snapshot.resources.has(creation.filePath)) {
        return {
          status: 'invalid',
          reason: `Workspace path already exists: ${creation.filePath}`
        }
      }
    }

    const deletePaths = new Set<string>()
    for (const deletion of deleteFiles) {
      if (deletePaths.has(deletion.filePath) || createPaths.has(deletion.filePath)) {
        return {
          status: 'invalid',
          reason: `Workspace edit repeats source file lifecycle: ${deletion.filePath}`
        }
      }
      deletePaths.add(deletion.filePath)
      const file = snapshot.files.get(deletion.filePath)
      if (!file) {
        return {
          status: 'invalid',
          reason: `Workspace source file does not exist: ${deletion.filePath}`
        }
      }
      if (file.version !== deletion.fileVersion) {
        return {
          status: 'stale',
          currentRevision: snapshot.revision,
          currentFileVersion: file.version
        }
      }
    }

    const nextMainFilePath = command.mainFilePath === undefined ? snapshot.mainFilePath : command.mainFilePath
    const nextPaths = new Set(snapshot.files.keys())
    for (const filePath of deletePaths) nextPaths.delete(filePath)
    for (const filePath of createPaths) nextPaths.add(filePath)
    if (nextMainFilePath !== null && !nextPaths.has(nextMainFilePath)) {
      return {
        status: 'invalid',
        reason: `Workspace edit main file does not exist: ${nextMainFilePath}`
      }
    }
    const hasFileLifecycle =
      createFiles.length > 0 ||
      deleteFiles.length > 0 ||
      nextMainFilePath !== snapshot.mainFilePath

    const resources = normalizeResourceCreations(command.resources ?? [], snapshot.resources)
    if ('reason' in resources) return { status: 'invalid', reason: resources.reason }
    if (resources.resources.some(({ path }) => nextPaths.has(path))) {
      return { status: 'invalid', reason: 'Workspace resource conflicts with a source file' }
    }

    const seenFiles = new Set<string>()
    const normalizedFiles: Array<{
      filePath: string
      currentText: string
      edits: WorkspaceTextEdit[]
      beforeSelections: readonly WorkspaceTextSelection[] | null
      afterSelections: readonly WorkspaceTextSelection[] | null
    }> = []

    for (const fileEdit of command.files) {
      if (seenFiles.has(fileEdit.filePath)) {
        return {
          status: 'invalid',
          reason: `Workspace edit repeats source file: ${fileEdit.filePath}`
        }
      }
      seenFiles.add(fileEdit.filePath)

      if (deletePaths.has(fileEdit.filePath) || createPaths.has(fileEdit.filePath)) {
        return {
          status: 'invalid',
          reason: `Workspace edit combines source text and lifecycle changes: ${fileEdit.filePath}`
        }
      }

      const file = snapshot.files.get(fileEdit.filePath)
      if (!file) {
        return {
          status: 'invalid',
          reason: `Workspace source file does not exist: ${fileEdit.filePath}`
        }
      }
      if (file.version !== fileEdit.fileVersion) {
        return {
          status: 'stale',
          currentRevision: snapshot.revision,
          currentFileVersion: file.version
        }
      }

      const normalized = normalizeWorkspaceTextEdits(
        fileEdit.edits,
        file.text.getText().length
      )
      if ('reason' in normalized) {
        return { status: 'invalid', reason: normalized.reason }
      }
      normalizedFiles.push({
        filePath: fileEdit.filePath,
        currentText: file.text.getText(),
        edits: normalized.edits,
        beforeSelections: fileEdit.beforeSelections ?? null,
        afterSelections: fileEdit.afterSelections ?? null
      })
    }

    if (
      !hasFileLifecycle &&
      resources.resources.length === 0 &&
      normalizedFiles.every(({ currentText, edits }) =>
        edits.every((edit) => currentText.slice(edit.start, edit.end) === edit.insert)
      )
    ) {
      return { status: 'noop', snapshot }
    }

    const result = this.#repository.runWorkspaceMutation('command', () => {
      const prepared = hasFileLifecycle
        ? this.#repository.prepareTextFileLifecycle({
            createFiles,
            deleteFilePaths: [...deletePaths],
            nextMainFilePath
          })
        : null
      try {
        const models: MonacoAtomicModelEdit[] = normalizedFiles.map(({
          filePath,
          edits,
          beforeSelections,
          afterSelections
        }) => ({
          model: this.getModel(filePath),
          edits,
          beforeSelections,
          afterSelections
        }))
        const resourcesWithEdits = new Set(models.map(({ model }) => model.uri.toString()))
        const addHistoryModel = (model: monaco.editor.ITextModel): void => {
          const resource = model.uri.toString()
          if (resourcesWithEdits.has(resource)) return
          resourcesWithEdits.add(resource)
          models.push({ model, edits: [], historyOnly: true })
        }
        for (const model of prepared?.historyModels ?? []) {
          addHistoryModel(requireMonacoTextModel(model))
        }
        if (prepared || resources.resources.length) {
          if (snapshot.mainFilePath !== null) addHistoryModel(this.getModel(snapshot.mainFilePath))
          if (nextMainFilePath !== null) addHistoryModel(this.getModel(nextMainFilePath))
        }

        const applied = this.#undoAdapter.applyAtomicTextEdit({
          label: command.label,
          code: command.code,
          models,
          resources: resources.resources.map(({ path }) => this.#resourceUri(path)),
          lifecycle: resources.resources.length ? createWorkspaceResourceLifecycle(this.#repository,
            new Map(resources.resources.map(({ path }) => [path, null])),
            new Map(resources.resources.map((resource) => [resource.path, resource])), prepared?.lifecycle)
            : prepared?.lifecycle
        })
        if (applied.status === 'applied') {
          prepared?.commit()
          this.#repository.stageResourceCreations(resources.resources)
        } else {
          prepared?.rollback()
        }
        return applied
      } catch (error) {
        prepared?.rollback()
        throw error
      }
    })

    if (result.status === 'invalid') {
      return result
    }
    return {
      status: result.status,
      snapshot: this.#repository.getSnapshot()
    }
  }

  applyDocumentTextEdit(command: MonacoDocumentTextEditCommand): WorkspaceSourceEditResult {
    const snapshot = this.#repository.getSnapshot()
    const file = snapshot.files.get(command.filePath)
    if (
      command.workspaceId !== snapshot.id ||
      command.workspaceRevision !== snapshot.revision ||
      file?.version !== command.fileVersion
    ) {
      return {
        status: 'stale',
        currentRevision: snapshot.revision,
        currentFileVersion: file?.version ?? null
      }
    }

    const currentText = file.text.getText()
    const normalized = normalizeWorkspaceTextEdits(command.edits, currentText.length)
    if ('reason' in normalized) {
      return { status: 'invalid', reason: normalized.reason }
    }
    if (
      normalized.edits.length === 0 ||
      normalized.edits.every(
        (edit) => currentText.slice(edit.start, edit.end) === edit.insert
      )
    ) {
      return { status: 'noop', snapshot }
    }

    const model = this.getModel(command.filePath)
    const boundary = this.#documentHistory.begin(
      model,
      command.operation,
      command.beforeSelection
    )
    const result = this.#repository.applyTextEdit({
      workspaceId: command.workspaceId,
      workspaceRevision: command.workspaceRevision,
      filePath: command.filePath,
      fileVersion: command.fileVersion,
      edits: normalized.edits,
      beforeSelections: [command.beforeSelection],
      afterSelections: [command.afterSelection]
    })
    if (result.status === 'applied') {
      boundary.commit(command.afterSelection)
    } else {
      boundary.cancel()
    }
    return result
  }

  finishDocumentTextHistory(filePath: string): void {
    this.#documentHistory.finish(this.getModel(filePath))
  }

  applyTemporaryDocumentTextEdit(
    command: MonacoDocumentTextEditCommand
  ): MonacoTemporaryDocumentTextEditResult {
    const model = this.getModel(command.filePath)
    const result = this.applyDocumentTextEdit(command)
    if (result.status !== 'applied') {
      return { result, session: null }
    }

    const file = result.snapshot.files.get(command.filePath)
    if (!file) {
      throw new Error(`Applied temporary edit lost source file: ${command.filePath}`)
    }
    const historyElement = this.#undoAdapter.currentHistoryElement(model)
    if (!historyElement) {
      throw new Error('Applied temporary edit did not create a Monaco history element')
    }
    const session: MonacoTemporaryDocumentTextEditSession = Object.freeze({
      kind: 'monaco-temporary-document-text-edit'
    })
    this.#temporaryDocumentEdits.set(session, {
      workspaceId: result.snapshot.id,
      filePath: command.filePath,
      fileVersion: file.version,
      historyElement
    })
    return { result, session }
  }

  discardTemporaryDocumentTextEdit(
    session: MonacoTemporaryDocumentTextEditSession,
    command: MonacoDocumentTextEditCommand
  ): WorkspaceSourceEditResult {
    const temporary = this.#temporaryDocumentEdits.get(session)
    const snapshot = this.#repository.getSnapshot()
    const file = snapshot.files.get(command.filePath)
    if (
      !temporary ||
      temporary.workspaceId !== command.workspaceId ||
      temporary.filePath !== command.filePath
    ) {
      return { status: 'invalid', reason: 'Temporary document edit session is not active' }
    }
    if (
      snapshot.id !== command.workspaceId ||
      snapshot.revision !== command.workspaceRevision ||
      !file ||
      file.version !== command.fileVersion ||
      file.version !== temporary.fileVersion
    ) {
      return {
        status: 'stale',
        currentRevision: snapshot.revision,
        currentFileVersion: file?.version ?? null
      }
    }

    const model = this.getModel(command.filePath)
    if (this.#undoAdapter.currentHistoryElement(model) !== temporary.historyElement) {
      return { status: 'invalid', reason: 'Temporary document edit lost its history boundary' }
    }

    const result = this.applyDocumentTextEdit(command)
    if (result.status === 'applied') {
      const expectedText = result.snapshot.files.get(command.filePath)?.text.getText()
      if (!this.#undoAdapter.discardCurrentHistoryElement(
        model,
        temporary.historyElement
      )) {
        throw new Error('Temporary document edit did not remain the current history element')
      }
      if (expectedText === undefined || model.getValue() !== expectedText) {
        throw new Error('Temporary document history discard changed canonical source')
      }
      this.#documentHistory.reset(model)
      this.#temporaryDocumentEdits.delete(session)
      return { status: 'applied', snapshot: this.#repository.getSnapshot() }
    }
    return result
  }

  async undo(filePath: string): Promise<MonacoWorkspaceUndoRedoResult> {
    return this.#runUndoRedo('undo', filePath)
  }

  async redo(filePath: string): Promise<MonacoWorkspaceUndoRedoResult> {
    return this.#runUndoRedo('redo', filePath)
  }

  dispose(): void {
    this.#documentHistory.reset()
    for (const model of this.#repository.getMaterializedModels()) {
      this.#undoAdapter.invalidate(requireMonacoTextModel(model))
    }
    this.#undoAdapter.disposeResourceHistory()
    this.#repository.dispose()
  }

  async #runUndoRedo(
    direction: 'undo' | 'redo',
    filePath: string
  ): Promise<MonacoWorkspaceUndoRedoResult> {
    const file = this.#repository.getSnapshot().files.get(filePath)
    const retained = file ? null : this.#repository.getRetainedHistoryModel(filePath)
    const resourceUri = this.#resourceUri(filePath)
    if (!file && !retained && this.#undoAdapter.hasResourceHistory(resourceUri)) {
      const result = await this.#repository.runWorkspaceMutationAsync(direction,
        () => direction === 'undo' ? this.#undoAdapter.undoResource(resourceUri) : this.#undoAdapter.redoResource(resourceUri))
      return result.status === 'conflict' ? result : { ...result, snapshot: this.#repository.getSnapshot() }
    }
    if (!file && !retained) {
      return {
        status: 'invalid',
        reason: `Workspace source file does not exist: ${filePath}`
      }
    }

    const model = retained ? requireMonacoTextModel(retained) : this.getModel(filePath)
    const result: MonacoUndoRedoResult = await this.#repository.runWorkspaceMutationAsync(
      direction,
      () => this.#undoAdapter[direction](model)
    )
    if (result.status === 'conflict') {
      return result
    }
    return {
      status: result.status,
      snapshot: this.#repository.getSnapshot()
    }
  }
}

function normalizeResourceCreations(
  resources: readonly WorkspaceSourceResource[],
  current: ReadonlyMap<string, WorkspaceSourceResource>
): { resources: WorkspaceSourceResource[] } | { reason: string } {
  const normalized: WorkspaceSourceResource[] = []
  const seen = new Set<string>()
  for (const resource of resources) {
    if (!resource.path) return { reason: 'Workspace resource path is empty' }
    if (seen.has(resource.path)) {
      return { reason: `Workspace edit repeats resource: ${resource.path}` }
    }
    seen.add(resource.path)
    const existing = current.get(resource.path)
    if (existing) {
      if (
        existing.kind !== resource.kind ||
        existing.contentsBase64 !== resource.contentsBase64
      ) {
        return { reason: `Workspace resource already exists: ${resource.path}` }
      }
      continue
    }
    normalized.push({ ...resource })
  }
  return { resources: normalized }
}
