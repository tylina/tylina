// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyRenderedSvgPages,
  applySelectedSourceRange,
  createInitialEditorState,
  createInitialEditorStateFromWorkspace,
  toggleDocumentFileFocus,
  toggleDocumentFileInvisible,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import {
  useDocumentPageInteractions,
  type DocumentPageInteractions
} from '../../../src/renderer/src/document/page-interactions'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
})

describe('Document page interactions', () => {
  test('ignores pointer up bubbling from a document overlay without a page-owned pointer start', async () => {
    const state = renderState(createInitialEditorState('#rect[]'))
    const selectedRange = sourceRange(state, 0, 7)
    const stateRef = { current: applySelectedSourceRange(state, selectedRange) }
    const resolveSourceRangeForHit = vi.fn()
    const documentTargetForSourceOffset = vi.fn()
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForSourceOffset
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPageDragEnd({
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 },
        clientPoint: { x: 12, y: 16 },
        shiftKey: false
      })
      await Promise.resolve()
    })

    expect(resolveSourceRangeForHit).not.toHaveBeenCalled()
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(stateRef.current.selectedSourceRange).toEqual(selectedRange)
  })

  test('keeps the current feedback when a nearest source range has no semantic point target', async () => {
    const source = 'Alpha\nOmega'
    const state = renderState(createInitialEditorState(source))
    const nearestRange = sourceRange(state, 0, 0)
    const stateRef = { current: state }
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn().mockResolvedValue(nearestRange),
            documentTargetForSourceOffset: vi.fn().mockResolvedValue(null)
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 80, y: 80 }
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(stateRef.current.documentAnchor).toBeNull()
    expect(stateRef.current.selectedSourceRange).toBeNull()
  })

  test('restores the empty-document anchor after Backspace left only an internal range', async () => {
    const rendered = renderState(createInitialEditorState(''))
    const state = applySelectedSourceRange(rendered, sourceRange(rendered, 0, 0))
    const stateRef = { current: state }
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn().mockResolvedValue(null),
            documentTargetForSourceOffset: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 80, y: 80 }
      })
      await Promise.resolve()
    })

    expect(stateRef.current.documentAnchor?.selectedSourceRange.start.offset).toBe(0)
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(0)
  })

  test('resolves a click against the current render generation instead of a stale render closure', async () => {
    const firstRender = renderState(createInitialEditorState('alpha'))
    const currentRender = renderState(firstRender)
    const resolvedRange = {
      filePath: currentRender.workspace.mainFilePath,
      start: {
        path: currentRender.workspace.mainFilePath,
        offset: 0,
        line: 0,
        column: 0
      },
      end: {
        path: currentRender.workspace.mainFilePath,
        offset: 0,
        line: 0,
        column: 0
      }
    }
    const resolveSourceRangeForHit = vi.fn().mockResolvedValue(resolvedRange)
    const stateRef = { current: firstRender }
    let controller: DocumentPageInteractions | null = null
    let readRenderedPositionPreference = (): unknown => null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForSourceOffset: vi.fn().mockResolvedValue({
              kind: 'text',
              range: resolvedRange
            })
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
            readRenderedPositionPreference = () =>
              nextController.renderedPositionPreferenceRef.current
          }}
        />
      )
    })

    stateRef.current = currentRender
    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 }
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(resolveSourceRangeForHit).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'nearest',
        workspace: expect.objectContaining({
          renderGeneration: currentRender.workspace.renderGeneration
        })
      })
    )
    expect(stateRef.current.selectedSourceRange).toEqual(resolvedRange)
    expect(readRenderedPositionPreference()).toEqual({
      workspaceRootPath: currentRender.workspace.rootPath,
      filePath: resolvedRange.filePath,
      offset: 0,
      pageIndex: 0,
      pagePoint: { x: 12, y: 16 },
      renderGeneration: currentRender.workspace.renderGeneration,
      sourceRevision: currentRender.workspace.sourceRevision
    })
  })

  test('keeps double-click range resolution in exact-hit mode', async () => {
    const state = renderState(createInitialEditorState('alpha beta'))
    const resolvedRange = sourceRange(state, 2, 2)
    const resolveSourceRangeForHit = vi.fn().mockResolvedValue(resolvedRange)
    const stateRef = { current: state }
    let controller: DocumentPageInteractions | null = null
    let readRenderedPositionPreference = (): unknown => null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForSourceOffset: createTextSelectionTargetResolver(state)
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
            readRenderedPositionPreference = () =>
              nextController.renderedPositionPreferenceRef.current
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPageDoubleClick({
        pageIndex: 1,
        pagePoint: { x: 12, y: 16 }
      })
      await Promise.resolve()
    })

    expect(resolveSourceRangeForHit).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'exact'
      })
    )
    expect(resolveSourceRangeForHit.mock.calls[0]?.[0]).not.toHaveProperty(
      'allowedFilePaths'
    )
    expect(readRenderedPositionPreference()).toEqual({
      workspaceRootPath: state.workspace.rootPath,
      filePath: resolvedRange.filePath,
      offset: resolvedRange.start.offset,
      pageIndex: 1,
      pagePoint: { x: 12, y: 16 },
      renderGeneration: state.workspace.renderGeneration,
      sourceRevision: state.workspace.sourceRevision
    })
  })

  test('resolves a modified click as a compiled link target without moving the caret', async () => {
    const state = renderState(createInitialEditorState('Editable link label'))
    const selectedRange = sourceRange(state, 4, 4)
    const stateRef = { current: applySelectedSourceRange(state, selectedRange) }
    const documentLinkTargetForHit = vi.fn().mockResolvedValue({
      kind: 'url',
      url: 'https://example.com/docs'
    })
    const controllerRef: { current: DocumentPageInteractions | null } = { current: null }
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn(),
            documentLinkTargetForHit,
            documentTargetForSourceOffset: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controllerRef.current = nextController
          }}
        />
      )
    })

    const target = await controllerRef.current?.handlePreviewPageFollowLink({
      pageIndex: 0,
      pagePoint: { x: 12, y: 16 }
    })

    expect(target).toEqual({ kind: 'url', url: 'https://example.com/docs' })
    expect(documentLinkTargetForHit).toHaveBeenCalledWith({
      workspace: state.workspace,
      hit: expect.objectContaining({
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 },
        renderGeneration: state.workspace.renderGeneration,
        sourceRevision: state.workspace.sourceRevision
      })
    })
    expect(stateRef.current.selectedSourceRange).toEqual(selectedRange)
  })

  test('starts a source-backed drag selection from Document blank space', async () => {
    const state = renderState(createInitialEditorState('Alpha Omega'))
    const anchorRange = sourceRange(state, 0, 0)
    const focusRange = sourceRange(state, 5, 5)
    const resolveSourceRangeForHit = vi.fn().mockImplementation((request) => {
      if (request.mode !== 'nearest') return Promise.resolve(null)
      return Promise.resolve(request.hit.pagePoint.x < 50 ? anchorRange : focusRange)
    })
    const stateRef = { current: state }
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForSourceOffset: createTextSelectionTargetResolver(state)
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPageDragStart({
        pageIndex: 0,
        pagePoint: { x: 10, y: 70 },
        clientPoint: { x: 10, y: 70 },
        shiftKey: false
      })
      controller?.handlePreviewPageDragMove({
        pageIndex: 0,
        pagePoint: { x: 90, y: 20 },
        clientPoint: { x: 90, y: 20 },
        shiftKey: false
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(resolveSourceRangeForHit).toHaveBeenCalledTimes(2)
    expect(resolveSourceRangeForHit).toHaveBeenNthCalledWith(1, expect.objectContaining({
      mode: 'nearest',
      allowedFilePaths: [state.workspace.mainFilePath]
    }))
    expect(resolveSourceRangeForHit).toHaveBeenNthCalledWith(2, expect.objectContaining({
      mode: 'nearest',
      allowedFilePaths: [state.workspace.mainFilePath]
    }))
    expect(stateRef.current.selectedSourceRange).toEqual(sourceRange(state, 0, 5))
    expect(stateRef.current.documentSelectionAnchorOffset).toBe(0)
    expect(stateRef.current.documentSelectionFocusOffset).toBe(5)
  })

  test('coalesces rapid drag moves and reuses the resolved anchor', async () => {
    const state = renderState(createInitialEditorState('Alpha Omega Delta'))
    const pendingRanges = new Map<number, ReturnType<typeof createDeferredSourceRange>>()
    const resolveSourceRangeForHit = vi.fn().mockImplementation((request) => {
      const x = request.hit.pagePoint.x
      const deferred = createDeferredSourceRange()
      pendingRanges.set(x, deferred)
      return deferred.promise
    })
    const stateRef = { current: state }
    const controllerRef: { current: DocumentPageInteractions | null } = { current: null }
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForSourceOffset: createTextSelectionTargetResolver(state)
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controllerRef.current = nextController
          }}
        />
      )
    })

    await act(async () => {
      controllerRef.current?.handlePreviewPageDragStart(dragPoint(10))
      controllerRef.current?.handlePreviewPageDragMove(dragPoint(30))
      controllerRef.current?.handlePreviewPageDragMove(dragPoint(50))
      controllerRef.current?.handlePreviewPageDragMove(dragPoint(70))
    })

    expect(resolveSourceRangeForHit).toHaveBeenCalledTimes(2)

    await act(async () => {
      pendingRanges.get(10)?.resolve(sourceRange(state, 0, 0))
      pendingRanges.get(30)?.resolve(sourceRange(state, 3, 3))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(resolveSourceRangeForHit).toHaveBeenCalledTimes(3)
    expect(resolveSourceRangeForHit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        hit: expect.objectContaining({
          pagePoint: { x: 70, y: 20 }
        })
      })
    )

    await act(async () => {
      pendingRanges.get(70)?.resolve(sourceRange(state, 7, 7))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(stateRef.current.selectedSourceRange).toEqual(sourceRange(state, 0, 7))
    expect(stateRef.current.documentSelectionAnchorOffset).toBe(0)
    expect(stateRef.current.documentSelectionFocusOffset).toBe(7)

    let finalResolution: Promise<void> | undefined
    await act(async () => {
      finalResolution = controllerRef.current?.handlePreviewPageDragEnd(dragPoint(90))
      await Promise.resolve()
    })

    expect(resolveSourceRangeForHit).toHaveBeenCalledTimes(4)

    await act(async () => {
      pendingRanges.get(90)?.resolve(sourceRange(state, 9, 9))
      await finalResolution
    })

    expect(stateRef.current.selectedSourceRange).toEqual(sourceRange(state, 0, 9))
    expect(controllerRef.current?.isDocumentDragSelectionActive).toBe(false)
  })

  test('reuses the last resolved drag hit when pointerup keeps the same point', async () => {
    const state = renderState(createInitialEditorState('Alpha Omega'))
    const resolveSourceRangeForHit = vi.fn()
      .mockResolvedValueOnce(sourceRange(state, 0, 0))
      .mockResolvedValueOnce(sourceRange(state, 5, 5))
    const stateRef = { current: state }
    const controllerRef: { current: DocumentPageInteractions | null } = { current: null }
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForSourceOffset: createTextSelectionTargetResolver(state)
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controllerRef.current = nextController
          }}
        />
      )
    })

    await act(async () => {
      controllerRef.current?.handlePreviewPageDragStart(dragPoint(10))
      controllerRef.current?.handlePreviewPageDragMove(dragPoint(30))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(resolveSourceRangeForHit).toHaveBeenCalledTimes(2)

    await act(async () => {
      await controllerRef.current?.handlePreviewPageDragEnd(dragPoint(30))
    })

    expect(resolveSourceRangeForHit).toHaveBeenCalledTimes(2)
    expect(stateRef.current.selectedSourceRange).toEqual(sourceRange(state, 0, 5))
  })

  test('exposes only the active drag window for deferring semantic inspection', async () => {
    const state = renderState(createInitialEditorState('Alpha Omega'))
    const stateRef = { current: state }
    const pendingRange = new Promise<never>(() => undefined)
    const controllerRef: { current: DocumentPageInteractions | null } = { current: null }
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn(() => pendingRange),
            documentTargetForSourceOffset: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controllerRef.current = nextController
          }}
        />
      )
    })

    await act(async () => {
      controllerRef.current?.handlePreviewPageDragStart({
        pageIndex: 0,
        pagePoint: { x: 10, y: 20 },
        clientPoint: { x: 10, y: 20 },
        shiftKey: false
      })
      controllerRef.current?.handlePreviewPageDragMove({
        pageIndex: 0,
        pagePoint: { x: 80, y: 20 },
        clientPoint: { x: 80, y: 20 },
        shiftKey: false
      })
    })

    expect(controllerRef.current?.isDocumentDragSelectionActive).toBe(true)

    await act(async () => {
      controllerRef.current?.handlePreviewPageDragCancel()
    })

    expect(controllerRef.current?.isDocumentDragSelectionActive).toBe(false)
  })

  test('uses the provider point target to select a complete visual structure', async () => {
    const state = renderState(createInitialEditorState('#sym.AA '))
    const pointRange = sourceRange(state, 4, 4)
    const structureRange = sourceRange(state, 0, 7)
    const stateRef = { current: state }
    let controller: DocumentPageInteractions | null = null
    let readRenderedPositionPreference = (): unknown => null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn().mockResolvedValue(pointRange),
            documentTargetForSourceOffset: vi.fn().mockResolvedValue({
              kind: 'visibleStructure',
              range: structureRange
            })
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
            readRenderedPositionPreference = () =>
              nextController.renderedPositionPreferenceRef.current
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 }
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(stateRef.current.selectedSourceRange).toEqual(structureRange)
    expect(stateRef.current.documentStructureSelectionReturnTarget).toBeNull()
    expect(stateRef.current.documentInvisibleSourceTarget).toBeNull()
    expect(stateRef.current.documentProviderCoarseTarget).toBeNull()
    expect(readRenderedPositionPreference()).toEqual({
      workspaceRootPath: state.workspace.rootPath,
      filePath: pointRange.filePath,
      offset: pointRange.start.offset,
      pageIndex: 0,
      pagePoint: { x: 12, y: 16 },
      renderGeneration: state.workspace.renderGeneration,
      sourceRevision: state.workspace.sourceRevision
    })
  })

  test('keeps provider-confirmed raw content as a direct text caret', async () => {
    const state = renderState(createInitialEditorState('`raw`'))
    const textRange = sourceRange(state, 2, 2)
    const stateRef = { current: state }
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn().mockResolvedValue(textRange),
            documentTargetForSourceOffset: vi.fn().mockResolvedValue({
              kind: 'text',
              range: textRange
            })
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 }
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(stateRef.current.selectedSourceRange).toEqual(textRange)
    expect(stateRef.current.documentProviderCoarseTarget).toBeNull()
  })

  test('keeps entry-scoped Document clicks in the opened file when output maps to a dependency', async () => {
    const mainFilePath = '/project/demo.typ'
    const dependencyFilePath = '/project/template.typ'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      files: {
        [mainFilePath]: '#import "template.typ": imported\n#imported\n',
        [dependencyFilePath]: '#let imported = [Imported]\n'
      }
    })
    const rendered = renderState(createInitialEditorStateFromWorkspace(workspace, 'entry'))
    const mainRange = fileRange(mainFilePath, 0, 0)
    const state = applySelectedSourceRange(rendered, mainRange)
    const dependencyRange = fileRange(dependencyFilePath, 22, 22)
    const documentTargetForSourceOffset = vi.fn()
    const stateRef = { current: state }
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn().mockResolvedValue(dependencyRange),
            documentTargetForSourceOffset
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 }
      })
      await Promise.resolve()
    })

    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(stateRef.current.activeSourceFilePath).toBe(mainFilePath)
    expect(stateRef.current.selectedSourceRange).toEqual(mainRange)
  })

  test('allows workspace-scoped Document clicks to navigate to a managed dependency', async () => {
    const mainFilePath = '/project/demo.typ'
    const dependencyFilePath = '/project/dependency.typ'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      files: {
        [mainFilePath]: '#import "dependency.typ": imported\n#imported\n',
        [dependencyFilePath]: '#let imported = [Imported]\n'
      }
    })
    const state = renderState(createInitialEditorStateFromWorkspace(workspace, 'workspace'))
    const dependencyRange = fileRange(dependencyFilePath, 22, 22)
    const stateRef = { current: state }
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn().mockResolvedValue(dependencyRange),
            documentTargetForSourceOffset: vi.fn().mockResolvedValue({
              kind: 'text',
              range: dependencyRange
            })
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 }
      })
      await Promise.resolve()
    })

    expect(stateRef.current.activeSourceFilePath).toBe(dependencyFilePath)
    expect(stateRef.current.selectedSourceRange).toEqual(dependencyRange)
  })

  test('keeps workspace-scoped Document clicks out of default Invisible files', async () => {
    const mainFilePath = '/project/main.typ'
    const templateFilePath = '/project/template.typ'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      files: {
        [mainFilePath]: '#import "template.typ": background\n#background',
        [templateFilePath]: '#let background = [Background]'
      }
    })
    const rendered = renderState(createInitialEditorStateFromWorkspace(workspace, 'workspace'))
    const mainRange = fileRange(mainFilePath, 0, 0)
    const stateRef = { current: applySelectedSourceRange(rendered, mainRange) }
    const documentTargetForSourceOffset = vi.fn()
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn().mockResolvedValue(
              fileRange(templateFilePath, 4, 4)
            ),
            documentTargetForSourceOffset
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 }
      })
      await Promise.resolve()
    })

    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(stateRef.current.activeSourceFilePath).toBe(mainFilePath)
    expect(stateRef.current.selectedSourceRange).toEqual(mainRange)
  })

  test('asks nearest blank-space mapping to skip Invisible files and use the Focus file', async () => {
    const mainFilePath = '/project/main.typ'
    const templateFilePath = '/project/template.typ'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      files: {
        [mainFilePath]: 'Main',
        [templateFilePath]: 'Template'
      }
    })
    const state = renderState(toggleDocumentFileFocus(
      createInitialEditorStateFromWorkspace(workspace, 'workspace'),
      mainFilePath
    ))
    const mainRange = fileRange(mainFilePath, 2, 2)
    const resolveSourceRangeForHit = vi.fn().mockImplementation((request) =>
      request.mode === 'nearest' && request.allowedFilePaths?.includes(mainFilePath)
        ? Promise.resolve(mainRange)
        : Promise.resolve(fileRange(templateFilePath, 2, 2))
    )
    const stateRef = { current: state }
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForSourceOffset: vi.fn().mockResolvedValue({
              kind: 'text',
              range: mainRange
            })
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 12, y: 80 }
      })
      await Promise.resolve()
    })

    expect(resolveSourceRangeForHit).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'nearest',
      allowedFilePaths: [mainFilePath]
    }))
    expect(stateRef.current.activeSourceFilePath).toBe(mainFilePath)
    expect(stateRef.current.selectedSourceRange).toEqual(mainRange)
  })

  test('lets an explicit visible override and Focus policy control cross-file clicks', async () => {
    const mainFilePath = '/project/main.typ'
    const templateFilePath = '/project/template.typ'
    const chapterFilePath = '/project/chapter.typ'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      files: {
        [mainFilePath]: 'Main',
        [templateFilePath]: 'Template',
        [chapterFilePath]: 'Chapter'
      }
    })
    const visibleTemplate = toggleDocumentFileInvisible(
      createInitialEditorStateFromWorkspace(workspace, 'workspace'),
      templateFilePath
    )
    const focusedTemplate = renderState(toggleDocumentFileFocus(
      visibleTemplate,
      templateFilePath
    ))
    const templateRange = fileRange(templateFilePath, 2, 2)
    const stateRef = { current: focusedTemplate }
    const resolveSourceRangeForHit = vi.fn()
      .mockResolvedValueOnce(fileRange(chapterFilePath, 2, 2))
      .mockResolvedValueOnce(templateRange)
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForSourceOffset: vi.fn().mockResolvedValue({
              kind: 'text',
              range: templateRange
            })
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    await act(async () => {
      controller?.handlePreviewPagePoint({ pageIndex: 0, pagePoint: { x: 12, y: 16 } })
      await Promise.resolve()
    })
    expect(stateRef.current.activeSourceFilePath).toBe(mainFilePath)

    await act(async () => {
      controller?.handlePreviewPagePoint({ pageIndex: 0, pagePoint: { x: 20, y: 16 } })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    expect(stateRef.current.activeSourceFilePath).toBe(templateFilePath)
    expect(stateRef.current.selectedSourceRange).toEqual(templateRange)
  })
})

