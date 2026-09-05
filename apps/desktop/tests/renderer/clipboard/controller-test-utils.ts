// @vitest-environment happy-dom

import { vi } from 'vitest'

import { createEditorClipboardController } from '../../../../../packages/editor/src/clipboard/controller'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection
} from '../../../../../packages/editor/src/editor/state'
import type { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'

type ClipboardProvider = NonNullable<
  Parameters<typeof createEditorClipboardController>[0]['documentIntelligence']
>

const passthroughSourceEdit: ClipboardProvider['prepareSourceEdit'] =
  async ({ replacement }) => ({ replacement })

export function createCaretState(source: string, offset: number) {
  const initial = createInitialEditorState(source)
  return applySelectedSourceRange(initial, createSourceRangeForSelection({
    source,
    mainFilePath: initial.workspace.mainFilePath,
    selection: { start: offset, end: offset }
  }))
}

export function contentPastePlan({
  text,
  detectedFormat = 'plain'
}: {
  text: string
  detectedFormat?: 'plain' | 'markdown' | 'typst'
}) {
  return {
    detectedFormat,
    plainSource: text,
    markdownSource: text,
    typstSource: text,
    importedMath: { inline: false, display: false }
  }
}

export function pasteProvider(
  overrides: Partial<ClipboardProvider>
): ClipboardProvider {
  return {
    prepareSourceEdit: passthroughSourceEdit,
    validateWorkspace: async () => ({ valid: true }),
    standaloneCopyCandidateForSourceRange: async () => null,
    ...overrides
  } as ClipboardProvider
}

export function documentPasteCommands(
  paste: (text: string) => unknown,
  pasteWithResources?: (text: string, resources: readonly unknown[]) => unknown
): DocumentSourceCommands {
  return {
    paste,
    pasteWithResources,
    pasteAtCapturedRange(
      request: Parameters<DocumentSourceCommands['pasteAtCapturedRange']>[0]
    ) {
      const { text, resources = [] } = request
      return resources.length > 0 && pasteWithResources
        ? pasteWithResources(text, resources)
        : paste(text)
    }
  } as unknown as DocumentSourceCommands
}

export function createClipboardEvent(
  surfaceClass: string,
  initialValues = new Map<string, string>()
) {
  const target = document.createElement('div')
  target.className = surfaceClass
  const values = new Map(initialValues)
  const event = {
    target,
    clipboardData: {
      types: Array.from(values.keys()),
      getData: (type: string) => values.get(type) ?? '',
      setData: (type: string, value: string) => { values.set(type, value) }
    },
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    values
  }
  return event as unknown as Parameters<
    ReturnType<typeof createEditorClipboardController>['handlePasteCapture']
  >[0] & {
    values: Map<string, string>
    preventDefault: ReturnType<typeof vi.fn>
    stopPropagation: ReturnType<typeof vi.fn>
  }
}

export function createMonacoModel(initialValue: string) {
  return {
    value: initialValue,
    getValue() { return this.value },
    getOffsetAt(position: { column: number }) { return position.column - 1 },
    getPositionAt(offset: number) { return { lineNumber: 1, column: offset + 1 } }
  }
}

export function createMonacoEditor(
  model: ReturnType<typeof createMonacoModel>,
  initialSelection: { start: number; end: number }
) {
  const editor = {
    selection: initialSelection,
    focus: vi.fn(),
    getAction: () => null,
    getModel: () => model,
    getSelection: () => ({
      getStartPosition: () => ({ lineNumber: 1, column: editor.selection.start + 1 }),
      getEndPosition: () => ({ lineNumber: 1, column: editor.selection.end + 1 })
    }),
    pushUndoStop: vi.fn(() => true),
    executeEdits: (_source: string, edits: Array<{
      range: { startColumn: number; endColumn: number }
      text: string
    }>) => {
      const edit = edits[0]
      const start = edit.range.startColumn - 1
      const end = edit.range.endColumn - 1
      model.value = model.value.slice(0, start) + edit.text + model.value.slice(end)
      return true
    },
    setSelection: (selection: { startColumn: number; endColumn: number }) => {
      editor.selection = {
        start: selection.startColumn - 1,
        end: selection.endColumn - 1
      }
    }
  }
  return editor
}
