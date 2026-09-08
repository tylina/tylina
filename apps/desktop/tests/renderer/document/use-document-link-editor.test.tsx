// @vitest-environment happy-dom

import { act, useLayoutEffect, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type {
  LinkEditorInspection,
  LinkEditorModel,
  SourceEditPlan
} from '@tylina/document-intelligence'

import { useDocumentLinkEditor } from '../../../../../packages/editor/src/document/use-document-link-editor'
import {
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import type { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import type { MonacoWorkspaceSourceRepository } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-source-repository'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('useDocumentLinkEditor', () => {
  test('does not read a disposed repository when the workspace changes before the inspection effect mounts', async () => {
    const state = createLinkState('First document.', 2)
    let runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const previous = runtime.repository
    const repository = () => runtime.repository
    const inspectLink = vi.fn().mockResolvedValue(null)
    const api = { inspectLink, prepareLinkEdit: vi.fn(),
      renderedSelectionBoxesForSourceRange: vi.fn(), validateWorkspace: vi.fn() }
    function Harness() {
      const stateRef = useRef(state)
      useLayoutEffect(() => {
        runtime.dispose()
        runtime = new EditorSourceRuntime({ workspace: state.workspace })
        stateRef.current = { ...state, workspace: { ...state.workspace,
          sourceRevision: state.workspace.sourceRevision + 1 } }
        return () => runtime.dispose()
      }, [])
      useDocumentLinkEditor({ api, state, stateRef, repository,
        documentCommands: {} as DocumentSourceCommands })
      return null
    }
    container = document.createElement('div')
    root = createRoot(container)
    await act(async () => { root!.render(<Harness />) })
    expect(() => previous.getSnapshot()).toThrow('disposed')
    expect(inspectLink).not.toHaveBeenCalled()
  })
  test('inspects one compiled caret target and applies the exact captured edit plan', async () => {
    const source = 'Read #link("https://example.com")[Example].'
    const state = createLinkState(source, source.indexOf('Example') + 2)
    const filePath = state.workspace.mainFilePath
    const wrapperStart = source.indexOf('#link')
    const wrapperEnd = source.indexOf('].') + 1
    const range = sourceRange(filePath, wrapperStart, wrapperEnd)
    const inspectLink = vi.fn().mockResolvedValue({
      model: {
        destinationKind: 'url',
        destination: 'https://example.com',
        title: 'Example'
      },
      range
    })
    const renderedSelectionBoxesForSourceRange = vi.fn().mockResolvedValue([
      { pageIndex: 0, x: 20, y: 30, width: 25, height: 8 }
    ])
    const prepareLinkEdit = vi.fn().mockResolvedValue({
      replacement: '#link("https://typst.app")[Typst]',
      selectionOffset: 32,
      replaceStartOffset: wrapperStart,
      replaceEndOffset: wrapperEnd
    } satisfies SourceEditPlan)
    const applyCaptured = vi.fn().mockReturnValue({ status: 'applied' })
    const harness = await renderHarness({
      state,
      source,
      api: { inspectLink, renderedSelectionBoxesForSourceRange, prepareLinkEdit },
      applyCaptured
    })

    expect(harness.current.target?.inspection.model.title).toBe('Example')
    expect(inspectLink).toHaveBeenCalledTimes(1)
    expect(renderedSelectionBoxesForSourceRange).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath,
      startOffset: wrapperStart,
      endOffset: wrapperEnd
    })

    const model: LinkEditorModel = {
      destinationKind: 'url',
      destination: 'https://typst.app',
      title: 'Typst'
    }
    await act(async () => {
      expect(await harness.current.commit(model)).toBe(true)
    })
    expect(prepareLinkEdit).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath,
      startOffset: wrapperStart,
      endOffset: wrapperEnd,
      model
    })
    expect(applyCaptured).toHaveBeenCalledWith({
      filePath,
      expectedSource: source,
      expectedRevision: state.workspace.sourceRevision,
      plan: {
        edits: [{
          startOffset: wrapperStart,
          endOffset: wrapperEnd,
          replacement: '#link("https://typst.app")[Typst]'
        }],
        selectionStartOffset: wrapperStart + 32,
        selectionEndOffset: wrapperStart + 32
      }
    })
  })

  test('drops an asynchronous inspection when the caret revision changes', async () => {
    const source = '#link("https://example.com")[Example]'
    const state = createLinkState(source, source.indexOf('Example'))
    let resolveInspection: ((value: LinkEditorInspection | null) => void) | null = null
    const inspectLink = vi.fn(() => new Promise<LinkEditorInspection | null>((resolve) => {
      resolveInspection = resolve
    }))
    const harness = await renderHarness({
      state,
      source,
      api: {
        inspectLink,
        renderedSelectionBoxesForSourceRange: vi.fn(),
        prepareLinkEdit: vi.fn()
      },
      applyCaptured: vi.fn()
    })

    await harness.render({
      ...state,
      workspace: {
        ...state.workspace,
        sourceRevision: state.workspace.sourceRevision + 1
      }
    })
    await act(async () => {
      resolveInspection?.({
        model: {
          destinationKind: 'url', destination: 'https://example.com',
          title: 'Example'
        },
        range: sourceRange(state.workspace.mainFilePath, 0, source.length)
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(harness.current.target).toBeNull()
  })

  test('preserves the captured link when its whole-workspace candidate is invalid', async () => {
    const source = '#link("https://example.com")[Example]'
    const state = createLinkState(source, source.indexOf('Example'))
    const range = sourceRange(state.workspace.mainFilePath, 0, source.length)
    const applyCaptured = vi.fn()
    const validateWorkspace = vi.fn(async () => ({ valid: false }))
    const harness = await renderHarness({
      state,
      source,
      api: {
        inspectLink: vi.fn().mockResolvedValue({
          model: {
            destinationKind: 'url',
            destination: 'https://example.com',
            title: 'Example'
          },
          range
        }),
        renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([
          { pageIndex: 0, x: 20, y: 30, width: 25, height: 8 }
        ]),
        prepareLinkEdit: vi.fn().mockResolvedValue({
          replacement: '#link("broken")[Broken]'
        }),
        validateWorkspace
      },
      applyCaptured
    })

    await act(async () => {
      expect(await harness.current.commit({
        destinationKind: 'url',
        destination: 'broken',
        title: 'Broken'
      })).toBe(false)
    })

    expect(validateWorkspace).toHaveBeenCalledOnce()
    expect(applyCaptured).not.toHaveBeenCalled()
  })

  test('does not send disk-only workspace entries through link inspection IPC', async () => {
    const source = '#link("https://example.com")[Example]'
    const base = createLinkState(source, source.indexOf('Example'))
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
    const inspectLink = vi.fn().mockResolvedValue(null)
    await renderHarness({
      state,
      source,
      api: {
        inspectLink,
        renderedSelectionBoxesForSourceRange: vi.fn(),
        prepareLinkEdit: vi.fn()
      },
      applyCaptured: vi.fn()
    })

    const request = inspectLink.mock.calls[0]?.[0]
    expect(request?.workspace.resources).toEqual({})
    expect(request?.workspace).not.toHaveProperty('filePaths')
  })
})

async function renderHarness({
  state,
  source,
  api,
  applyCaptured
}: {
  state: EditorState
  source: string
  api: Pick<
    TylinaApi['documentIntelligence'],
    'inspectLink' | 'renderedSelectionBoxesForSourceRange' | 'prepareLinkEdit'
  > & Partial<Pick<TylinaApi['documentIntelligence'], 'validateWorkspace'>>
  applyCaptured: ReturnType<typeof vi.fn>
}) {
  const snapshot = { revision: state.workspace.sourceRevision, source }
  const repository = {
    getSnapshot: () => ({
      rootPath: state.workspace.rootPath,
      revision: snapshot.revision, sourceRevision: snapshot.revision,
      files: new Map([[state.workspace.mainFilePath, {
        text: { getText: () => snapshot.source }
      }]])
    })
  } as unknown as MonacoWorkspaceSourceRepository
  const documentCommands = {
    applySourceCommandPlanAtCapturedRange: applyCaptured
  } as unknown as DocumentSourceCommands
  const provider = {
    validateWorkspace: async () => ({ valid: true }),
    ...api
  } as Pick<
    TylinaApi['documentIntelligence'],
    | 'inspectLink'
    | 'renderedSelectionBoxesForSourceRange'
    | 'prepareLinkEdit'
    | 'validateWorkspace'
  >
  const current: { target: ReturnType<typeof useDocumentLinkEditor>['target']; commit: ReturnType<typeof useDocumentLinkEditor>['commit'] } = {
    target: null,
    commit: async () => false
  }
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  const currentRepository = () => repository

  const Harness = ({ value }: { value: EditorState }) => {
    const stateRef = useRef(value)
    stateRef.current = value
    const controller = useDocumentLinkEditor({
      api: provider,
      state: value,
      stateRef,
      repository: currentRepository,
      documentCommands
    })
    current.target = controller.target
    current.commit = controller.commit
    return null
  }
  const render = async (value: EditorState): Promise<void> => {
    await act(async () => {
      root?.render(<Harness value={value} />)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
  }
  await render(state)
  return { current, render }
}

function createLinkState(source: string, offset: number): EditorState {
  const compiled = applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 100, height: 100 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
  }])
  const range = sourceRange(compiled.workspace.mainFilePath, offset, offset)
  return applySelectedRenderedPositions(
    applySelectedSourceRange(compiled, range),
    [{ pageIndex: 0, x: 20, y: 30, height: 8, kind: 'text' }]
  )
}

function sourceRange(filePath: string, start: number, end: number) {
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}
