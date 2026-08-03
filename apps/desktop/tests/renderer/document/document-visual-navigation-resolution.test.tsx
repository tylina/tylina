// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SourceRange } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyDocumentInlineMarkupTargetProjection,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import type { DocumentSourceCommands } from '../../../src/renderer/src/editor/source-repository/document-source-commands'
import {
  createDocumentVisualNavigationRequest,
  resolveDocumentVisualNavigationResult
} from '../../../src/renderer/src/document/document-visual-navigation'
import {
  useDocumentTargetResolution,
  type DocumentTargetResolutionController
} from '../../../src/renderer/src/document/use-document-target-resolution'
import type { DocumentRenderedPositionPreference } from '../../../src/renderer/src/document/use-rendered-source-feedback'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => {
    root?.unmount()
    container?.remove()
  })
  root = null
  container = null
})

describe('Document visual-line navigation resolution', () => {
  test('falls back to source navigation past a rejected page-changing anchor', () => {
    const source = 'First\n\nSecond'
    const state = renderedCaretState(source, 'First'.length, {
      pageIndex: 0,
      x: 40,
      y: 20,
      height: 10,
      kind: 'text'
    })
    const recoveredState: EditorState = {
      ...state,
      documentAnchorPageCountRecovery: {
        direction: 'down',
        skippedRange: sourceRange(state, 'First\n'.length),
        stableRange: sourceRange(state, 'First'.length)
      }
    }

    expect(
      createDocumentVisualNavigationRequest(recoveredState, 'down', null)
    ).toBeNull()
    expect(
      createDocumentVisualNavigationRequest(recoveredState, 'up', null)
    ).not.toBeNull()
  })

  test('re-queries the destination marker projection before committing a vertical caret', async () => {
    const source = '*strong*\nnext'
    const state = renderedCaretState(source, 9, {
      pageIndex: 0,
      x: 54,
      y: 42,
      height: 10,
      kind: 'text'
    })
    const canonicalMarkup = {
      kind: 'strong' as const,
      markerProjection: 'escapedMarkup' as const,
      range: sourceRangeBetween(state, 0, 8),
      openingMarkerRange: sourceRangeBetween(state, 0, 1),
      contentRange: sourceRangeBetween(state, 1, 7),
      closingMarkerRange: sourceRangeBetween(state, 7, 8)
    }
    const preference: DocumentRenderedPositionPreference = {
      workspaceRootPath: state.workspace.rootPath,
      filePath: state.workspace.mainFilePath,
      offset: 9,
      pageIndex: 0,
      pagePoint: { x: 54, y: 37 },
      renderGeneration: state.workspace.renderGeneration,
      sourceRevision: state.workspace.sourceRevision + 1,
      verticalNavigation: {
        origin: { pageIndex: 0, x: 54, y: 42, height: 10 },
        preferredX: 50
      }
    }
    const visualRequest = createDocumentVisualNavigationRequest(
      state,
      'up',
      preference
    )!
    const projectedSource = '\\**strong*\\*\nnext'
    const projectedMarkup = {
      kind: 'strong' as const,
      markerProjection: 'escapedMarkup' as const,
      range: sourceRangeBetween(state, 2, 10),
      openingMarkerRange: sourceRangeBetween(state, 2, 3),
      contentRange: sourceRangeBetween(state, 3, 9),
      closingMarkerRange: sourceRangeBetween(state, 9, 10)
    }
    const query = vi.fn()
      .mockResolvedValueOnce({
        target: {
          kind: 'text',
          range: sourceRange(state, 4),
          inlineMarkups: [canonicalMarkup]
        },
        position: { pageIndex: 0, x: 58, y: 24, height: 10, kind: 'text' },
        preferredX: 54
      })
      .mockResolvedValueOnce({
        target: {
          kind: 'text',
          range: sourceRange(state, 6),
          inlineMarkups: [projectedMarkup]
        },
        position: { pageIndex: 0, x: 50, y: 24, height: 10, kind: 'text' },
        preferredX: 50
      })

    const resolved = await resolveDocumentVisualNavigationResult({
      state,
      visualRequest,
      direction: 'up',
      preference,
      granularity: 'character',
      extendSelection: false,
      query
    })

    expect(query).toHaveBeenCalledTimes(2)
    expect(query.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        offset: 9,
        preferredX: 54,
        workspace: expect.objectContaining({
          files: expect.objectContaining({
            [state.workspace.mainFilePath]: expect.objectContaining({
              contents: source
            })
          })
        })
      })
    )
    expect(query.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        offset: 13,
        origin: { pageIndex: 0, x: 54, y: 42, height: 10 },
        preferredX: 50,
        workspace: expect.objectContaining({
          files: expect.objectContaining({
            [state.workspace.mainFilePath]: expect.objectContaining({
              contents: projectedSource
            })
          })
        })
      })
    )
    expect(resolved?.result.target.range).toEqual(sourceRange(state, 4))
    expect(resolved?.workspace.sourceRevision).toBe(
      state.workspace.sourceRevision + 1
    )
  })

  test('keeps code-mode raw navigation on the canonical compiled source', async () => {
    const source = '#let f(value) = value\n#f(`read()`)'
    const rawStart = source.indexOf('`')
    const contentStart = rawStart + 1
    const state = renderedCaretState(source, 8, {
      pageIndex: 0,
      x: 48,
      y: 20,
      height: 10,
      kind: 'text'
    })
    const visualRequest = createDocumentVisualNavigationRequest(
      state,
      'down',
      null
    )!
    const targetRange = sourceRange(state, contentStart + 2)
    const codeRawMarkup = {
      kind: 'raw' as const,
      range: sourceRangeBetween(state, rawStart, rawStart + 8),
      openingMarkerRange: sourceRangeBetween(state, rawStart, contentStart),
      contentRange: sourceRangeBetween(state, contentStart, rawStart + 7),
      closingMarkerRange: sourceRangeBetween(state, rawStart + 7, rawStart + 8)
    }
    const query = vi.fn().mockResolvedValue({
      target: {
        kind: 'text',
        range: targetRange,
        inlineMarkups: [codeRawMarkup]
      },
      position: { pageIndex: 0, x: 48, y: 36, height: 10, kind: 'text' },
      preferredX: 48
    })

    const resolved = await resolveDocumentVisualNavigationResult({
      state,
      visualRequest,
      direction: 'down',
      preference: null,
      granularity: 'character',
      extendSelection: false,
      query
    })

    expect(query).toHaveBeenCalledOnce()
    expect(resolved?.result.target.range).toEqual(targetRange)
    expect(resolved?.workspace.files[state.workspace.mainFilePath]?.contents)
      .toBe(source)
    expect(resolved?.workspace.sourceRevision).toBe(state.workspace.sourceRevision)
    expect(
      applyDocumentInlineMarkupTargetProjection(state, resolved!.result.target)
        .documentInlineMarkupProjection
    ).toBeNull()
  })

  test('navigates projected layout but commits the returned canonical source caret', async () => {
    const source = '*strong*\nnext'
    const canonicalState = renderedCaretState(source, 4, {
      pageIndex: 0,
      x: 54,
      y: 24,
      height: 10,
      kind: 'text'
    })
    const inlineMarkup = {
      kind: 'strong' as const,
      markerProjection: 'escapedMarkup' as const,
      range: sourceRangeBetween(canonicalState, 0, 8),
      openingMarkerRange: sourceRangeBetween(canonicalState, 0, 1),
      contentRange: sourceRangeBetween(canonicalState, 1, 7),
      closingMarkerRange: sourceRangeBetween(canonicalState, 7, 8)
    }
    const state = applyRenderedSvgPages(
      applyDocumentInlineMarkupTargetProjection(canonicalState, {
        kind: 'text',
        range: sourceRange(canonicalState, 4),
        inlineMarkups: [inlineMarkup]
      }),
      canonicalState.preview.svgPages
    )
    const projectedTargetRange = sourceRange(state, 13)
    const documentTargetForVisualNavigation = vi.fn().mockResolvedValue({
      target: { kind: 'text', range: projectedTargetRange },
      position: { pageIndex: 0, x: 54, y: 42, height: 10, kind: 'text' },
      preferredX: 54
    })
    const harness = await renderController({
      state,
      documentTargetForVisualNavigation,
      documentTargetForSourceOffset: vi.fn()
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetForVisualNavigation).toHaveBeenCalledWith(
      expect.objectContaining({
        offset: 6,
        workspace: expect.objectContaining({
          files: expect.objectContaining({
            [state.workspace.mainFilePath]: expect.objectContaining({
              contents: '\\**strong*\\*\nnext'
            })
          })
        }),
        origin: { pageIndex: 0, x: 54, y: 24, height: 10 }
      })
    )
    expect(harness.getState().selectedSourceRange).toMatchObject({
      filePath: state.workspace.mainFilePath,
      start: { offset: 9, line: 1, column: 0 },
      end: { offset: 9, line: 1, column: 0 }
    })
  })

  test('moves from rendered geometry without probing an adjacent source line', async () => {
    const state = renderedCaretState('Alpha bravo charlie', 6, {
      pageIndex: 0,
      x: 72,
      y: 40,
      height: 12,
      kind: 'text'
    })
    const targetRange = sourceRange(state, 12)
    const documentTargetForVisualNavigation = vi.fn().mockResolvedValue({
      target: { kind: 'text', range: targetRange },
      position: { pageIndex: 0, x: 72, y: 56, height: 12, kind: 'text' },
      preferredX: 72
    })
    const documentTargetForSourceOffset = vi.fn()
    const harness = await renderController({
      state,
      documentTargetForVisualNavigation,
      documentTargetForSourceOffset
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetForVisualNavigation).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        rootPath: state.workspace.rootPath,
        sourceRevision: state.workspace.sourceRevision,
        renderGeneration: state.workspace.renderGeneration
      }),
      filePath: state.workspace.mainFilePath,
      offset: 6,
      direction: 'down',
      granularity: 'character',
      origin: { pageIndex: 0, x: 72, y: 40, height: 12 },
      preferredX: 72,
      allowedFilePaths: [state.workspace.mainFilePath],
      context: {
        selectedStartOffset: 6,
        selectedEndOffset: 6,
        originStartOffset: 6,
        originEndOffset: 6,
        direction: 'down'
      }
    })
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(harness.getState().selectedSourceRange).toEqual(targetRange)
  })

  test('uses the returned position and stable preferred x for a queued second move', async () => {
    const state = renderedCaretState('One two three four', 2, {
      pageIndex: 0,
      x: 88,
      y: 24,
      height: 10,
      kind: 'text'
    })
    const firstRange = sourceRange(state, 7)
    const secondRange = sourceRange(state, 13)
    const documentTargetForVisualNavigation = vi.fn()
      .mockResolvedValueOnce({
        target: { kind: 'text', range: firstRange },
        position: { pageIndex: 0, x: 88, y: 40, height: 14, kind: 'text' },
        preferredX: 88
      })
      .mockResolvedValueOnce({
        target: { kind: 'text', range: secondRange },
        position: { pageIndex: 0, x: 88, y: 60, height: 9, kind: 'text' },
        preferredX: 88
      })
    const harness = await renderController({
      state,
      documentTargetForVisualNavigation,
      documentTargetForSourceOffset: vi.fn()
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetForVisualNavigation).toHaveBeenCalledTimes(2)
    expect(documentTargetForVisualNavigation.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        offset: firstRange.start.offset,
        origin: { pageIndex: 0, x: 88, y: 40, height: 14 },
        preferredX: 88
      })
    )
    expect(harness.getState().selectedSourceRange).toEqual(secondRange)
    expect(harness.getPreference()).toEqual(expect.objectContaining({
      filePath: secondRange.filePath,
      offset: secondRange.start.offset,
      verticalNavigation: {
        origin: { pageIndex: 0, x: 88, y: 60, height: 9 },
        preferredX: 88
      }
    }))
  })

  test('queries the exact workspace while the visible preview is still stale', async () => {
    const rendered = renderedCaretState('Alpha bravo', 4, {
      pageIndex: 0,
      x: 44,
      y: 24,
      height: 10,
      kind: 'text'
    })
    const state: EditorState = {
      ...rendered,
      compileStatus: 'compiling',
      workspace: {
        ...rendered.workspace,
        sourceRevision: rendered.workspace.sourceRevision + 1
      }
    }
    const targetRange = sourceRange(state, 9)
    const documentTargetForVisualNavigation = vi.fn().mockResolvedValue({
      target: { kind: 'text', range: targetRange },
      position: { pageIndex: 0, x: 44, y: 40, height: 10, kind: 'text' },
      preferredX: 44
    })
    const harness = await renderController({
      state,
      documentTargetForVisualNavigation,
      documentTargetForSourceOffset: vi.fn()
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetForVisualNavigation).toHaveBeenCalledWith(
      expect.objectContaining({
        workspace: expect.objectContaining({
          sourceRevision: state.workspace.sourceRevision
        }),
        offset: 4,
        direction: 'down',
        granularity: 'character'
      })
    )
    expect(documentTargetForVisualNavigation.mock.calls[0]?.[0]).not.toHaveProperty(
      'origin'
    )
    expect(documentTargetForVisualNavigation.mock.calls[0]?.[0]).not.toHaveProperty(
      'preferredX'
    )
    expect(harness.getState().selectedSourceRange).toEqual(targetRange)
  })

  test('resolves visual-line boundaries through rendered geometry', async () => {
    const state = renderedCaretState('Alpha bravo charlie', 8, {
      pageIndex: 0,
      x: 76,
      y: 40,
      height: 12,
      kind: 'text'
    })
    const targetRange = sourceRange(state, 0)
    const documentTargetForVisualNavigation = vi.fn().mockResolvedValue({
      target: { kind: 'text', range: targetRange },
      position: { pageIndex: 0, x: 20, y: 40, height: 12, kind: 'text' },
      preferredX: 20
    })
    const documentTargetForSourceOffset = vi.fn()
    const harness = await renderController({
      state,
      documentTargetForVisualNavigation,
      documentTargetForSourceOffset
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('left', 'visualLine')
      await settleCommands()
    })

    expect(documentTargetForVisualNavigation).toHaveBeenCalledWith(
      expect.objectContaining({
        offset: 8,
        direction: 'left',
        granularity: 'visualLine',
        origin: { pageIndex: 0, x: 76, y: 40, height: 12 }
      })
    )
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(harness.getState().selectedSourceRange).toEqual(targetRange)
  })

  test('extends Shift+Down selection through visual lines with a stable rendered column', async () => {
    const state = renderedCaretState('Alpha bravo charlie delta', 2, {
      pageIndex: 0,
      x: 48,
      y: 24,
      height: 10,
      kind: 'text'
    })
    const firstRange = sourceRange(state, 10)
    const secondRange = sourceRange(state, 18)
    const documentTargetForVisualNavigation = vi.fn()
      .mockResolvedValueOnce({
        target: { kind: 'text', range: firstRange },
        position: { pageIndex: 0, x: 48, y: 40, height: 10, kind: 'text' },
        preferredX: 48
      })
      .mockResolvedValueOnce({
        target: { kind: 'text', range: secondRange },
        position: { pageIndex: 0, x: 48, y: 56, height: 10, kind: 'text' },
        preferredX: 48
      })
    const harness = await renderController({
      state,
      documentTargetForVisualNavigation,
      documentTargetForSourceOffset: vi.fn()
    })

    await act(async () => {
      harness.controller.resolveDocumentSelectionMove('down')
      harness.controller.resolveDocumentSelectionMove('down')
      await settleCommands()
    })

    expect(documentTargetForVisualNavigation).toHaveBeenCalledTimes(2)
    expect(documentTargetForVisualNavigation.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        offset: 2,
        direction: 'down',
        granularity: 'character',
        context: {
          selectedStartOffset: 2,
          selectedEndOffset: 2,
          originStartOffset: 2,
          originEndOffset: 2,
          direction: 'down',
          intent: 'select'
        }
      })
    )
    expect(documentTargetForVisualNavigation.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        offset: 10,
        origin: { pageIndex: 0, x: 48, y: 40, height: 10 },
        preferredX: 48,
        context: expect.objectContaining({
          selectedStartOffset: 2,
          selectedEndOffset: 10,
          originStartOffset: 10,
          originEndOffset: 10,
          intent: 'select'
        })
      })
    )
    expect(harness.getState().selectedSourceRange).toEqual(
      sourceRangeBetween(state, 2, 18)
    )
    expect(harness.getState().documentSelectionAnchorOffset).toBe(2)
    expect(harness.getState().documentSelectionFocusOffset).toBe(18)
  })

  test('does not apply a visual target after the selected range changes', async () => {
    const state = renderedCaretState('Alpha beta gamma', 2, {
      pageIndex: 0,
      x: 40,
      y: 20,
      height: 10,
      kind: 'text'
    })
    let resolveTarget!: (value: unknown) => void
    const pendingTarget = new Promise((resolve) => {
      resolveTarget = resolve
    })
    const harness = await renderController({
      state,
      documentTargetForVisualNavigation: vi.fn(() => pendingTarget),
      documentTargetForSourceOffset: vi.fn()
    })
    const replacementRange = sourceRange(state, 4)

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await Promise.resolve()
    })
    await act(async () => {
      harness.updateState((current) => applySelectedSourceRange(current, replacementRange))
    })
    await act(async () => {
      resolveTarget({
        target: { kind: 'text', range: sourceRange(state, 12) },
        position: { pageIndex: 0, x: 40, y: 36, height: 10, kind: 'text' },
        preferredX: 40
      })
      await settleCommands()
    })

    expect(harness.getState().selectedSourceRange).toEqual(replacementRange)
    expect(harness.getPreference()).toBeNull()
  })

  test('falls back to semantic target navigation when the visual provider declines', async () => {
    const state = renderedCaretState('Alpha\nBeta', 2, {
      pageIndex: 0,
      x: 40,
      y: 20,
      height: 10,
      kind: 'text'
    })
    const targetRange = sourceRangeBetween(state, 6, 10)
    const documentTargetForVisualNavigation = vi.fn().mockResolvedValue(null)
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'invisibleSource',
      range: targetRange
    })
    const harness = await renderController({
      state,
      documentTargetForVisualNavigation,
      documentTargetForSourceOffset
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetForVisualNavigation).toHaveBeenCalledOnce()
    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: state.workspace.mainFilePath,
        offset: 8,
        context: expect.objectContaining({ direction: 'down' })
      })
    )
    expect(harness.getState().documentInvisibleSourceTarget?.range).toEqual(
      targetRange
    )
    expect(harness.getPreference()).toBeNull()
  })

  test('falls back to semantic target navigation when the visual query fails', async () => {
    const state = renderedCaretState('Alpha\nBeta', 2, {
      pageIndex: 0,
      x: 40,
      y: 20,
      height: 10,
      kind: 'text'
    })
    const targetRange = sourceRange(state, 8)
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'text',
      range: targetRange
    })
    const harness = await renderController({
      state,
      documentTargetForVisualNavigation: vi
        .fn()
        .mockRejectedValue(new Error('sidecar unavailable')),
      documentTargetForSourceOffset
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledOnce()
    expect(harness.getState().selectedSourceRange).toEqual(targetRange)
    expect(harness.getPreference()).toBeNull()
  })

  test('preserves rendered feedback at the last visual line before offering Preamble', async () => {
    const position = {
      pageIndex: 0,
      x: 32,
      y: 24,
      height: 11,
      kind: 'text' as const
    }
    const state = renderedCaretState('Only line', 4, position)
    const openDocumentPreambleForBoundaryMove = vi.fn().mockReturnValue(true)
    const documentTargetForVisualNavigation = vi.fn().mockResolvedValue(null)
    const documentTargetForSourceOffset = vi.fn()
    const harness = await renderController({
      state,
      documentTargetForVisualNavigation,
      documentTargetForSourceOffset,
      openDocumentPreambleForBoundaryMove
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetForVisualNavigation).toHaveBeenCalledOnce()
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(openDocumentPreambleForBoundaryMove).toHaveBeenCalledWith(
      state.selectedSourceRange,
      'down'
    )
    expect(harness.getState().selectedSourceRange).toEqual(state.selectedSourceRange)
    expect(harness.getState().selectedRenderedPositions).toEqual([position])
  })
})

