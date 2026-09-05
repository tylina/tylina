import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import type { SourceSelection } from '../../editor/state'
import { TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID } from '../../source-editor/monaco/typst-config'

/** Owns the local draft before the Preamble editor mounts and after focus moves into it. */
export class DocumentPreambleInputModel {
  readonly model: monaco.editor.ITextModel
  #prefix: string
  #selection: SourceSelection
  #input: ((text: string) => void) | null = null
  readonly #onChange: (source: string, end: number, selection: SourceSelection) => void

  constructor(source: string, end: number, selection: SourceSelection,
    onChange: (source: string, end: number, selection: SourceSelection) => void) {
    this.model = monaco.editor.createModel(source, TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID)
    this.#selection = selection
    this.#onChange = onChange
    this.#prefix = this.model.deltaDecorations([], [this.#decoration(end)])[0]
  }

  readEnd(): number {
    const range = this.model.getDecorationRange(this.#prefix)
    if (!range) throw new Error('The Preamble draft lost its tracked prefix')
    return this.model.getOffsetAt(range.getEndPosition())
  }

  setEnd(end: number): void {
    if (this.readEnd() === end) return
    this.#prefix = this.model.deltaDecorations([this.#prefix], [this.#decoration(end)])[0]
  }

  readInitialSelection(): SourceSelection { return this.#selection }
  setSelection(selection: SourceSelection): void { this.#selection = selection }

  bindInput(input: (text: string) => void): () => void {
    this.#input = input
    return () => { if (this.#input === input) this.#input = null }
  }

  insertText(text: string): boolean {
    if (this.model.isDisposed()) return false
    if (this.#input) { this.#input(text); return true }
    const start = this.model.getPositionAt(this.#selection.start)
    const end = this.model.getPositionAt(this.#selection.end)
    this.model.pushEditOperations(null, [{ range: monaco.Range.fromPositions(start, end), text,
      forceMoveMarkers: true }], (inverse) => {
      const offset = this.model.getOffsetAt(inverse[0].range.getEndPosition())
      this.#selection = { start: offset, end: offset }
      return null
    })
    this.#onChange(this.model.getValue(), this.readEnd(), this.#selection)
    return true
  }

  dispose(): void { this.#input = null; this.model.dispose() }

  #decoration(end: number): monaco.editor.IModelDeltaDecoration {
    return { range: monaco.Range.fromPositions(this.model.getPositionAt(0), this.model.getPositionAt(end)),
      options: { stickiness: monaco.editor.TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges } }
  }
}
