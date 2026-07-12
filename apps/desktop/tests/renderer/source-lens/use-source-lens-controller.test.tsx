// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  applyRenderedSvgPages,
  applySelectedSourceRange,
  createInitialEditorState,
  markEditorCompileFailed,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { initializeTylinaMonacoServices } from '../../../src/renderer/src/editor/source-repository/monaco-workspace-edit-bridge'
import { MonacoWorkspaceSourceRepository } from '../../../src/renderer/src/editor/source-repository/monaco-workspace-source-repository'
import type { SourceLensDraft } from '../../../src/renderer/src/source-lens/model'
import {
  useSourceLensController,
  type SourceLensController,
  type SourceLensExitTargetResolver
} from '../../../src/renderer/src/source-lens/use-source-lens-controller'

import { createSourceRangeForOffsets } from './model/helpers'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const pages = [{
  pageIndex: 0,
  pageSize: { width: 595, height: 842 },
  svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
}]

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let repository: MonacoWorkspaceSourceRepository | null = null
let harness: SourceLensHarnessApi | null = null

beforeAll(() => {
  initializeTylinaMonacoServices()
})

afterEach(() => {
  act(() => {
    root?.unmount()
    container?.remove()
  })
  repository?.dispose()
  for (const model of monaco.editor.getModels()) {
    model.dispose()
  }
  root = null
  container = null
  repository = null
  harness = null
})

describe('source lens controller finish lifecycle', () => {
  test('waits for the exact pending draft and commits it after a successful compile', async () => {
    const source = 'Alpha $x$ Beta\n'
    const initialState = createLensState(source)
    const draft = createMathDraft(initialState, source)
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft)
    })
    await act(async () => {
      harness?.controller.handleChangeSourceLensDraft('$x + y$')
      harness?.controller.requestSourceLensFinish()
    })

    expect(harness?.controller.sourceLensDraft?.value).toBe('$x + y$')
    expect(readRepositorySource()).toBe(source)

    await act(async () => {
      harness?.setEditorState((state) => applyRenderedSvgPages(state, pages))
    })

    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(readRepositorySource()).toBe('Alpha $x + y$ Beta\n')
  })

  test('cancels a pending finish after the exact draft compile fails', async () => {
    const source = 'Alpha $x$ Beta\n'
    const initialState = createLensState(source)
    const draft = createMathDraft(initialState, source)
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft)
    })
    await act(async () => {
      harness?.controller.handleChangeSourceLensDraft('$x +$')
      harness?.controller.requestSourceLensFinish()
    })
    await act(async () => {
      harness?.setEditorState((state) =>
        markEditorCompileFailed(state, 'failed to compile draft')
      )
    })

    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(readRepositorySource()).toBe(source)
    expect(harness?.editorState.sourceLensPreview).toBeNull()
  })
})

interface SourceLensHarnessApi {
  controller: SourceLensController
  editorState: EditorState
  setEditorState: React.Dispatch<React.SetStateAction<EditorState>>
}

function SourceLensHarness({ initialState }: { initialState: EditorState }): null {
  const [editorState, setEditorState] = useState(initialState)
  const editorStateRef = useRef(editorState)
  const exitResolverRef = useRef<SourceLensExitTargetResolver | null>(null)
  editorStateRef.current = editorState
  const controller = useSourceLensController({
    editorState,
    editorStateRef,
    setEditorState,
    isDocumentEditingSurfaceActive: true,
    selectedWorkspaceSourceText: null,
    resolveDocumentTargetMoveFromStateRef: exitResolverRef,
    insertDocumentText: () => undefined,
    sourceRepository: () => requireRepository()
  })
  harness = { controller, editorState, setEditorState }
  return null
}

async function renderHarness(initialState: EditorState): Promise<void> {
  repository = new MonacoWorkspaceSourceRepository({
    id: 'source-lens-controller-test',
    rootPath: initialState.workspace.rootPath,
    mainFilePath: initialState.workspace.mainFilePath,
    files: Object.fromEntries(
      Object.entries(initialState.workspace.files).map(([filePath, file]) => [
        filePath,
        file.contents
      ])
    ),
    languageId: 'plaintext'
  })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(<SourceLensHarness initialState={initialState} />)
  })
}

function createLensState(source: string): EditorState {
  const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
  const mathStart = source.indexOf('$x$')
  return applySelectedSourceRange(
    rendered,
    createSourceRangeForOffsets(rendered, mathStart, mathStart + '$x$'.length)
  )
}

function createMathDraft(state: EditorState, source: string): SourceLensDraft {
  const mathStart = source.indexOf('$x$')
  return {
    range: createSourceRangeForOffsets(state, mathStart, mathStart + '$x$'.length),
    value: '$x$',
    originalValue: '$x$',
    anchorBoxes: [],
    sourceRevision: state.workspace.sourceRevision,
    triggerKind: 'inline-math'
  }
}

function readRepositorySource(): string | undefined {
  const currentRepository = requireRepository()
  return currentRepository
    .getSnapshot()
    .files.get(currentRepository.getSnapshot().mainFilePath)
    ?.text.getText()
}

function requireRepository(): MonacoWorkspaceSourceRepository {
  if (!repository) {
    throw new Error('Expected source repository')
  }
  return repository
}