function PageInteractionHarness({
  stateRef,
  documentIntelligence,
  onController
}: {
  stateRef: { current: EditorState }
  documentIntelligence: TylinaApi['documentIntelligence']
  onController(controller: DocumentPageInteractions): void
}): null {
  const sourceLensDraftRef = useRef(null)
  const controller = useDocumentPageInteractions({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState(update) {
      stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
    },
    sourceLensDraftRef
  })
  onController(controller)
  return null
}

function renderState(state: EditorState): EditorState {
  return applyRenderedSvgPages(state, [
    {
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
    },
    {
      pageIndex: 1,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
    }
  ])
}

function sourceRange(state: EditorState, start: number, end: number) {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}

function fileRange(filePath: string, start: number, end: number) {
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}

function dragPoint(x: number) {
  return {
    pageIndex: 0,
    pagePoint: { x, y: 20 },
    clientPoint: { x, y: 20 },
    shiftKey: false
  }
}

function createDeferredSourceRange() {
  let resolve!: (range: ReturnType<typeof sourceRange> | null) => void
  const promise = new Promise<ReturnType<typeof sourceRange> | null>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function createTextSelectionTargetResolver(state: EditorState) {
  return vi.fn().mockImplementation((request) => Promise.resolve({
    kind: 'text',
    range: sourceRange(state, request.offset, request.offset)
  }))
}
