import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type {
  Disposable,
  WorkspaceTextEdit,
  WorkspaceTextModel,
  WorkspaceTextModelFactory
} from './types'

export class MonacoWorkspaceTextModel implements WorkspaceTextModel {
  readonly model: monaco.editor.ITextModel

  constructor(model: monaco.editor.ITextModel) {
    this.model = model
  }

  get uri(): string {
    return this.model.uri.toString()
  }

  getValue(): string {
    return this.model.getValue()
  }

  getVersionId(): number {
    return this.model.getVersionId()
  }

  createSnapshot(): monaco.editor.ITextSnapshot {
    return this.model.createSnapshot()
  }

  applyEdits(edits: readonly WorkspaceTextEdit[]): void {
    this.model.pushEditOperations(
      null,
      edits.map((edit) => ({
        range: createMonacoRange(this.model, edit.start, edit.end),
        text: edit.insert,
        forceMoveMarkers: true
      })),
      () => null
    )
  }

  onDidChangeContent(
    listener: Parameters<WorkspaceTextModel['onDidChangeContent']>[0]
  ): Disposable {
    return this.model.onDidChangeContent((event) => {
      listener({
        changes: event.changes.map((change) => ({
          rangeOffset: change.rangeOffset,
          rangeLength: change.rangeLength,
          text: change.text
        })),
        isUndoing: event.isUndoing,
        isRedoing: event.isRedoing
      })
    })
  }

  dispose(): void {
    this.model.dispose()
  }
}

export class MonacoWorkspaceTextModelFactory implements WorkspaceTextModelFactory {
  readonly #languageId: string

  constructor(languageId: string) {
    this.#languageId = languageId
  }

  createUri(filePath: string): string {
    return monaco.Uri.file(filePath).toString()
  }

  createModel({
    filePath,
    uri,
    contents
  }: {
    filePath: string
    uri: string
    contents: string
  }): MonacoWorkspaceTextModel {
    const resource = monaco.Uri.parse(uri)
    const existingModel = monaco.editor.getModel(resource)

    if (existingModel) {
      throw new Error(`A Monaco model already owns workspace source file: ${filePath}`)
    }

    return new MonacoWorkspaceTextModel(
      monaco.editor.createModel(contents, this.#languageId, resource)
    )
  }
}

export function requireMonacoTextModel(
  model: WorkspaceTextModel
): monaco.editor.ITextModel {
  if (!(model instanceof MonacoWorkspaceTextModel)) {
    throw new Error('Workspace text model is not backed by Monaco')
  }
  return model.model
}

function createMonacoRange(
  model: monaco.editor.ITextModel,
  startOffset: number,
  endOffset: number
): monaco.Range {
  const start = model.getPositionAt(startOffset)
  const end = model.getPositionAt(endOffset)

  return new monaco.Range(
    start.lineNumber,
    start.column,
    end.lineNumber,
    end.column
  )
}
