import { describe, expect, test, vi } from 'vitest'
import type { SetStateAction } from 'react'
import type { DocumentTarget } from '@tylina/document-intelligence'

import {
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { createProviderCoarseTargetSourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'
import { navigateFromWorkspaceSidebarTool } from '../../../../../packages/editor/src/workspace/sidebar-tool-navigation'

describe('workspace sidebar tool navigation', () => {
  test('returns keyboard ownership and repeats the focus request for the same node', () => {
    const initialState = createInitialEditorState('= Introduction\n\nBody')
    const stateRef: { current: EditorState } = {
      current: {
        ...initialState,
        mode: 'source' as const,
        activeEditingSurface: 'source' as const
      }
    }
    const requestDocumentFocus = vi.fn()

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(() => new Promise<never>(() => undefined)),
        renderedSelectionBoxesForSourceRange: vi.fn()
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath: initialState.workspace.mainFilePath,
      selection: { start: 0, end: 14 },
      requestDocumentFocus
    })

    expect(stateRef.current.activeEditingSurface).toBe('document')
    expect(stateRef.current.mode).toBe('split')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(0)
    expect(stateRef.current.selectedSourceRange?.end.offset).toBe(14)
    expect(requestDocumentFocus).toHaveBeenCalledTimes(1)

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(() => new Promise<never>(() => undefined)),
        renderedSelectionBoxesForSourceRange: vi.fn()
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath: initialState.workspace.mainFilePath,
      selection: { start: 0, end: 14 },
      requestDocumentFocus
    })

    expect(requestDocumentFocus).toHaveBeenCalledTimes(2)
  })

  test('preserves an explicitly selected outer node instead of replacing it with a child target', async () => {
    const source = '- *Document* item'
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const childRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: 2, end: 12 }
    })!
    const stateRef: { current: EditorState } = { current: initialState }
    const setEditorState = vi.fn((update: SetStateAction<EditorState>) => {
      stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
    })

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(async () => ({
          kind: 'visibleStructure' as const,
          range: childRange
        })),
        renderedSelectionBoxesForSourceRange: vi.fn(async () => [])
      },
      editorStateRef: stateRef,
      setEditorState,
      filePath,
      selection: { start: 0, end: source.length },
      preserveExactSelection: true,
      requestDocumentFocus: vi.fn()
    })

    await vi.waitFor(() => expect(setEditorState).toHaveBeenCalledTimes(2))
    expect(stateRef.current.selectedSourceRange).toMatchObject({
      start: { offset: 0 },
      end: { offset: source.length }
    })
    expect(stateRef.current.activeEditingSurface).toBe('document')
  })

  test('preserves a provider-confirmed placeholder anchor for an exact caret', async () => {
    const source = '#rect[]'
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const caretOffset = '#rect['.length
    const caretRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: caretOffset, end: caretOffset }
    })!
    const stateRef: { current: EditorState } = { current: initialState }

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(async () => ({
          kind: 'text' as const,
          range: caretRange,
          placeholderAnchor: true
        })),
        renderedSelectionBoxesForSourceRange: vi.fn(async () => [])
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath,
      selection: { start: caretOffset, end: caretOffset },
      preserveExactSelection: true,
      requestDocumentFocus: vi.fn()
    })

    await vi.waitFor(() => expect(stateRef.current.documentAnchor).not.toBeNull())
    expect(stateRef.current.documentAnchor?.selectedSourceRange).toEqual(caretRange)
    expect(stateRef.current.selectedSourceRange).toEqual(caretRange)
  })

  test('defers a stable Document navigation until the provider confirms its target', async () => {
    const source = 'First\n\nSecond'
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const originalRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: 0, end: 0 }
    })!
    const stateRef: { current: EditorState } = {
      current: {
        ...initialState,
        selectedSourceRange: originalRange
      }
    }
    let resolveTarget = (_target: null): void => undefined
    const targetPromise = new Promise<null>((resolve) => {
      resolveTarget = resolve
    })
    const requestDocumentFocus = vi.fn()

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(() => targetPromise),
        renderedSelectionBoxesForSourceRange: vi.fn(async () => [])
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath,
      selection: { start: source.length, end: source.length },
      preserveExactSelection: true,
      preserveDocumentPageCount: true,
      requestDocumentFocus
    })

    expect(stateRef.current.selectedSourceRange).toEqual(originalRange)
    expect(requestDocumentFocus).not.toHaveBeenCalled()

    resolveTarget(null)
    await targetPromise
    await Promise.resolve()

    expect(stateRef.current.selectedSourceRange).toEqual(originalRange)
    expect(stateRef.current.mode).toBe('document')
    expect(stateRef.current.activeEditingSurface).toBe('document')
    expect(requestDocumentFocus).not.toHaveBeenCalled()
  })

  test('guards a slide-entry placeholder against changing the physical page count', async () => {
    const source = '#rect[]'
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const caretOffset = '#rect['.length
    const caretRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: caretOffset, end: caretOffset }
    })!
    const stateRef: { current: EditorState } = {
      current: {
        ...initialState,
        compileStatus: 'success',
        preview: {
          ...initialState.preview,
          kind: 'typst',
          svgPages: [{
            pageIndex: 0,
            pageSize: { width: 160, height: 90 },
            svg: ''
          }],
          snapshot: {
            sourceRevision: 0,
            renderGeneration: 0,
            pages: [{
              pageIndex: 0,
              pageSize: { width: 160, height: 90 },
              pageOffset: { x: 0, y: 0 }
            }]
          }
        }
      }
    }
    const requestDocumentFocus = vi.fn()

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(async () => ({
          kind: 'text' as const,
          range: caretRange,
          placeholderAnchor: true
        })),
        renderedSelectionBoxesForSourceRange: vi.fn(async () => [])
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath,
      selection: { start: caretOffset, end: caretOffset },
      preserveExactSelection: true,
      preserveDocumentPageCount: true,
      requestDocumentFocus
    })

    await vi.waitFor(() => expect(stateRef.current.documentAnchor).not.toBeNull())
    expect(stateRef.current.documentAnchor?.expectedPageCount).toBe(1)
    expect(stateRef.current.selectedSourceRange).toEqual(caretRange)
    expect(requestDocumentFocus).toHaveBeenCalledOnce()
  })

  test('projects a slide entry caret without taking keyboard focus from the filmstrip', async () => {
    const source = '#slide[]'
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const caretOffset = '#slide['.length
    const caretRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: caretOffset, end: caretOffset }
    })!
    const stateRef: { current: EditorState } = { current: initialState }
    const requestDocumentFocus = vi.fn()

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(async () => ({
          kind: 'text' as const,
          range: caretRange,
          placeholderAnchor: true
        })),
        renderedSelectionBoxesForSourceRange: vi.fn(async () => [])
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath,
      selection: { start: caretOffset, end: caretOffset },
      preserveExactSelection: true,
      preserveDocumentPageCount: true,
      focusDocument: false,
      requestDocumentFocus
    })

    await vi.waitFor(() => expect(stateRef.current.documentAnchor).not.toBeNull())
    expect(stateRef.current.activeEditingSurface).toBe('document')
    expect(stateRef.current.selectedSourceRange).toEqual(caretRange)
    expect(requestDocumentFocus).not.toHaveBeenCalled()
  })

  test('ignores a superseded stable Document navigation response', async () => {
    const source = 'First\n\nSecond'
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const stateRef: { current: EditorState } = { current: initialState }
    const requestDocumentFocus = vi.fn()
    let resolveFirst = (_target: DocumentTarget): void => undefined
    let resolveSecond = (_target: DocumentTarget): void => undefined
    const firstTarget = new Promise<DocumentTarget>((resolve) => {
      resolveFirst = resolve
    })
    const secondTarget = new Promise<DocumentTarget>((resolve) => {
      resolveSecond = resolve
    })
    let latestRequest = 0
    const navigate = (
      selection: { start: number; end: number },
      targetPromise: Promise<DocumentTarget>
    ) => {
      const request = ++latestRequest
      navigateFromWorkspaceSidebarTool({
        documentIntelligence: {
          documentTargetForSourceOffset: vi.fn(() => targetPromise),
          renderedSelectionBoxesForSourceRange: vi.fn(async () => [])
        },
        editorStateRef: stateRef,
        setEditorState(update) {
          stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
        },
        filePath,
        selection,
        preserveExactSelection: true,
        preserveDocumentPageCount: true,
        requestDocumentFocus,
        isCurrentRequest: () => latestRequest === request
      })
    }
    const firstRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: 0, end: 0 }
    })!
    const secondRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: source.length, end: source.length }
    })!

    navigate({ start: 0, end: 0 }, firstTarget)
    navigate({ start: source.length, end: source.length }, secondTarget)
    resolveFirst({ kind: 'text', range: firstRange })
    await firstTarget
    await Promise.resolve()
    expect(stateRef.current.selectedSourceRange).toBeNull()

    resolveSecond({ kind: 'text', range: secondRange })
    await secondTarget
    await vi.waitFor(() => expect(stateRef.current.selectedSourceRange).toEqual(secondRange))

    expect(stateRef.current.selectedSourceRange).toEqual(secondRange)
    expect(requestDocumentFocus).toHaveBeenCalledOnce()
  })

  test('keeps cross-file items in Split Source without requesting Document focus', () => {
    const initialState = createInitialEditorState('= Main')
    const filePath = '/untitled/chapter.typ'
    const stateRef: { current: EditorState } = {
      current: {
        ...initialState,
        workspace: {
          ...initialState.workspace,
          files: {
            ...initialState.workspace.files,
            [filePath]: { path: filePath, contents: '= Chapter' }
          }
        }
      }
    }
    const requestDocumentFocus = vi.fn()

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(),
        renderedSelectionBoxesForSourceRange: vi.fn()
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath,
      selection: { start: 0, end: 9 },
      requestDocumentFocus
    })

    expect(stateRef.current.mode).toBe('split')
    expect(stateRef.current.activeEditingSurface).toBe('source')
    expect(requestDocumentFocus).not.toHaveBeenCalled()
  })

  test('opens a provider-owned leading invisible node in Prefix', async () => {
    const source = '#let answer = 42\n\nBody'
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const targetRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: 0, end: source.indexOf('\n') }
    })!
    const stateRef: { current: EditorState } = { current: initialState }
    const openSourceEditSurface = vi.fn(() => true)

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(async () => ({
          kind: 'invisibleSource' as const,
          range: targetRange
        })),
        renderedSelectionBoxesForSourceRange: vi.fn(async () => [])
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath,
      selection: { start: targetRange.start.offset, end: targetRange.end.offset },
      requestDocumentFocus: vi.fn(),
      openSourceEditSurface
    })

    await vi.waitFor(() => expect(openSourceEditSurface).toHaveBeenCalledWith({
      range: targetRange
    }))
    expect(stateRef.current.mode).toBe('document')
    expect(stateRef.current.activeEditingSurface).toBe('document')
  })

  test('creates a Lens-capable coarse target when provider geometry is available', async () => {
    const source = 'Before\n\n#pagebreak()\n\nAfter'
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const start = source.indexOf('#pagebreak')
    const targetRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start, end: start + '#pagebreak()'.length }
    })!
    const stateRef: { current: EditorState } = {
      current: { ...initialState, compileStatus: 'success' }
    }
    const anchorBox = { pageIndex: 0, x: 12, y: 24, width: 2, height: 10 }

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(async () => ({
          kind: 'providerCoarse' as const,
          range: targetRange
        })),
        renderedSelectionBoxesForSourceRange: vi.fn(async () => [anchorBox])
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath,
      selection: { start: targetRange.start.offset, end: targetRange.end.offset },
      requestDocumentFocus: vi.fn(),
      openSourceEditSurface: () => false
    })

    await vi.waitFor(() => expect(
      stateRef.current.documentProviderCoarseTarget?.anchorBoxes
    ).toEqual([anchorBox]))
    expect(createProviderCoarseTargetSourceLensDraft(stateRef.current)).toMatchObject({
      range: targetRange,
      triggerKind: 'provider-coarse'
    })
  })

  test('falls back to Split Source when an invisible node has no honest Document anchor', async () => {
    const source = 'Before\n\n#let answer = 42\n\nAfter'
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const start = source.indexOf('#let')
    const targetRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start, end: start + '#let answer = 42'.length }
    })!
    const stateRef: { current: EditorState } = { current: initialState }
    const renderedSelectionBoxesForSourceRange = vi.fn(async () => [{
      pageIndex: 0, x: 0, y: 0, width: 20, height: 10
    }])

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(async () => ({
          kind: 'invisibleSource' as const,
          range: targetRange
        })),
        renderedSelectionBoxesForSourceRange
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath,
      selection: { start: targetRange.start.offset, end: targetRange.end.offset },
      requestDocumentFocus: vi.fn(),
      openSourceEditSurface: () => false
    })

    await vi.waitFor(() => expect(stateRef.current.activeEditingSurface).toBe('source'))
    expect(stateRef.current.mode).toBe('split')
    expect(stateRef.current.selectedSourceRange).toEqual(targetRange)
    expect(renderedSelectionBoxesForSourceRange).not.toHaveBeenCalled()
  })
})
