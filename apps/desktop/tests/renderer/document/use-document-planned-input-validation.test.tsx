// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { DOCUMENT_PARAGRAPH_BREAK_PENDING_SOURCE } from '../../../../../packages/editor/src/document/document-planned-input-model'
import {
  useDocumentPlannedInput,
  type DocumentPlannedInputController
} from '../../../../../packages/editor/src/document/use-document-planned-input'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  runtime?.dispose()
  runtime = null
})

describe('Document paragraph Enter validation', () => {
  test('keeps the compilable pending source when the provider candidate is invalid', async () => {
    const source = '- item'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(source.length)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    const validateWorkspace = vi.fn(async () => ({ valid: false }))
    const input = await renderController({
      stateRef,
      sourceCommands,
      documentIntelligence: {
        prepareSourceCommand: vi.fn(async () => ({
          edits: [{
            startOffset: source.length,
            endOffset: source.length + DOCUMENT_PARAGRAPH_BREAK_PENDING_SOURCE.length,
            replacement: '\n- '
          }],
          selectionStartOffset: source.length + 3,
          selectionEndOffset: source.length + 3
        })),
        prepareSourceEdit: vi.fn(),
        validateWorkspace
      } as unknown as TylinaApi['documentIntelligence']
    })

    input.insertText('\n\n')
    await act(async () => {
      for (let index = 0; index < 8; index += 1) await Promise.resolve()
    })

    expect(validateWorkspace).toHaveBeenCalledOnce()
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          '/untitled/main.typ': expect.objectContaining({ contents: '- item\n- ' })
        })
      })
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe(`- item${DOCUMENT_PARAGRAPH_BREAK_PENDING_SOURCE}`)
  })

  test('keeps progressive marker input escaped when the provider candidate is invalid', async () => {
    const source = '\n'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(0)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    const validateWorkspace = vi.fn(async () => ({ valid: false }))
    const input = await renderController({
      stateRef,
      sourceCommands,
      documentIntelligence: {
        prepareSourceEdit: vi.fn(async () => ({
          replacement: '*invalid*',
          selectionOffset: '*invalid*'.length,
          documentInputState: 'complete'
        })),
        prepareSourceCommand: vi.fn(),
        validateWorkspace
      } as unknown as TylinaApi['documentIntelligence']
    })

    input.insertText('*')
    await act(async () => {
      for (let index = 0; index < 8; index += 1) await Promise.resolve()
    })

    expect(validateWorkspace).toHaveBeenCalledOnce()
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          '/untitled/main.typ': expect.objectContaining({
            contents: '*invalid*\n'
          })
        })
      })
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe('\\*\n')
  })
})

async function renderController({
  stateRef,
  sourceCommands,
  documentIntelligence
}: {
  stateRef: { current: EditorState }
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
}): Promise<DocumentPlannedInputController> {
  let controller: DocumentPlannedInputController | null = null
  root = createRoot(document.createElement('div'))
  await act(async () => {
    root?.render(
      <Harness
        stateRef={stateRef}
        sourceCommands={sourceCommands}
        documentIntelligence={documentIntelligence}
        onController={(value) => { controller = value }}
      />
    )
  })
  if (!controller) throw new Error('planned input controller did not render')
  return controller
}

function Harness({
  stateRef,
  sourceCommands,
  documentIntelligence,
  onController
}: {
  stateRef: { current: EditorState }
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
  onController(controller: DocumentPlannedInputController): void
}): null {
  onController(useDocumentPlannedInput({
    documentIntelligence,
    editorStateRef: stateRef,
    sourceCommands
  }))
  return null
}

function sourceRange(offset: number) {
  return {
    filePath: '/untitled/main.typ',
    start: { path: '/untitled/main.typ', offset, line: 0, column: offset },
    end: { path: '/untitled/main.typ', offset, line: 0, column: offset }
  }
}
