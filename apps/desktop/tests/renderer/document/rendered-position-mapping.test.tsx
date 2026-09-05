// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { DocumentTarget } from '@tylina/document-intelligence'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentInlineMarkupTargetProjection,
  applyDocumentPointTargetResolution,
  applyDocumentStructureSelectionRange,
  applyRenderedSvgPages,
  applySelectedRenderedSelectionBoxes,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import {
  useDocumentRenderedFeedbackMapping,
  type DocumentRenderedPositionPreference
} from '../../../../../packages/editor/src/document/use-rendered-source-feedback'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
})

describe('Document rendered position mapping', () => {
  test('queries semantics from canonical source and caret geometry from projected Typst', async () => {
    const source = '*strong*'
    const canonicalRendered = renderState(createInitialEditorState(source))
    const filePath = canonicalRendered.workspace.mainFilePath
    const caretRange = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: 4, end: 4 }
    })!
    const inlineMarkup = {
      kind: 'strong' as const,
      markerProjection: 'escapedMarkup' as const,
      range: createSourceRangeForSelection({
        source,
        mainFilePath: filePath,
        selection: { start: 0, end: source.length }
      })!,
      openingMarkerRange: createSourceRangeForSelection({
        source,
        mainFilePath: filePath,
        selection: { start: 0, end: 1 }
      })!,
      contentRange: createSourceRangeForSelection({
        source,
        mainFilePath: filePath,
        selection: { start: 1, end: source.length - 1 }
      })!,
      closingMarkerRange: createSourceRangeForSelection({
        source,
        mainFilePath: filePath,
        selection: { start: source.length - 1, end: source.length }
      })!
    }
    const target = {
      kind: 'text' as const,
      range: caretRange,
      inlineMarkups: [inlineMarkup]
    }
    const projectedState = applyRenderedSvgPages(
      applySelectedSourceRange(
        applyDocumentInlineMarkupTargetProjection(canonicalRendered, target),
        caretRange
      ),
      canonicalRendered.preview.svgPages
    )
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue(target)
    const renderedPositionsForSourceOffset = vi.fn().mockResolvedValue([
      { pageIndex: 0, x: 50, y: 40, height: 14, kind: 'text' }
    ])
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={{
            documentTargetForSourceOffset,
            renderedPositionsForSourceOffset,
            renderedSelectionBoxesForSourceRange: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          initialState={projectedState}
          range={caretRange}
        />
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(
      expect.objectContaining({
        offset: 4,
        workspace: expect.objectContaining({
          files: expect.objectContaining({
            [filePath]: expect.objectContaining({ contents: source })
          })
        })
      })
    )
    expect(renderedPositionsForSourceOffset).toHaveBeenCalledWith(
      expect.objectContaining({
        offset: 6,
        workspace: expect.objectContaining({
          files: expect.objectContaining({
            [filePath]: expect.objectContaining({
              contents: '\\**strong*\\*'
            })
          })
        })
      })
    )
  })

  test('retains provider text semantics when the caret also has rendered positions', async () => {
    const source = '#strong[A].'
    const rendered = renderState(createInitialEditorState(source))
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: source.length, end: source.length }
    })!
    const target = {
      kind: 'text' as const,
      range,
      textInputPlanning: true
    }
    const onDocumentFeedbackTarget = vi.fn()
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={{
            documentTargetForSourceOffset: vi.fn().mockResolvedValue(target),
            renderedPositionsForSourceOffset: vi.fn().mockResolvedValue([
              { pageIndex: 0, x: 50, y: 40, height: 14, kind: 'text' }
            ]),
            renderedSelectionBoxesForSourceRange: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          initialState={applySelectedSourceRange(rendered, range)}
          range={range}
          onDocumentFeedbackTarget={onDocumentFeedbackTarget}
        />
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(onDocumentFeedbackTarget).toHaveBeenCalledWith(
      expect.objectContaining({ selectedSourceRange: range }),
      target
    )
  })

  test('does not reapply a provider target consumed by its owning surface', async () => {
    const source = 'Before\n#pagebreak(weak: true)\nAfter'
    const rendered = renderState(createInitialEditorState(source))
    const offset = source.indexOf('#pagebreak')
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: offset, end: offset }
    })!
    const targetRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: {
        start: offset,
        end: source.indexOf('\nAfter')
      }
    })!
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={{
            documentTargetForSourceOffset: vi.fn().mockResolvedValue({
              kind: 'invisibleSource',
              range: targetRange
            }),
            renderedPositionsForSourceOffset: vi.fn(),
            renderedSelectionBoxesForSourceRange: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          initialState={applySelectedSourceRange(rendered, range)}
          range={range}
          onDocumentFeedbackTarget={() => true}
        />
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(controlRef.current?.state.selectedSourceRange).toEqual(range)
    expect(controlRef.current?.state.documentInvisibleSourceTarget).toBeNull()
  })

  test('does not re-query a caret whose current rendered positions committed first', async () => {
    const source = 'Alpha'
    const rendered = renderState(createInitialEditorState(source))
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: source.length, end: source.length }
    })!
    const position = {
      pageIndex: 0,
      x: 50,
      y: 40,
      height: 14,
      kind: 'text' as const
    }
    const documentTargetForSourceOffset = vi.fn(
      () => new Promise<DocumentTarget | null>(() => undefined)
    )
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={{
            documentTargetForSourceOffset,
            renderedPositionsForSourceOffset: vi.fn(),
            renderedSelectionBoxesForSourceRange: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          initialState={applySelectedSourceRange(rendered, range)}
          range={range}
        />
      )
      await Promise.resolve()
    })
    expect(documentTargetForSourceOffset).toHaveBeenCalledOnce()

    await act(async () => {
      controlRef.current?.installCaretPositions([position])
      await Promise.resolve()
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledOnce()
    expect(controlRef.current?.state.selectedRenderedPositions).toEqual([position])
  })

  test('retains the last successful caret until the next revision mapping resolves', async () => {
    const source = 'Alpha'
    const editedSource = 'Alpha!'
    const rendered = renderState(createInitialEditorState(source))
    const initialRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: source.length, end: source.length }
    })!
    const editedRange = createSourceRangeForSelection({
      source: editedSource,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: editedSource.length, end: editedSource.length }
    })!
    const initialPosition = {
      pageIndex: 0,
      x: 50,
      y: 40,
      height: 14,
      kind: 'text' as const
    }
    const editedPosition = {
      ...initialPosition,
      x: 56
    }
    const initialState = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, initialRange),
      [initialPosition]
    )
    let resolveEditedPositions:
      ((positions: typeof editedPosition[]) => void) | null = null
    const documentIntelligence = {
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range: editedRange
      }),
      renderedPositionsForSourceOffset: vi.fn(() =>
        new Promise<typeof editedPosition[]>((resolve) => {
          resolveEditedPositions = resolve
        })
      ),
      renderedSelectionBoxesForSourceRange: vi.fn()
    } as unknown as TylinaApi['documentIntelligence']
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={documentIntelligence}
          initialState={initialState}
          range={initialRange}
        />
      )
      await Promise.resolve()
    })
    expect(controlRef.current?.presentedCaretPositions).toEqual([initialPosition])
    expect(controlRef.current?.caretMappingPending).toBe(false)
    const initialPresentationKey = controlRef.current?.caretPresentationKey
    expect(initialPresentationKey).toBeTruthy()

    await act(async () => {
      controlRef.current?.applyCompiledEdit(editedSource, editedRange)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(controlRef.current?.state.selectedRenderedPositions).toEqual([])
    expect(controlRef.current?.caretMappingPending).toBe(true)
    expect(controlRef.current?.presentedCaretPositions).toEqual([initialPosition])
    expect(controlRef.current?.caretPresentationKey).not.toBe(initialPresentationKey)

    await act(async () => {
      resolveEditedPositions?.([editedPosition])
      await Promise.resolve()
    })
    expect(controlRef.current?.caretMappingPending).toBe(false)
    expect(controlRef.current?.presentedCaretPositions).toEqual([editedPosition])
  })

  test('retains the last successful selection boxes until the expanded range is mapped', async () => {
    const source = 'Alpha beta'
    const rendered = renderState(createInitialEditorState(source))
    const initialRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: 5 }
    })!
    const expandedRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: source.length }
    })!
    const initialBox = { pageIndex: 0, x: 20, y: 40, width: 45, height: 14 }
    const expandedBox = { pageIndex: 0, x: 20, y: 40, width: 92, height: 14 }
    const initialState = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, initialRange),
      [initialBox]
    )
    let resolveExpandedBoxes: ((boxes: typeof expandedBox[]) => void) | null = null
    const renderedSelectionBoxesForSourceRange = vi.fn((request: { endOffset: number }) =>
      request.endOffset === initialRange.end.offset
        ? Promise.resolve([initialBox])
        : new Promise<typeof expandedBox[]>((resolve) => {
            resolveExpandedBoxes = resolve
          })
    )
    const documentIntelligence = {
      documentTargetForSourceOffset: vi.fn(),
      renderedPositionsForSourceOffset: vi.fn(),
      renderedSelectionBoxesForSourceRange
    } as unknown as TylinaApi['documentIntelligence']
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={documentIntelligence}
          initialState={initialState}
          range={initialRange}
        />
      )
      await Promise.resolve()
    })
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([initialBox])

    await act(async () => {
      controlRef.current?.selectRange(expandedRange)
    })
    expect(controlRef.current?.state.selectedRenderedSelectionBoxes).toEqual([])
    expect(controlRef.current?.selectionMappingPending).toBe(true)
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([initialBox])

    await act(async () => {
      resolveExpandedBoxes?.([expandedBox])
      await Promise.resolve()
    })
    expect(controlRef.current?.selectionMappingPending).toBe(false)
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([expandedBox])
  })

  test('keeps one visible feedback kind while arrow navigation maps the other', async () => {
    const source = 'Alpha #rect[]'
    const rendered = renderState(createInitialEditorState(source))
    const caretRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 5, end: 5 }
    })!
    const structureRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 6, end: source.length }
    })!
    const caretPosition = {
      pageIndex: 0,
      x: 50,
      y: 40,
      height: 14,
      kind: 'text' as const
    }
    const structureBox = {
      pageIndex: 0,
      x: 58,
      y: 32,
      width: 28,
      height: 20
    }
    let resolveStructureBoxes:
      ((boxes: typeof structureBox[]) => void) | null = null
    let resolveCaretPositions:
      ((positions: typeof caretPosition[]) => void) | null = null
    const documentIntelligence = {
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range: caretRange
      }),
      renderedPositionsForSourceOffset: vi.fn(() =>
        new Promise<typeof caretPosition[]>((resolve) => {
          resolveCaretPositions = resolve
        })
      ),
      renderedSelectionBoxesForSourceRange: vi.fn(() =>
        new Promise<typeof structureBox[]>((resolve) => {
          resolveStructureBoxes = resolve
        })
      )
    } as unknown as TylinaApi['documentIntelligence']
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={documentIntelligence}
          initialState={applySelectedRenderedPositions(
            applySelectedSourceRange(rendered, caretRange),
            [caretPosition]
          )}
          range={caretRange}
        />
      )
      await Promise.resolve()
    })

    await act(async () => {
      controlRef.current?.selectStructure(structureRange, caretRange)
    })
    expect(controlRef.current?.selectionMappingPending).toBe(true)
    expect(controlRef.current?.presentedCaretPositions).toEqual([caretPosition])
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([])

    await act(async () => {
      resolveStructureBoxes?.([structureBox])
      await Promise.resolve()
    })
    expect(controlRef.current?.selectionMappingPending).toBe(false)
    expect(controlRef.current?.presentedCaretPositions).toEqual([])
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([structureBox])

    await act(async () => {
      controlRef.current?.selectRange(caretRange)
      await Promise.resolve()
    })
    expect(controlRef.current?.caretMappingPending).toBe(true)
    expect(controlRef.current?.presentedCaretPositions).toEqual([])
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([structureBox])

    await act(async () => {
      resolveCaretPositions?.([caretPosition])
      await Promise.resolve()
    })
    expect(controlRef.current?.caretMappingPending).toBe(false)
    expect(controlRef.current?.presentedCaretPositions).toEqual([caretPosition])
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([])
  })

  test('restarts same-range selection mapping when its focus direction changes', async () => {
    const source = 'Alpha beta'
    const rendered = renderState(createInitialEditorState(source))
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: 5 }
    })!
    const staleBox = { pageIndex: 0, x: 20, y: 40, width: 45, height: 14 }
    const currentBox = { pageIndex: 0, x: 18, y: 40, width: 47, height: 14 }
    let resolveStaleBoxes: ((boxes: typeof staleBox[]) => void) | null = null
    const renderedSelectionBoxesForSourceRange = vi.fn()
      .mockImplementationOnce(() =>
        new Promise<typeof staleBox[]>((resolve) => {
          resolveStaleBoxes = resolve
        })
      )
      .mockResolvedValueOnce([currentBox])
    const documentIntelligence = {
      documentTargetForSourceOffset: vi.fn(),
      renderedPositionsForSourceOffset: vi.fn(),
      renderedSelectionBoxesForSourceRange
    } as unknown as TylinaApi['documentIntelligence']
    const initialState = {
      ...applySelectedSourceRange(rendered, range),
      documentSelectionAnchorOffset: range.start.offset,
      documentSelectionFocusOffset: range.end.offset
    }
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={documentIntelligence}
          initialState={initialState}
          range={range}
        />
      )
      await Promise.resolve()
    })

    await act(async () => {
      controlRef.current?.selectDirectionalRange(
        range,
        range.end.offset,
        range.start.offset
      )
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(renderedSelectionBoxesForSourceRange).toHaveBeenCalledTimes(2)
    expect(controlRef.current?.state.selectedRenderedSelectionBoxes).toEqual([currentBox])

    await act(async () => {
      resolveStaleBoxes?.([staleBox])
      await Promise.resolve()
    })
    expect(controlRef.current?.state.selectedRenderedSelectionBoxes).toEqual([currentBox])
  })

  test('uses provider caret geometry when an expanded selection has no glyph boxes', async () => {
    const source = 'Alpha  Beta'
    const rendered = renderState(createInitialEditorState(source))
    const whitespaceStart = source.indexOf('  Beta')
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: whitespaceStart, end: whitespaceStart + 1 }
    })!
    const focusPosition = {
      pageIndex: 0,
      x: 61,
      y: 40,
      height: 14,
      kind: 'text' as const
    }
    const renderedSelectionBoxesForSourceRange = vi.fn().mockResolvedValue([])
    const renderedPositionsForSourceOffset = vi.fn().mockResolvedValue([focusPosition])
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={{
            documentTargetForSourceOffset: vi.fn(),
            renderedPositionsForSourceOffset,
            renderedSelectionBoxesForSourceRange
          } as unknown as TylinaApi['documentIntelligence']}
          initialState={applySelectedSourceRange(rendered, range)}
          range={range}
        />
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(renderedSelectionBoxesForSourceRange).toHaveBeenCalledWith(
      expect.objectContaining({
        startOffset: whitespaceStart,
        endOffset: whitespaceStart + 1
      })
    )
    expect(renderedPositionsForSourceOffset).toHaveBeenCalledWith(
      expect.objectContaining({ offset: whitespaceStart + 1 })
    )
    expect(controlRef.current?.state.selectedSourceRange).toEqual(range)
    expect(controlRef.current?.state.documentAnchor).toBeNull()
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([{
      pageIndex: focusPosition.pageIndex,
      x: focusPosition.x,
      y: focusPosition.y,
      width: 2,
      height: focusPosition.height
    }])
  })

  test('remaps the same source caret when another rendered occurrence is clicked', async () => {
    const rendered = renderState(createInitialEditorState('= Heading'))
    const range = createSourceRangeForSelection({
      source: '= Heading',
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 3, end: 3 }
    })!
    const outlinePosition = {
      pageIndex: 0,
      x: 30,
      y: 70,
      height: 12,
      kind: 'text' as const
    }
    const bodyPosition = {
      pageIndex: 0,
      x: 80,
      y: 110,
      height: 18,
      kind: 'text' as const
    }
    const initialState = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, range),
      [outlinePosition, bodyPosition]
    )
    const renderedPositionsForSourceOffset = vi.fn().mockResolvedValue([
      outlinePosition,
      bodyPosition
    ])
    const documentIntelligence = {
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({ kind: 'text', range }),
      renderedPositionsForSourceOffset,
      renderedSelectionBoxesForSourceRange: vi.fn()
    } as unknown as TylinaApi['documentIntelligence']
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={documentIntelligence}
          initialState={initialState}
          range={range}
        />
      )
      await Promise.resolve()
    })
    expect(renderedPositionsForSourceOffset).not.toHaveBeenCalled()

    await act(async () => {
      controlRef.current?.clickOccurrence({
        workspaceRootPath: rendered.workspace.rootPath,
        filePath: range.filePath,
        offset: range.start.offset,
        pageIndex: 0,
        pagePoint: { x: 82, y: 101 },
        renderGeneration: rendered.workspace.renderGeneration,
        sourceRevision: rendered.workspace.sourceRevision
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(renderedPositionsForSourceOffset).toHaveBeenCalledOnce()
    expect(controlRef.current?.state.selectedRenderedPositions).toEqual([
      bodyPosition,
      outlinePosition
    ])

    const editedSource = '= H!eading'
    const editedRange = createSourceRangeForSelection({
      source: editedSource,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 4, end: 4 }
    })!
    const editedOutlinePosition = { ...outlinePosition, x: 34 }
    const editedBodyPosition = { ...bodyPosition, x: 86 }
    renderedPositionsForSourceOffset.mockResolvedValue([
      editedOutlinePosition,
      editedBodyPosition
    ])

    await act(async () => {
      controlRef.current?.applyCompiledEdit(editedSource, editedRange)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(controlRef.current?.state.selectedRenderedPositions).toEqual([
      editedBodyPosition,
      editedOutlinePosition
    ])
  })

  test('keeps the nearby body occurrence while Right crosses a visible structure', async () => {
    const source = '#outline()\n\n== 结构对象\n#rect(fill: red)[test]\n\n== 数学 <math>\n'
    const rendered = renderState(createInitialEditorState(source))
    const initialOffset = source.indexOf('test') + 'test'.length
    const headingStart = source.indexOf('== 数学')
    const headingEnd = source.indexOf('\n', headingStart)
    const headingOffset = source.indexOf('数学') + 1
    const initialRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: initialOffset, end: initialOffset }
    })!
    const headingStructureRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: headingStart, end: headingEnd }
    })!
    const headingCaretRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: headingOffset, end: headingOffset }
    })!
    const rectPosition = {
      pageIndex: 0,
      x: 75,
      y: 150,
      height: 12,
      kind: 'text' as const
    }
    const outlinePosition = {
      pageIndex: 0,
      x: 35,
      y: 70,
      height: 11,
      kind: 'text' as const
    }
    const bodyPosition = {
      pageIndex: 0,
      x: 25,
      y: 185,
      height: 14,
      kind: 'text' as const
    }
    const renderedPositionsForSourceOffset = vi.fn((request: { offset: number }) =>
      Promise.resolve(request.offset === headingOffset
        ? [outlinePosition, bodyPosition]
        : [rectPosition])
    )
    const documentIntelligence = {
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range: headingCaretRange
      }),
      renderedPositionsForSourceOffset,
      renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
    } as unknown as TylinaApi['documentIntelligence']
    const initialState = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, initialRange),
      [rectPosition]
    )
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={documentIntelligence}
          initialState={initialState}
          range={initialRange}
        />
      )
      await Promise.resolve()
    })
    await act(async () => {
      controlRef.current?.clickOccurrence({
        workspaceRootPath: rendered.workspace.rootPath,
        filePath: initialRange.filePath,
        offset: initialOffset,
        pageIndex: 0,
        pagePoint: { x: rectPosition.x, y: rectPosition.y - rectPosition.height / 2 },
        renderGeneration: rendered.workspace.renderGeneration,
        sourceRevision: rendered.workspace.sourceRevision
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    await act(async () => {
      controlRef.current?.selectStructure(headingStructureRange, initialRange)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    await act(async () => {
      controlRef.current?.selectRange(headingCaretRange)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(controlRef.current?.state.selectedRenderedPositions).toEqual([
      bodyPosition,
      outlinePosition
    ])
  })

  test('keeps the nearby heading selection primary when Down enters it', async () => {
    const source = '#outline()\n\nPrevious line\n\n= Second page heading\n'
    const rendered = renderState(createInitialEditorState(source))
    const initialOffset = source.indexOf('Previous') + 'Previous'.length
    const headingStart = source.indexOf('= Second')
    const headingEnd = source.indexOf('\n', headingStart)
    const initialRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: initialOffset, end: initialOffset }
    })!
    const headingRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: headingStart, end: headingEnd }
    })!
    const previousLinePosition = {
      pageIndex: 1,
      x: 70,
      y: 45,
      height: 13,
      kind: 'text' as const
    }
    const outlineBox = {
      pageIndex: 0,
      x: 35,
      y: 70,
      width: 120,
      height: 14
    }
    const bodyHeadingBox = {
      pageIndex: 1,
      x: 45,
      y: 90,
      width: 180,
      height: 24
    }
    const documentIntelligence = {
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range: initialRange
      }),
      renderedPositionsForSourceOffset: vi.fn().mockResolvedValue([
        previousLinePosition
      ]),
      renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([
        outlineBox,
        bodyHeadingBox
      ])
    } as unknown as TylinaApi['documentIntelligence']
    const initialState = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, initialRange),
      [previousLinePosition]
    )
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={documentIntelligence}
          initialState={initialState}
          range={initialRange}
        />
      )
      await Promise.resolve()
    })
    await act(async () => {
      controlRef.current?.clickOccurrence({
        workspaceRootPath: rendered.workspace.rootPath,
        filePath: initialRange.filePath,
        offset: initialOffset,
        pageIndex: previousLinePosition.pageIndex,
        pagePoint: {
          x: previousLinePosition.x,
          y: previousLinePosition.y - previousLinePosition.height / 2
        },
        renderGeneration: rendered.workspace.renderGeneration,
        sourceRevision: rendered.workspace.sourceRevision
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    await act(async () => {
      controlRef.current?.selectStructure(headingRange, initialRange, 'down')
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(controlRef.current?.state.selectedRenderedSelectionBoxes).toEqual([
      bodyHeadingBox,
      outlineBox
    ])
  })
})

interface MappingHarnessControl {
  state: EditorState
  presentedCaretPositions: EditorState['selectedRenderedPositions']
  caretMappingPending: boolean
  caretPresentationKey: string | null
  presentedSelectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  selectionMappingPending: boolean
  clickOccurrence(preference: DocumentRenderedPositionPreference): void
  installCaretPositions(
    positions: EditorState['selectedRenderedPositions']
  ): void
  applyCompiledEdit(source: string, range: NonNullable<EditorState['selectedSourceRange']>): void
  selectRange(range: NonNullable<EditorState['selectedSourceRange']>): void
  selectDirectionalRange(
    range: NonNullable<EditorState['selectedSourceRange']>,
    anchorOffset: number,
    focusOffset: number
  ): void
  selectStructure(
    range: NonNullable<EditorState['selectedSourceRange']>,
    originRange: NonNullable<EditorState['selectedSourceRange']>,
    direction?: 'right' | 'down'
  ): void
}

function MappingHarness({
  initialState,
  documentIntelligence,
  range,
  controlRef,
  onDocumentFeedbackTarget = () => undefined
}: {
  initialState: EditorState
  documentIntelligence: TylinaApi['documentIntelligence']
  range: NonNullable<EditorState['selectedSourceRange']>
  controlRef: { current: MappingHarnessControl | null }
  onDocumentFeedbackTarget?: (
    state: EditorState,
    target: DocumentTarget | null
  ) => boolean | void
}): null {
  const [state, setState] = useState(initialState)
  const stateRef = useRef(state)
  const renderedPositionPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  stateRef.current = state
  const presentation = useDocumentRenderedFeedbackMapping({
    documentIntelligence,
    editorState: state,
    editorStateRef: stateRef,
    setEditorState: setState,
    renderedPositionPreferenceRef,
    onDocumentFeedbackTarget
  })
  controlRef.current = {
    state,
    presentedCaretPositions: presentation.positions,
    caretMappingPending: presentation.caretMappingPending,
    caretPresentationKey: presentation.caretPresentationKey,
    presentedSelectionBoxes: presentation.selectionBoxes,
    selectionMappingPending: presentation.selectionMappingPending,
    clickOccurrence(preference) {
      renderedPositionPreferenceRef.current = preference
      setState((currentState) => applyDocumentPointTargetResolution(
        currentState,
        range,
        { kind: 'text', range }
      ))
    },
    installCaretPositions(positions) {
      setState((currentState) =>
        applySelectedRenderedPositions(currentState, positions)
      )
    },
    applyCompiledEdit(source, nextRange) {
      setState((currentState) => applyRenderedSvgPages({
        ...currentState,
        workspace: {
          ...currentState.workspace,
          sourceRevision: currentState.workspace.sourceRevision + 1,
          files: {
            ...currentState.workspace.files,
            [nextRange.filePath]: { path: nextRange.filePath, contents: source }
          }
        },
        selectedSourceRange: nextRange
      }, currentState.preview.svgPages))
    },
    selectRange(nextRange) {
      setState((currentState) => applySelectedSourceRange(currentState, nextRange))
    },
    selectDirectionalRange(nextRange, anchorOffset, focusOffset) {
      setState((currentState) => ({
        ...applySelectedSourceRange(currentState, nextRange),
        documentSelectionAnchorOffset: anchorOffset,
        documentSelectionFocusOffset: focusOffset
      }))
    },
    selectStructure(nextRange, originRange, direction = 'right') {
      setState((currentState) => applyDocumentStructureSelectionRange(
        currentState,
        nextRange,
        {
          enteredByDirection: direction,
          originKind: 'text-caret',
          originRange
        }
      ))
    }
  }
  return null
}

function renderState(state: EditorState): EditorState {
  return applyRenderedSvgPages(state, [
    {
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
    }
  ])
}
