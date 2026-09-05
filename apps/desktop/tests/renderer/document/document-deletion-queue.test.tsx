// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import {
  useDocumentTargetResolution,
  type DocumentTargetResolutionController
} from '../../../../../packages/editor/src/document/use-document-target-resolution'
import { createDocumentTargetSourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  runtime?.dispose()
  runtime = null
})

describe('Document command queue', () => {
  test.each(['backspace', 'delete'] as const)(
    'deletes a provider-confirmed paragraph break as one %s history step',
    async (direction) => {
      const source = 'Alpha.\n\nBeta.'
      const paragraphBreakStart = source.indexOf('\n')
      const paragraphBreakEnd = source.indexOf('Beta')
      const caret = direction === 'backspace' ? paragraphBreakEnd : paragraphBreakStart
      const initialState = applySelectedSourceRange(
        applyRenderedSvgPages(createInitialEditorState(source), [
          {
            pageIndex: 0,
            pageSize: { width: 100, height: 100 },
            svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
          }
        ]),
        sourceRange(caret)
      )
      const stateRef = { current: initialState }
      runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
      const sourceCommands = new DocumentSourceCommands({
        repository: () => runtime!.repository,
        getState: () => stateRef.current,
        setState(update) {
          stateRef.current = update(stateRef.current)
        }
      })
      const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
      let controller: DocumentTargetResolutionController | null = null
      const container = document.createElement('div')
      root = createRoot(container)

      await act(async () => {
        root?.render(
          <DeletionControllerHarness
            stateRef={stateRef}
            sourceCommands={sourceCommands}
            documentIntelligence={{
              documentTargetForSourceOffset: vi.fn().mockResolvedValue({
                kind: 'text',
                range: sourceRangeBetween(paragraphBreakStart, paragraphBreakEnd)
              }),
              labelAttachTargetForSourceOffset: vi.fn(),
              validateWorkspace,
              renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
            } as unknown as TylinaApi['documentIntelligence']}
            onController={(nextController) => {
              controller = nextController
            }}
          />
        )
      })

      const activeController = controller as DocumentTargetResolutionController | null
      if (!activeController) throw new Error('deletion controller did not render')
      activeController.resolveDocumentDeletion(direction)

      await vi.waitFor(() => {
        expect(runtime!.repository.getModel('/untitled/main.typ').getValue()).toBe('Alpha.Beta.')
      })
      expect(validateWorkspace).toHaveBeenCalledWith({
        workspace: expect.objectContaining({
          files: expect.objectContaining({
            '/untitled/main.typ': expect.objectContaining({
              contents: 'Alpha.Beta.'
            })
          })
        })
      })

      await runtime.repository.undo('/untitled/main.typ')
      expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(source)
    }
  )

  test('selects an empty term before Delete can remove its description separator', async () => {
    const source = '/ text:\nAfter.'
    const termEnd = source.indexOf('\n')
    const caret = source.indexOf(':')
    const termRange = sourceRangeBetween(0, termEnd)
    const initialState = applySelectedSourceRange(
      applyRenderedSvgPages(createInitialEditorState(source), [
        {
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
        }
      ]),
      sourceRange(caret)
    )
    const stateRef = { current: initialState }
    runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'visibleStructure',
      range: termRange
    })
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
    let controller: DocumentTargetResolutionController | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <DeletionControllerHarness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            documentTargetForSourceOffset,
            labelAttachTargetForSourceOffset: vi.fn(),
            validateWorkspace,
            renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    const activeController = controller as DocumentTargetResolutionController | null
    if (!activeController) throw new Error('deletion controller did not render')
    activeController.resolveDocumentDeletion('delete')

    await vi.waitFor(() => {
      expect(stateRef.current.selectedSourceRange).toEqual(termRange)
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(source)
    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(expect.objectContaining({
      offset: termEnd,
      context: expect.objectContaining({
        selectedStartOffset: caret,
        selectedEndOffset: caret,
        direction: 'right',
        intent: 'delete'
      })
    }))
    expect(validateWorkspace).not.toHaveBeenCalled()

    activeController.resolveDocumentDeletion('delete')
    await vi.waitFor(() => {
      expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
        .toBe(source.slice(termEnd))
    })
    expect(validateWorkspace).toHaveBeenCalledOnce()

    await runtime.repository.undo('/untitled/main.typ')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(source)
  })

  test('degrades a provider-confirmed empty term marker across the Backspace caret', async () => {
    const source = '/ :\nAfter.'
    const caret = 2
    const markerRange = sourceRangeBetween(0, 3)
    const initialState = applySelectedSourceRange(
      applyRenderedSvgPages(createInitialEditorState(source), [
        {
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
        }
      ]),
      sourceRange(caret)
    )
    const stateRef = { current: initialState }
    runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'text',
      range: markerRange
    })
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
    let controller: DocumentTargetResolutionController | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <DeletionControllerHarness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            documentTargetForSourceOffset,
            labelAttachTargetForSourceOffset: vi.fn(),
            validateWorkspace,
            renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    const activeController = controller as DocumentTargetResolutionController | null
    if (!activeController) throw new Error('deletion controller did not render')
    activeController.resolveDocumentDeletion('backspace')

    await vi.waitFor(() => {
      expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
        .toBe(source.slice(markerRange.end.offset))
    })
    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(expect.objectContaining({
      offset: caret - 1,
      context: expect.objectContaining({
        selectedStartOffset: caret,
        selectedEndOffset: caret,
        direction: 'left',
        intent: 'delete'
      })
    }))
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          '/untitled/main.typ': expect.objectContaining({
            contents: source.slice(markerRange.end.offset)
          })
        })
      })
    })
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(0)
    expect(stateRef.current.selectedSourceRange?.end.offset).toBe(0)

    await runtime.repository.undo('/untitled/main.typ')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(source)
  })

  test.each([
    {
      name: 'opening',
      caret: 1,
      markerStart: 0,
      markerEnd: 1,
      replacement: 'strong\\*',
      selectionOffset: 0
    },
    {
      name: 'closing',
      caret: 8,
      markerStart: 7,
      markerEnd: 8,
      replacement: '\\*strong',
      selectionOffset: '\\*strong'.length
    }
  ])('deletes a $name inline marker as one safe provider edit', async ({
    caret,
    markerStart,
    markerEnd,
    replacement,
    selectionOffset
  }) => {
    const source = '*strong*'
    const initialState = applySelectedSourceRange(
      applyRenderedSvgPages(createInitialEditorState(source), [
        {
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
        }
      ]),
      sourceRange(caret)
    )
    const stateRef = { current: initialState }
    runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    const markerRange = sourceRangeBetween(markerStart, markerEnd)
    const inlineMarkup = {
      kind: 'strong' as const,
      range: sourceRangeBetween(0, source.length),
      openingMarkerRange: sourceRangeBetween(0, 1),
      contentRange: sourceRangeBetween(1, source.length - 1),
      closingMarkerRange: sourceRangeBetween(source.length - 1, source.length)
    }
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'text',
      range: sourceRange(markerStart),
      inlineMarkups: [inlineMarkup]
    })
    const prepareSourceEdit = vi.fn().mockResolvedValue({
      replacement,
      replaceStartOffset: 0,
      replaceEndOffset: source.length,
      selectionOffset
    })
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
    let controller: DocumentTargetResolutionController | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <DeletionControllerHarness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            documentTargetForSourceOffset,
            prepareSourceEdit,
            labelAttachTargetForSourceOffset: vi.fn(),
            validateWorkspace,
            renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    const activeController = controller as DocumentTargetResolutionController | null
    if (!activeController) throw new Error('deletion controller did not render')
    activeController.resolveDocumentDeletion('backspace')

    await vi.waitFor(() => {
      expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
        .toBe(replacement)
    })
    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(expect.objectContaining({
      offset: markerStart,
      context: expect.objectContaining({
        selectedStartOffset: caret,
        selectedEndOffset: caret,
        direction: 'left',
        intent: 'delete'
      })
    }))
    expect(prepareSourceEdit).toHaveBeenCalledWith(expect.objectContaining({
      startOffset: markerRange.start.offset,
      endOffset: markerRange.end.offset,
      replacement: ''
    }))
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          '/untitled/main.typ': expect.objectContaining({
            contents: replacement
          })
        })
      })
    })
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(selectionOffset)

    await runtime.repository.undo('/untitled/main.typ')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(source)
  })

  test('opens the adjacent invisible source for editing before Backspace can delete it', async () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const invisibleStart = source.indexOf('#set')
    const invisibleEnd = source.indexOf('\nBeta')
    const caret = source.indexOf('Beta')
    const initialState = applySelectedRenderedPositions(
      applySelectedSourceRange(
        applyRenderedSvgPages(createInitialEditorState(source), [
          {
            pageIndex: 0,
            pageSize: { width: 100, height: 100 },
            svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
          }
        ]),
        sourceRange(caret)
      ),
      [{ pageIndex: 0, x: 24, y: 48, height: 12, kind: 'text' }]
    )
    const stateRef = { current: initialState }
    runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    const validateWorkspace = vi.fn()
    let controller: DocumentTargetResolutionController | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <DeletionControllerHarness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            documentTargetForSourceOffset: vi.fn().mockResolvedValue({
              kind: 'invisibleSource',
              range: sourceRangeBetween(invisibleStart, invisibleEnd)
            }),
            labelAttachTargetForSourceOffset: vi.fn(),
            validateWorkspace,
            renderedSelectionBoxesForSourceRange: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    const activeController = controller as DocumentTargetResolutionController | null
    if (!activeController) throw new Error('deletion controller did not render')
    activeController.resolveDocumentDeletion('backspace')

    await vi.waitFor(() => {
      expect(stateRef.current.documentInvisibleSourceTarget).not.toBeNull()
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(source)
    expect(validateWorkspace).not.toHaveBeenCalled()
    expect(stateRef.current.selectedSourceRange).toEqual(
      sourceRangeBetween(invisibleStart, invisibleEnd)
    )
    expect(stateRef.current.documentInvisibleSourceTarget?.anchorBoxes).toHaveLength(1)
    expect(createDocumentTargetSourceLensDraft(stateRef.current)).toEqual(
      expect.objectContaining({
        triggerKind: 'invisible-source',
        range: sourceRangeBetween(invisibleStart, invisibleEnd)
      })
    )
  })

  test('keeps immediate Backspace when the inserted paragraph finishes rendering', async () => {
    const source = 'Alpha.Beta.'
    const insertionOffset = source.indexOf('Beta')
    const initialState = applySelectedSourceRange(
      applyRenderedSvgPages(createInitialEditorState(source), [
        {
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
        }
      ]),
      sourceRange(insertionOffset)
    )
    const stateRef = { current: initialState }
    runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    let resolveTarget: (() => void) | null = null
    const documentTargetForSourceOffset = vi.fn(async (request) => {
      await new Promise<void>((resolve) => {
        resolveTarget = resolve
      })
      return {
        kind: 'text' as const,
        range: sourceRangeBetween(
          request.context.selectedStartOffset - 2,
          request.context.selectedStartOffset
        )
      }
    })
    let controller: DocumentTargetResolutionController | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <DeletionControllerHarness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            documentTargetForSourceOffset,
            labelAttachTargetForSourceOffset: vi.fn(),
            validateWorkspace: vi.fn().mockResolvedValue({ valid: true }),
            renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    sourceCommands.insertText('\n\n')
    const activeController = controller as DocumentTargetResolutionController | null
    if (!activeController) throw new Error('deletion controller did not render')
    activeController.resolveDocumentDeletion('backspace')

    await vi.waitFor(() => expect(documentTargetForSourceOffset).toHaveBeenCalledOnce())
    stateRef.current = applyRenderedSvgPages(stateRef.current, [
      {
        pageIndex: 0,
        pageSize: { width: 100, height: 100 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><g /></svg>'
      }
    ])
    await act(async () => {
      resolveTarget?.()
      await vi.waitFor(() => {
        expect(runtime!.repository.getModel('/untitled/main.typ').getValue()).toBe(source)
      })
    })
    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(expect.objectContaining({
      offset: insertionOffset + 1,
      context: expect.objectContaining({
        selectedStartOffset: insertionOffset + 2,
        selectedEndOffset: insertionOffset + 2
      })
    }))
  })

  test('rebases every queued Backspace on the latest accepted source state', async () => {
    const source = 'test'
    const initialState = applySelectedSourceRange(
      applyRenderedSvgPages(createInitialEditorState(source), [
        {
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
        }
      ]),
      sourceRange(source.length)
    )
    const stateRef = { current: initialState }
    runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    let resolveFirstTarget: (() => void) | null = null
    const requestOffsets: number[] = []
    const requestRevisions: number[] = []
    const documentTargetForSourceOffset = vi.fn(async (request) => {
      requestOffsets.push(request.offset)
      requestRevisions.push(request.workspace.sourceRevision)
      if (requestOffsets.length === 1) {
        await new Promise<void>((resolve) => {
          resolveFirstTarget = resolve
        })
      }
      return {
        kind: 'text' as const,
        range: sourceRange(request.offset)
      }
    })
    let controller: DocumentTargetResolutionController | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <DeletionControllerHarness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            documentTargetForSourceOffset,
            labelAttachTargetForSourceOffset: vi.fn(),
            validateWorkspace: vi.fn().mockResolvedValue({ valid: true }),
            renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    const activeController = controller as DocumentTargetResolutionController | null
    if (!activeController) {
      throw new Error('deletion controller did not render')
    }
    activeController.resolveDocumentDeletion('backspace')
    activeController.resolveDocumentDeletion('backspace')
    activeController.resolveDocumentDeletion('backspace')
    activeController.resolveDocumentDeletion('backspace')
    expect(requestOffsets).toEqual([3])

    await act(async () => {
      resolveFirstTarget?.()
      await vi.waitFor(() => {
        expect(requestOffsets).toHaveLength(4)
      }, { timeout: 1_000, interval: 5 })
    })

    expect(requestOffsets).toEqual([3, 2, 1, 0])
    expect(requestRevisions).toEqual([0, 1, 2, 3])
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(0)
  })

  test(
    'drops queued Backspace after synchronous input while its target is pending',
    async () => {
      const source = 'test'
      const initialState = applySelectedSourceRange(
        applyRenderedSvgPages(createInitialEditorState(source), [
          {
            pageIndex: 0,
            pageSize: { width: 100, height: 100 },
            svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
          }
        ]),
        sourceRange(source.length)
      )
      const stateRef = { current: initialState }
      runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
      const sourceCommands = new DocumentSourceCommands({
        repository: () => runtime!.repository,
        getState: () => stateRef.current,
        setState(update) {
          stateRef.current = update(stateRef.current)
        }
      })
      let finishPendingRequest: (() => void) | null = null
      const requestOffsets: number[] = []
      const documentTargetForSourceOffset = vi.fn(async (request) => {
        requestOffsets.push(request.offset)
        await new Promise<void>((resolve) => {
          finishPendingRequest = resolve
        })
        return {
          kind: 'text' as const,
          range: sourceRange(request.offset)
        }
      })
      const validateWorkspace = vi.fn().mockResolvedValue({ valid: false })
      let controller: DocumentTargetResolutionController | null = null
      const container = document.createElement('div')
      root = createRoot(container)

      await act(async () => {
        root?.render(
          <DeletionControllerHarness
            stateRef={stateRef}
            sourceCommands={sourceCommands}
            documentIntelligence={{
              documentTargetForSourceOffset,
              labelAttachTargetForSourceOffset: vi.fn(),
              validateWorkspace,
              renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
            } as unknown as TylinaApi['documentIntelligence']}
            onController={(nextController) => {
              controller = nextController
            }}
          />
        )
      })

      const activeController = controller as DocumentTargetResolutionController | null
      if (!activeController) throw new Error('deletion controller did not render')
      activeController.resolveDocumentDeletion('backspace')
      activeController.resolveDocumentDeletion('backspace')
      await vi.waitFor(() => expect(documentTargetForSourceOffset).toHaveBeenCalledOnce())
      sourceCommands.insertText('x')

      await act(async () => {
        finishPendingRequest?.()
        await new Promise((resolve) => window.setTimeout(resolve, 20))
      })

      expect(requestOffsets).toEqual([3])
      expect(validateWorkspace).not.toHaveBeenCalled()
      expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('testx')
    }
  )

  test('runs dependent actions after a pending selection move settles', async () => {
    const source = 'test'
    const initialState = applySelectedSourceRange(
      applyRenderedSvgPages(createInitialEditorState(source), [
        {
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
        }
      ]),
      sourceRange(0)
    )
    const stateRef = { current: initialState }
    runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    let resolveTarget: (() => void) | null = null
    const documentTargetForSourceOffset = vi.fn(async (request) => {
      await new Promise<void>((resolve) => {
        resolveTarget = resolve
      })
      return { kind: 'text' as const, range: sourceRange(request.offset) }
    })
    let controller: DocumentTargetResolutionController | null = null
    const action = vi.fn()
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <DeletionControllerHarness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            documentTargetForSourceOffset,
            labelAttachTargetForSourceOffset: vi.fn(),
            prepareSourceEdit: vi.fn(),
            validateWorkspace: vi.fn(),
            renderedSelectionBoxesForSourceRange: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    const activeController = controller as DocumentTargetResolutionController | null
    if (!activeController) throw new Error('selection controller did not render')
    activeController.resolveDocumentSelectionMove('right')
    activeController.runAfterPendingDocumentCommands(() => {
      action(stateRef.current.selectedSourceRange)
    })
    await vi.waitFor(() => expect(documentTargetForSourceOffset).toHaveBeenCalledOnce())
    expect(activeController.hasPendingDocumentAction()).toBe(true)
    expect(action).not.toHaveBeenCalled()

    await act(async () => {
      resolveTarget?.()
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(action).toHaveBeenCalledWith(sourceRangeBetween(0, 1))
    expect(activeController.hasPendingDocumentAction()).toBe(false)
  })

  test.each(['missing', 'failed'] as const)(
    'cancels a dependent action when selection resolution is %s',
    async (outcome) => {
      const source = 'test'
      const initialState = applySelectedSourceRange(
        applyRenderedSvgPages(createInitialEditorState(source), [
          {
            pageIndex: 0,
            pageSize: { width: 100, height: 100 },
            svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
          }
        ]),
        sourceRange(0)
      )
      const stateRef = { current: initialState }
      runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
      const sourceCommands = new DocumentSourceCommands({
        repository: () => runtime!.repository,
        getState: () => stateRef.current,
        setState(update) {
          stateRef.current = update(stateRef.current)
        }
      })
      const documentTargetForSourceOffset = vi.fn(() =>
        outcome === 'missing'
          ? Promise.resolve(null)
          : Promise.reject(new Error('selection unavailable'))
      )
      let controller: DocumentTargetResolutionController | null = null
      const dependentAction = vi.fn()
      const container = document.createElement('div')
      root = createRoot(container)

      await act(async () => {
        root?.render(
          <DeletionControllerHarness
            stateRef={stateRef}
            sourceCommands={sourceCommands}
            documentIntelligence={{
              documentTargetForSourceOffset,
              labelAttachTargetForSourceOffset: vi.fn(),
              prepareSourceEdit: vi.fn(),
              validateWorkspace: vi.fn(),
              renderedSelectionBoxesForSourceRange: vi.fn()
            } as unknown as TylinaApi['documentIntelligence']}
            onController={(nextController) => {
              controller = nextController
            }}
          />
        )
      })

      const activeController = controller as DocumentTargetResolutionController | null
      if (!activeController) throw new Error('selection controller did not render')
      activeController.resolveDocumentSelectionMove('right')
      activeController.runAfterPendingDocumentCommands(dependentAction)

      await vi.waitFor(() => {
        expect(activeController.hasPendingDocumentAction()).toBe(false)
      })
      expect(dependentAction).not.toHaveBeenCalled()
      expect(stateRef.current.selectedSourceRange).toEqual(sourceRange(0))
    }
  )

  test('drops queued navigation after synchronous input invalidates its target request', async () => {
    const source = 'test'
    const initialState = applySelectedSourceRange(
      applyRenderedSvgPages(createInitialEditorState(source), [
        {
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
        }
      ]),
      sourceRange(0)
    )
    const stateRef = { current: initialState }
    runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    let resolveTarget: (() => void) | null = null
    const documentTargetForSourceOffset = vi.fn(async (request) => {
      await new Promise<void>((resolve) => {
        resolveTarget = resolve
      })
      return {
        kind: 'text' as const,
        range: sourceRange(request.offset)
      }
    })
    let controller: DocumentTargetResolutionController | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <DeletionControllerHarness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            documentTargetForSourceOffset,
            labelAttachTargetForSourceOffset: vi.fn(),
            prepareSourceEdit: vi.fn(),
            validateWorkspace: vi.fn(),
            renderedSelectionBoxesForSourceRange: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    const activeController = controller as DocumentTargetResolutionController | null
    if (!activeController) throw new Error('navigation controller did not render')
    const dependentAction = vi.fn()
    activeController.resolveDocumentTargetMove('right')
    activeController.resolveDocumentTargetMove('right')
    activeController.runAfterPendingDocumentCommands(dependentAction)
    await vi.waitFor(() => expect(documentTargetForSourceOffset).toHaveBeenCalledOnce())
    expect(activeController.hasPendingDocumentAction()).toBe(true)
    sourceCommands.insertText('x')

    await act(async () => {
      resolveTarget?.()
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledOnce()
    expect(dependentAction).not.toHaveBeenCalled()
    expect(activeController.hasPendingDocumentAction()).toBe(false)
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('xtest')
  })
})

function DeletionControllerHarness({
  stateRef,
  sourceCommands,
  documentIntelligence,
  onController
}: {
  stateRef: { current: EditorState }
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
  onController(controller: DocumentTargetResolutionController): void
}): null {
  onController(useDocumentTargetResolution({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState(update) {
      stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
    },
    sourceCommands,
    hasSourceLens: () => false,
    openSourceLensDraft: vi.fn()
  }))
  return null
}

function sourceRange(offset: number) {
  return sourceRangeBetween(offset, offset)
}

function sourceRangeBetween(start: number, end: number) {
  return {
    filePath: '/untitled/main.typ',
    start: { path: '/untitled/main.typ', offset: start, line: 0, column: start },
    end: { path: '/untitled/main.typ', offset: end, line: 0, column: end }
  }
}