async function renderController({
  state,
  documentTargetForVisualNavigation,
  documentTargetForSourceOffset,
  openDocumentPreambleForBoundaryMove
}: {
  state: EditorState
  documentTargetForVisualNavigation: ReturnType<typeof vi.fn>
  documentTargetForSourceOffset: ReturnType<typeof vi.fn>
  openDocumentPreambleForBoundaryMove?: (
    range: SourceRange,
    direction: 'left' | 'right' | 'up' | 'down'
  ) => boolean
}): Promise<{
  controller: DocumentTargetResolutionController
  getState(): EditorState
  getPreference(): DocumentRenderedPositionPreference | null
  updateState: Dispatch<SetStateAction<EditorState>>
}> {
  let controller: DocumentTargetResolutionController | null = null
  let latestState = state
  let preference: DocumentRenderedPositionPreference | null = null
  let updateState: Dispatch<SetStateAction<EditorState>> | null = null
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => {
    root?.render(
      <ControllerHarness
        initialState={state}
        documentIntelligence={{
          documentTargetForVisualNavigation,
          documentTargetForSourceOffset,
          labelAttachTargetForSourceOffset: vi.fn(),
          prepareSourceEdit: vi.fn(({ replacement }) => ({ replacement })),
          validateWorkspace: vi.fn().mockResolvedValue({ valid: true }),
          renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
        } as unknown as TylinaApi['documentIntelligence']}
        openDocumentPreambleForBoundaryMove={openDocumentPreambleForBoundaryMove}
        onController={(next) => {
          controller = next
        }}
        onState={(next) => {
          latestState = next
        }}
        onPreference={(next) => {
          preference = next
        }}
        onStateSetter={(next) => {
          updateState = next
        }}
      />
    )
  })

  if (!controller || !updateState) {
    throw new Error('controller did not render')
  }
  return {
    controller,
    getState: () => latestState,
    getPreference: () => preference,
    updateState
  }
}

