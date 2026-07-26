// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyDocumentTargetMoveIntent,
  applyRenderedSvgPages,
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { EditorSourceRuntime } from '../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import {
  useDocumentPrefixArea,
  type DocumentPrefixAreaController
} from '../../../src/renderer/src/document/prefix-area/use-prefix-area'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null

afterEach(() => {
  act(() => {
    root?.unmount()
    container?.remove()
  })
  root = null
  container = null
  runtime?.dispose()
  runtime = null
})

describe('Document Prefix Area controller', () => {
  test('queries the canonical Prefix while a leading blank uses an anchor preview', async () => {
    const source = '\n= Introduction\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const blankLineCaret = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const anchored = applyDocumentTargetMoveIntent(rendered, {
      kind: 'placeholder-anchor',
      range: blankLineCaret
    })!
    const state = applyRenderedSvgPages(anchored, rendered.preview.svgPages)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 1 }
    })!
    runtime = new EditorSourceRuntime({ workspace: state.workspace })

    expect(state.preview.snapshot.sourceRevision).toBe(
      state.workspace.sourceRevision + 1
    )

    const documentPrefixRange = vi.fn().mockResolvedValue(prefix)
    const controller = await renderController({ state, prefix, documentPrefixRange })
    await act(async () => {
      await Promise.resolve()
    })

    expect(documentPrefixRange).toHaveBeenCalledTimes(1)
    expect(controller.getController().range).toEqual(prefix)
    expect(controller.getController().openForDocumentBoundaryMove(blankLineCaret, 'up'))
      .toBe(true)

    await act(async () => {
      await Promise.resolve()
    })
    expect(controller.getState().activeEditingSurface).toBe('prefix')
    expect(controller.getController().visible).toBe(true)
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })

  test('waits for the successful preview revision before querying Prefix', async () => {
    const source = '= Introduction\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const state = {
      ...rendered,
      workspace: {
        ...rendered.workspace,
        sourceRevision: rendered.workspace.sourceRevision + 1
      }
    }
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const documentPrefixRange = vi.fn().mockResolvedValue(prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })

    await renderController({ state, prefix, documentPrefixRange })
    await act(async () => {
      await Promise.resolve()
    })

    expect(state.preview.snapshot.sourceRevision).not.toBe(state.workspace.sourceRevision)
    expect(documentPrefixRange).not.toHaveBeenCalled()
  })

  test('does not serialize the filesystem tree when refreshing the Prefix range', async () => {
    const source = '= Introduction\n'
    const base = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const filePath = base.workspace.mainFilePath
    const state = {
      ...base,
      workspace: {
        ...base.workspace,
        rootAccess: 'filesystem' as const,
        filePaths: [filePath, '/project/assets/disk-only.png'],
        resources: {
          '/project/assets/disk-only.png': {
            path: '/project/assets/disk-only.png',
            kind: 'image' as const
          }
        }
      }
    }
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: 0, end: 0 }
    })!
    const documentPrefixRange = vi.fn().mockResolvedValue(prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })

    await renderController({ state, prefix, documentPrefixRange })
    await act(async () => { await Promise.resolve() })

    const request = documentPrefixRange.mock.calls[0]?.[0]
    expect(request?.workspace.resources).toEqual({})
    expect(request?.workspace).not.toHaveProperty('filePaths')
  })

  test('reopens a real first-line blank after leaving it for Document', async () => {
    const source = '\n= Introduction\n'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const boundary = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 1, end: 1 }
    })!
    const state = applySelectedSourceRange(initial, boundary)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 1 }
    })!
    runtime = new EditorSourceRuntime({ workspace: state.workspace })

    const rendered = await renderController({ state, prefix })
    await act(async () => {
      await Promise.resolve()
    })

    expect(rendered.controller.openForDocumentBoundaryMove(boundary, 'up')).toBe(true)
    await act(async () => {
      await Promise.resolve()
    })
    expect(rendered.getState().activeEditingSurface).toBe('prefix')
    expect(rendered.getController().visible).toBe(true)
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)

    act(() => {
      rendered.getController().exitToDocument('down')
      expect(rendered.getController().openForDocumentBoundaryMove(boundary, 'up')).toBe(true)
    })

    expect(rendered.getState().activeEditingSurface).toBe('prefix')
    expect(rendered.getController().visible).toBe(true)
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })
})

async function renderController({
  state,
  prefix,
  documentPrefixRange = vi.fn().mockResolvedValue(prefix)
}: {
  state: EditorState
  prefix: NonNullable<EditorState['selectedSourceRange']>
  documentPrefixRange?: ReturnType<typeof vi.fn>
}): Promise<{
  controller: DocumentPrefixAreaController
  getController(): DocumentPrefixAreaController
  getState(): EditorState
}> {
  let controller: DocumentPrefixAreaController | null = null
  let latestState = state
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => {
    root?.render(
      <ControllerHarness
        initialState={state}
        api={{
          documentPrefixRange
        } as unknown as TylinaApi['documentIntelligence']}
        onController={(next) => {
          controller = next
        }}
        onState={(next) => {
          latestState = next
        }}
      />
    )
  })

  if (!controller) throw new Error('controller did not render')
  return {
    controller,
    getController: () => controller!,
    getState: () => latestState
  }
}

function ControllerHarness({
  initialState,
  api,
  onController,
  onState
}: {
  initialState: EditorState
  api: TylinaApi['documentIntelligence']
  onController(controller: DocumentPrefixAreaController): void
  onState(state: EditorState): void
}): null {
  const [state, setState] = useState(initialState)
  const stateRef = useRef(state)
  stateRef.current = state
  onState(state)
  onController(useDocumentPrefixArea({
    api,
    repository: runtime!.repository,
    state,
    stateRef,
    setState,
    available: true
  }))
  return null
}
