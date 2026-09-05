// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentTargetMoveIntent,
  applyRenderedSvgPages,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import type { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import {
  useDocumentTargetResolution,
  type DocumentTargetResolutionController
} from '../../../../../packages/editor/src/document/use-document-target-resolution'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Document open-ended target exit', () => {
  test('atomically applies a validated provider-planned safe exit at EOF', async () => {
    const source = '#sym.AA'
    const state = openEndedState(source, source.length)
    const prepareSourceEdit = vi.fn().mockResolvedValue({
      replacement: '#sym.AA ',
      trailingSeparator: ' '
    })
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
    const documentTargetForSourceOffset = vi.fn()
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset,
      prepareSourceEdit,
      validateWorkspace,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('right')
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(prepareSourceEdit).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath: state.workspace.mainFilePath,
      startOffset: 0,
      endOffset: source.length,
      replacement: source
    })
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: expect.objectContaining({
            contents: '#sym.AA '
          })
        })
      })
    })
    expect(sourceCommands.applySourceCommandPlan).toHaveBeenCalledWith({
      expectedSource: source,
      expectedSelection: { start: 0, end: source.length },
      plan: {
        edits: [{ startOffset: 0, endOffset: source.length, replacement: '#sym.AA ' }],
        selectionStartOffset: source.length + 1,
        selectionEndOffset: source.length + 1
      }
    })
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
  })

  test('keeps source unchanged when the planned safe exit is invalid', async () => {
    const source = '#sym.AA'
    const state = openEndedState(source, source.length)
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn(),
      prepareSourceEdit: vi.fn().mockResolvedValue({ replacement: '#sym.AA ' }),
      validateWorkspace: vi.fn().mockResolvedValue({ valid: false }),
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('right')
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(sourceCommands.applySourceCommandPlan).not.toHaveBeenCalled()
  })

  test('uses the normal boundary move when the target already has a separator', async () => {
    const source = '#sym.AA '
    const targetEnd = '#sym.AA'.length
    const state = openEndedState(source, targetEnd)
    const boundaryRange = sourceRange(state, targetEnd, targetEnd)
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'text',
      range: boundaryRange,
      placeholderAnchor: true
    })
    const sourceCommands = commandSpies()
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset,
      prepareSourceEdit: vi.fn().mockResolvedValue({ replacement: '#sym.AA' }),
      validateWorkspace: vi.fn(),
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('right')
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(sourceCommands.applySourceCommandPlan).not.toHaveBeenCalled()
    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(
      expect.objectContaining({ offset: targetEnd })
    )
    expect(getState().documentAnchor?.selectedSourceRange.start.offset).toBe(targetEnd)
  })
})

async function renderController({
  state,
  documentTargetForSourceOffset,
  prepareSourceEdit,
  validateWorkspace,
  sourceCommands
}: {
  state: EditorState
  documentTargetForSourceOffset: ReturnType<typeof vi.fn>
  prepareSourceEdit: ReturnType<typeof vi.fn>
  validateWorkspace: ReturnType<typeof vi.fn>
  sourceCommands: ReturnType<typeof commandSpies>
}) {
  let controller: DocumentTargetResolutionController | null = null
  let latestState = state
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <Harness
        initialState={state}
        documentIntelligence={{
          documentTargetForSourceOffset,
          labelAttachTargetForSourceOffset: vi.fn(),
          prepareSourceEdit,
          prepareSourceCommand: vi.fn(),
          validateWorkspace,
          renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
        } as unknown as TylinaApi['documentIntelligence']}
        sourceCommands={sourceCommands as unknown as DocumentSourceCommands}
        onController={(value) => { controller = value }}
        onState={(value) => { latestState = value }}
      />
    )
  })
  if (!controller) throw new Error('controller did not render')
  return {
    controller: controller as DocumentTargetResolutionController,
    getState: () => latestState
  }
}

function Harness({
  initialState,
  documentIntelligence,
  sourceCommands,
  onController,
  onState
}: {
  initialState: EditorState
  documentIntelligence: TylinaApi['documentIntelligence']
  sourceCommands: DocumentSourceCommands
  onController(value: DocumentTargetResolutionController): void
  onState(value: EditorState): void
}): null {
  const [state, setState] = useState(initialState)
  const stateRef = useRef(state)
  stateRef.current = state
  onState(state)
  onController(useDocumentTargetResolution({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState: setState,
    sourceCommands,
    hasSourceLens: () => false,
    openSourceLensDraft: () => undefined
  }))
  return null
}

function openEndedState(source: string, targetEnd: number): EditorState {
  const rendered = selectedState(source)
  return applyDocumentTargetMoveIntent(rendered, {
    kind: 'visible-structure',
    range: sourceRange(rendered, 0, targetEnd),
    returnRange: sourceRange(rendered, 0, 0),
    fromDirection: 'right',
    openEnded: true
  })!
}

function selectedState(source: string): EditorState {
  const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 595, height: 842 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
  }])
  return applySelectedSourceRange(initial, sourceRange(initial, 0, 0))
}

function sourceRange(state: EditorState, start: number, end: number) {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}

function commandSpies() {
  return {
    applySourceCommandPlan: vi.fn(),
    delete: vi.fn(),
    deleteRange: vi.fn(),
    insertText: vi.fn(),
    replaceSelection: vi.fn()
  }
}