function ControllerHarness({
  initialState,
  documentIntelligence,
  openDocumentPreambleForBoundaryMove,
  onController,
  onState,
  onPreference,
  onStateSetter
}: {
  initialState: EditorState
  documentIntelligence: TylinaApi['documentIntelligence']
  openDocumentPreambleForBoundaryMove?: (
    range: SourceRange,
    direction: 'left' | 'right' | 'up' | 'down'
  ) => boolean
  onController(controller: DocumentTargetResolutionController): void
  onState(state: EditorState): void
  onPreference(preference: DocumentRenderedPositionPreference | null): void
  onStateSetter(setState: Dispatch<SetStateAction<EditorState>>): void
}): null {
  const [state, setState] = useState(initialState)
  const stateRef = useRef(state)
  const renderedPositionPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  stateRef.current = state
  onState(state)
  onPreference(renderedPositionPreferenceRef.current)
  onStateSetter(setState)
  onController(useDocumentTargetResolution({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState: setState,
    renderedPositionPreferenceRef,
    sourceCommands: commandSpies() as unknown as DocumentSourceCommands,
    hasSourceLens: () => false,
    openSourceLensDraft: () => undefined,
    openDocumentPreambleForBoundaryMove
  }))
  return null
}

function renderedCaretState(
  source: string,
  offset: number,
  position: EditorState['selectedRenderedPositions'][number]
): EditorState {
  const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 595, height: 842 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
  }])
  return applySelectedRenderedPositions(
    applySelectedSourceRange(initial, sourceRange(initial, offset)),
    [position]
  )
}

function sourceRange(state: EditorState, offset: number): SourceRange {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset, line: 0, column: offset },
    end: { path: filePath, offset, line: 0, column: offset }
  }
}

function sourceRangeBetween(
  state: EditorState,
  startOffset: number,
  endOffset: number
): SourceRange {
  const start = sourceRange(state, startOffset)
  const end = sourceRange(state, endOffset)
  return {
    filePath: start.filePath,
    start: start.start,
    end: end.end
  }
}

function commandSpies() {
  return {
    delete: vi.fn(),
    deleteRange: vi.fn(),
    insertText: vi.fn(),
    replaceSelection: vi.fn()
  }
}

async function settleCommands(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 30))
}
