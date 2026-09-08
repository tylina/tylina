import type { WorkspaceState } from '@tylina/document-intelligence'

import { MonacoWorkspaceSourceRepository } from './monaco-workspace-source-repository'
import {
  initializeTylinaMonacoServices,
  type MonacoWorkspaceEditHandler
} from './monaco-workspace-edit-bridge'
import type { Disposable, WorkspaceSourceEvent } from './types'
import { createSourceEditorUri } from '../../source-editor/model'
import { isSameMonacoSourceEditorUri } from '../../source-editor/uri'
import type { WorkspaceSourceBaseline } from './types'

export interface WorkspaceRefreshOptions { history?: 'external' | 'admission' }

/** Source ownership does not require a selected compilation entry. */
export type EditorSourceWorkspace = Omit<WorkspaceState, 'mainFilePath'> & { mainFilePath: string | null }

let workspaceGeneration = 0

export class EditorSourceRuntime {
  #repository: MonacoWorkspaceSourceRepository
  #subscriptions: Disposable[]
  #workspace: EditorSourceWorkspace
  #languageId = 'plaintext'
  #onChange: ((change: WorkspaceSourceEvent) => void) | null
  readonly #workspaceEditHandler: MonacoWorkspaceEditHandler

  constructor({
    workspace,
    onChange
  }: {
    workspace: EditorSourceWorkspace
    onChange?: (change: WorkspaceSourceEvent) => void
  }) {
    const bridge = initializeTylinaMonacoServices()
    this.#onChange = onChange ?? null
    this.#workspace = workspace
    this.#repository = createRepository(workspace, this.#languageId)
    this.#subscriptions = this.#subscribeToRepository(this.#repository)
    this.#workspaceEditHandler = (edits) => this.#applyMonacoWorkspaceEdit(edits)
    bridge.bind(this.#workspaceEditHandler)
  }

  get repository(): MonacoWorkspaceSourceRepository {
    return this.#repository
  }

  setChangeHandler(handler: ((change: WorkspaceSourceEvent) => void) | null): void {
    this.#onChange = handler
  }

  setLanguageId(languageId: string): void {
    this.#languageId = languageId
    this.#repository.setLanguageId(languageId)
  }

  openWorkspace(workspace: EditorSourceWorkspace): MonacoWorkspaceSourceRepository {
    const previousRepository = this.#repository
    const previousSubscriptions = this.#subscriptions
    const nextRepository = createRepository(workspace, this.#languageId)
    const nextSubscriptions = this.#subscribeToRepository(nextRepository)

    this.#repository = nextRepository
    this.#workspace = workspace
    this.#subscriptions = nextSubscriptions
    for (const subscription of previousSubscriptions) subscription.dispose()
    previousRepository.dispose()
    return nextRepository
  }

  syncWorkspace(workspace: EditorSourceWorkspace, options: WorkspaceRefreshOptions = {}): MonacoWorkspaceSourceRepository {
    const snapshot = this.#repository.getSnapshot()
    if (snapshot.rootPath !== workspace.rootPath) {
      return this.openWorkspace(workspace)
    }

    const baseline: WorkspaceSourceBaseline = {
      mainFilePath: workspace.mainFilePath,
      files: Object.fromEntries(
        Object.entries(workspace.files).map(([path, file]) => [path, file.contents])
      ),
      resources: workspace.resources, folders: workspace.folders, entryModes: workspace.entryModes
    }
    if (options.history === 'external') this.#repository.applyExternalSnapshot(baseline)
    else if (options.history === 'admission') this.#repository.admitSnapshot(baseline)
    else this.#repository.replaceBaseline(baseline)
    this.#workspace = workspace
    return this.#repository
  }

  dispose(): void {
    initializeTylinaMonacoServices().unbind(this.#workspaceEditHandler)
    for (const subscription of this.#subscriptions) subscription.dispose()
    this.#repository.dispose()
  }

  #subscribeToRepository(repository: MonacoWorkspaceSourceRepository): Disposable[] {
    return [
      repository.subscribe((change) => this.#onChange?.(change)),
      repository.subscribeCompositionPreview((preview) => this.#onChange?.(preview))
    ]
  }

  async #applyMonacoWorkspaceEdit(editsInput: unknown): Promise<{
    ariaSummary: string
    isApplied: boolean
  }> {
    const edits = readBulkEdits(editsInput)
    const snapshot = this.#repository.getSnapshot()
    const editsByFile = new Map<string, Array<{ start: number; end: number; insert: string }>>()

    for (const edit of edits) {
      const resource = readResourceUri(edit)
      const filePath = [...snapshot.files.keys()].find((path) =>
        isSameMonacoSourceEditorUri(
          createSourceEditorUri({ workspace: this.#workspace, filePath: path }),
          resource
        )
      )
      if (!filePath) {
        throw new Error(`Monaco workspace edit targets an unmanaged resource: ${resource}`)
      }
      const textEdit = readTextEdit(edit)
      const model = this.#repository.getModel(filePath)
      const versionId = readOptionalNumber(edit, 'versionId')
      if (versionId !== null && versionId !== model.getVersionId()) {
        throw new Error(`Monaco workspace edit model version is stale: ${resource}`)
      }
      const start = model.getOffsetAt({
        lineNumber: textEdit.range.startLineNumber,
        column: textEdit.range.startColumn
      })
      const end = model.getOffsetAt({
        lineNumber: textEdit.range.endLineNumber,
        column: textEdit.range.endColumn
      })
      const fileEdits = editsByFile.get(filePath) ?? []
      fileEdits.push({ start, end, insert: textEdit.text })
      editsByFile.set(filePath, fileEdits)
    }

    const result = this.#repository.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: 'Apply language service edit',
      code: 'tylina.monaco.bulkEdit',
      files: [...editsByFile].map(([filePath, fileEdits]) => ({
        filePath,
        fileVersion: snapshot.files.get(filePath)?.version ?? -1,
        edits: fileEdits
      }))
    })
    if (result.status === 'stale' || result.status === 'invalid') {
      throw new Error(
        result.status === 'invalid'
          ? result.reason
          : 'Monaco workspace edit became stale before apply'
      )
    }

    return {
      ariaSummary: result.status === 'applied'
        ? `Applied ${edits.length} edits in ${editsByFile.size} files`
        : 'No source changes',
      isApplied: result.status === 'applied'
    }
  }
}

function createRepository(
  workspace: EditorSourceWorkspace,
  languageId: string
): MonacoWorkspaceSourceRepository {
  workspaceGeneration += 1
  return new MonacoWorkspaceSourceRepository({
    id: `workspace-${workspaceGeneration}`,
    rootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    files: Object.fromEntries(
      Object.entries(workspace.files).map(([path, file]) => [path, file.contents])
    ),
    resources: workspace.resources, folders: workspace.folders, entryModes: workspace.entryModes,
    languageId,
    createModelUri: (filePath) => createSourceEditorUri({ workspace, filePath })
  })
}

function readBulkEdits(input: unknown): unknown[] {
  if (Array.isArray(input)) {
    return input
  }
  if (isRecord(input) && Array.isArray(input.edits)) {
    return input.edits
  }
  throw new Error('Monaco workspace edit has an unsupported shape')
}

function readResourceUri(edit: unknown): string {
  if (!isRecord(edit) || !isRecord(edit.resource) || typeof edit.resource.toString !== 'function') {
    throw new Error('Monaco resource operation is not supported by the text edit bridge')
  }
  return String(edit.resource.toString())
}

function readTextEdit(edit: unknown): {
  range: {
    startLineNumber: number
    startColumn: number
    endLineNumber: number
    endColumn: number
  }
  text: string
} {
  if (!isRecord(edit) || !isRecord(edit.textEdit) || !isRecord(edit.textEdit.range)) {
    throw new Error('Monaco resource operation is not supported by the text edit bridge')
  }
  const { range } = edit.textEdit
  const values = [
    range.startLineNumber,
    range.startColumn,
    range.endLineNumber,
    range.endColumn
  ]
  if (values.some((value) => typeof value !== 'number') || typeof edit.textEdit.text !== 'string') {
    throw new Error('Monaco text edit range is invalid')
  }
  return {
    range: {
      startLineNumber: range.startLineNumber as number,
      startColumn: range.startColumn as number,
      endLineNumber: range.endLineNumber as number,
      endColumn: range.endColumn as number
    },
    text: edit.textEdit.text
  }
}

function readOptionalNumber(value: unknown, key: string): number | null {
  if (!isRecord(value) || typeof value[key] !== 'number') {
    return null
  }
  return value[key]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
