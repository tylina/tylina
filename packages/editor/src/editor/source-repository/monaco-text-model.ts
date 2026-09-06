import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { MonacoUndoAdapter } from './monaco-undo-adapter'
import { detectSourceLineEnding } from '@tylina/editor-host/source-line-endings'
import { preserveMonacoSourceLineEndings } from './monaco-private'

import type {
  Disposable,
  WorkspaceTextEdit,
  WorkspaceTextModel,
  WorkspaceTextModelFactory,
  WorkspaceTextSelection
} from './types'

export class MonacoWorkspaceTextModel implements WorkspaceTextModel {
  readonly model: monaco.editor.ITextModel
  readonly #undo = new MonacoUndoAdapter()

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

  applyEdits(
    edits: readonly WorkspaceTextEdit[],
    beforeSelections: readonly WorkspaceTextSelection[] | null = null,
    afterSelections: readonly WorkspaceTextSelection[] | null = null,
    eol?: '\n' | '\r\n'
  ): void {
    if (eol && this.model.getEOL() !== eol) {
      const result = this.#undo.applyAtomicTextEdit({ label: 'Replace file contents', code: 'tylina.replace-file',
        models: [{ model: this.model, edits, eol, beforeSelections, afterSelections }] })
      if (result.status === 'invalid') throw new Error(result.reason)
      return
    }
    this.model.pushEditOperations(
      createMonacoSelections(this.model, beforeSelections),
      edits.map((edit) => ({
        range: createMonacoRange(this.model, edit.start, edit.end),
        text: edit.insert,
        forceMoveMarkers: true
      })),
      () => createMonacoSelections(this.model, afterSelections)
    )
  }

  onDidChangeContent(
    listener: Parameters<WorkspaceTextModel['onDidChangeContent']>[0]
  ): Disposable {
    const internalModel = this.model as unknown as {
      onDidChangeContentOrInjectedText(
        listener: (event: unknown) => void
      ): monaco.IDisposable
    }
    return internalModel.onDidChangeContentOrInjectedText((internalEvent) => {
      const event = readInternalContentChangeEvent(internalEvent)
      if (!event) {
        return
      }
      listener({
        changes: event.changes.map((change) => ({
          rangeOffset: change.rangeOffset,
          rangeLength: change.rangeLength,
          text: change.text
        })),
        isUndoing: event.isUndoing,
        isRedoing: event.isRedoing,
        resultingSelections: event.resultingSelection?.map((selection) => ({
          anchor: this.model.getOffsetAt(selection.getSelectionStart()),
          head: this.model.getOffsetAt(selection.getPosition())
        })) ?? null
      })
    })
  }

  dispose(): void {
    this.model.dispose()
  }
}

function readInternalContentChangeEvent(event: unknown):
  | (monaco.editor.IModelContentChangedEvent & {
      resultingSelection: readonly monaco.Selection[] | null
    })
  | null {
  if (
    typeof event !== 'object' ||
    event === null ||
    !('contentChangedEvent' in event) ||
    !('rawContentChangedEvent' in event)
  ) {
    return null
  }
  const contentChangedEvent = event.contentChangedEvent
  const rawContentChangedEvent = event.rawContentChangedEvent
  if (
    typeof contentChangedEvent !== 'object' ||
    contentChangedEvent === null ||
    typeof rawContentChangedEvent !== 'object' ||
    rawContentChangedEvent === null
  ) {
    return null
  }
  return Object.assign(contentChangedEvent, {
    resultingSelection:
      'resultingSelection' in rawContentChangedEvent &&
      Array.isArray(rawContentChangedEvent.resultingSelection)
        ? rawContentChangedEvent.resultingSelection as monaco.Selection[]
        : null
  }) as monaco.editor.IModelContentChangedEvent & {
    resultingSelection: readonly monaco.Selection[] | null
  }
}

function createMonacoSelections(
  model: monaco.editor.ITextModel,
  selections: readonly WorkspaceTextSelection[] | null
): monaco.Selection[] | null {
  if (!selections) {
    return null
  }
  return selections.map((selection) => {
    const anchor = model.getPositionAt(selection.anchor)
    const head = model.getPositionAt(selection.head)
    return new monaco.Selection(
      anchor.lineNumber,
      anchor.column,
      head.lineNumber,
      head.column
    )
  })
}

export class MonacoWorkspaceTextModelFactory implements WorkspaceTextModelFactory {
  readonly #languageId: string | ((filePath: string) => string)
  readonly #createUri: (filePath: string) => string

  constructor(
    languageId: string | ((filePath: string) => string),
    createUri: (filePath: string) => string = (filePath) =>
      monaco.Uri.file(filePath).toString()
  ) {
    this.#languageId = languageId
    this.#createUri = createUri
  }

  createUri(filePath: string): string {
    return this.#createUri(filePath)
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

    const model = monaco.editor.createModel(
      '',
      typeof this.#languageId === 'function' ? this.#languageId(filePath) : this.#languageId,
      resource
    )
    setMonacoTextModelEolFromContents(model, contents)
    preserveMonacoSourceLineEndings(model)
    // Constructor string loading removes a leading BOM into private model metadata.
    // Seed through the text buffer so every canonical UTF-16 offset remains a model offset.
    if (contents) model.applyEdits([{ range: model.getFullModelRange(), text: contents }])
    return new MonacoWorkspaceTextModel(model)
  }
}

export function setMonacoTextModelEolFromContents(
  model: monaco.editor.ITextModel,
  contents: string
): void {
  const sequence = detectSourceLineEnding(contents) === '\r\n'
    ? monaco.editor.EndOfLineSequence.CRLF
    : monaco.editor.EndOfLineSequence.LF
  const eol = sequence === monaco.editor.EndOfLineSequence.CRLF ? '\r\n' : '\n'
  if (model.getEOL() !== eol) {
    model.setEOL(sequence)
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
