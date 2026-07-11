import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  MonacoUndoAdapter,
  type MonacoUndoRedoResult
} from './monaco-undo-adapter'
import {
  MonacoWorkspaceTextModelFactory,
  requireMonacoTextModel
} from './monaco-text-model'
import {
  WorkspaceSourceRepository,
  normalizeWorkspaceTextEdits
} from './workspace-source-repository'
import type {
  Disposable,
  WorkspaceSourceChange,
  WorkspaceSourceCompositionSnapshot,
  WorkspaceSourceEditResult,
  WorkspaceSourceRepositoryOptions,
  WorkspaceSourceSnapshot,
  WorkspaceTextEdit
} from './types'

export interface MonacoWorkspaceFileEdit {
  filePath: string
  fileVersion: number
  edits: readonly WorkspaceTextEdit[]
}

export interface MonacoWorkspaceTextEditCommand {
  workspaceId: string
  workspaceRevision: number
  label: string
  code: string
  files: readonly MonacoWorkspaceFileEdit[]
}

export type MonacoWorkspaceUndoRedoResult =
  | { status: 'applied' | 'noop'; snapshot: WorkspaceSourceSnapshot }
  | { status: 'conflict' | 'invalid'; reason: string }

export class MonacoWorkspaceSourceRepository {
  readonly #repository: WorkspaceSourceRepository
  readonly #undoAdapter: MonacoUndoAdapter

  constructor(
    options: Omit<WorkspaceSourceRepositoryOptions, 'modelFactory'> & {
      languageId: string
      undoAdapter?: MonacoUndoAdapter
    }
  ) {
    const { languageId, undoAdapter, ...repositoryOptions } = options
    this.#repository = new WorkspaceSourceRepository({
      ...repositoryOptions,
      modelFactory: new MonacoWorkspaceTextModelFactory(languageId)
    })
    this.#undoAdapter = undoAdapter ?? new MonacoUndoAdapter()
  }

  getSnapshot(): WorkspaceSourceSnapshot {
    return this.#repository.getSnapshot()
  }

  getModel(filePath: string): monaco.editor.ITextModel {
    return requireMonacoTextModel(this.#repository.getModel(filePath))
  }

  subscribe(subscriber: (change: WorkspaceSourceChange) => void): Disposable {
    return this.#repository.subscribe(subscriber)
  }

  beginComposition(filePath: string): WorkspaceSourceCompositionSnapshot {
    return this.#repository.beginComposition(filePath)
  }

  getCompositionSnapshot(): WorkspaceSourceCompositionSnapshot {
    return this.#repository.getCompositionSnapshot()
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

    if (command.files.length === 0) {
      return { status: 'noop', snapshot }
    }

    const seenFiles = new Set<string>()
    const normalizedFiles: Array<{
      filePath: string
      currentText: string
      edits: WorkspaceTextEdit[]
    }> = []

    for (const fileEdit of command.files) {
      if (seenFiles.has(fileEdit.filePath)) {
        return {
          status: 'invalid',
          reason: `Workspace edit repeats source file: ${fileEdit.filePath}`
        }
      }
      seenFiles.add(fileEdit.filePath)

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
        edits: normalized.edits
      })
    }

    if (
      normalizedFiles.every(({ currentText, edits }) =>
        edits.every((edit) => currentText.slice(edit.start, edit.end) === edit.insert)
      )
    ) {
      return { status: 'noop', snapshot }
    }

    const result = this.#repository.runWorkspaceMutation('command', () =>
      this.#undoAdapter.applyAtomicTextEdit({
        label: command.label,
        code: command.code,
        models: normalizedFiles.map(({ filePath, edits }) => ({
          model: this.getModel(filePath),
          edits
        }))
      })
    )

    if (result.status === 'invalid') {
      return result
    }
    return {
      status: result.status,
      snapshot: this.#repository.getSnapshot()
    }
  }

  async undo(filePath: string): Promise<MonacoWorkspaceUndoRedoResult> {
    return this.#runUndoRedo('undo', filePath)
  }

  async redo(filePath: string): Promise<MonacoWorkspaceUndoRedoResult> {
    return this.#runUndoRedo('redo', filePath)
  }

  dispose(): void {
    for (const model of this.#repository.getMaterializedModels()) {
      this.#undoAdapter.invalidate(requireMonacoTextModel(model))
    }
    this.#repository.dispose()
  }

  async #runUndoRedo(
    direction: 'undo' | 'redo',
    filePath: string
  ): Promise<MonacoWorkspaceUndoRedoResult> {
    const file = this.#repository.getSnapshot().files.get(filePath)
    if (!file) {
      return {
        status: 'invalid',
        reason: `Workspace source file does not exist: ${filePath}`
      }
    }

    const model = this.getModel(filePath)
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
