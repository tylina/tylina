// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { DocumentTarget, SourceRange } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentStructureSelectionRange,
  applyDocumentTargetMoveIntent,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { applyDocumentPlaceholderAnchorRange } from '../../../../../packages/editor/src/editor/state/document-targets'
import type { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import {
  useDocumentTargetResolution,
  type DocumentTargetResolutionController
} from '../../../../../packages/editor/src/document/use-document-target-resolution'
import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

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

describe('document target resolution commands', () => {
  test('applies the provider command plan for an inline pair toggle', async () => {
    const state = selectedState('_emph_', 0, 6)
    const plan = {
      edits: [{ startOffset: 0, endOffset: 6, replacement: 'emph' }],
      selectionStartOffset: 0,
      selectionEndOffset: 4
    }
    const documentTargetForSourceOffset = vi.fn()
    const prepareSourceCommand = vi.fn().mockResolvedValue(plan)
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset,
      prepareSourceCommand,
      sourceCommands
    })

    await act(async () => {
      controller.toggleDocumentInlineStyle('emph')
      await Promise.resolve()
    })

    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(prepareSourceCommand).toHaveBeenCalledWith({
      source: '_emph_',
      startOffset: 0,
      endOffset: 6,
      command: 'toggleEmphasis'
    })
    expect(sourceCommands.applySourceCommandPlan).toHaveBeenCalledWith({
      expectedSource: '_emph_',
      expectedSelection: { start: 0, end: 6 },
      plan
    })
  })

  test('applies the provider command plan for an inline raw toggle', async () => {
    const state = selectedState('`raw`', 0, 5)
    const plan = {
      edits: [{ startOffset: 0, endOffset: 5, replacement: 'raw' }],
      selectionStartOffset: 0,
      selectionEndOffset: 3
    }
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn(),
      prepareSourceCommand: vi.fn().mockResolvedValue(plan),
      sourceCommands
    })

    await act(async () => {
      controller.toggleDocumentInlineStyle('raw')
      await Promise.resolve()
    })

    expect(sourceCommands.applySourceCommandPlan).toHaveBeenCalledWith({
      expectedSource: '`raw`',
      expectedSelection: { start: 0, end: 5 },
      plan
    })
  })

  test('exits a provider-confirmed inline style from its content end', async () => {
    const state = selectedState('*bold*', 5, 5)
    const pairRange = sourceRange(state, 0, 6)
    const sourceCommands = commandSpies()
    const onDocumentTargetResolved = vi.fn()
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'visibleStructure',
        range: pairRange,
        inlineMarkups: [
          inlineMarkup(state, 'strong', 0, 1, 5, 6, {
            exitTextInputPlanning: true
          })
        ]
      }),
      sourceCommands,
      onDocumentTargetResolved
    })

    await act(async () => {
      controller.toggleDocumentInlineStyle('strong')
      await Promise.resolve()
    })

    expect(sourceCommands.applySourceCommandPlan).not.toHaveBeenCalled()
    expect(getState().selectedSourceRange).toEqual(sourceRange(state, 6, 6))
    expect(getState().documentAnchor).toEqual(expect.objectContaining({
      kind: 'document-anchor-preview',
      selectedSourceRange: sourceRange(state, 6, 6)
    }))
    expect(onDocumentTargetResolved).toHaveBeenCalledWith({
      kind: 'text',
      range: sourceRange(state, 6, 6),
      textInputPlanning: true
    })
  })

  test('uses a provider source command instead of renderer marker wrapping', async () => {
    const state = selectedState('text', 0, 4)
    const plan = {
      edits: [{ startOffset: 0, endOffset: 4, replacement: '*text*' }],
      selectionStartOffset: 0,
      selectionEndOffset: 6
    }
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn(),
      prepareSourceCommand: vi.fn().mockResolvedValue(plan),
      sourceCommands
    })

    await act(async () => {
      controller.toggleDocumentInlineStyle('strong')
      await Promise.resolve()
    })

    expect(sourceCommands.applySourceCommandPlan).toHaveBeenCalledWith({
      expectedSource: 'text',
      expectedSelection: { start: 0, end: 4 },
      plan
    })
  })

  test('preserves source when the inline style provider fails', async () => {
    const state = selectedState('text', 0, 4)
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn(),
      prepareSourceCommand: vi.fn().mockRejectedValue(new Error('provider unavailable')),
      sourceCommands
    })

    await act(async () => {
      controller.toggleDocumentInlineStyle('strong')
      await Promise.resolve()
    })

    expect(sourceCommands.applySourceCommandPlan).not.toHaveBeenCalled()
  })

  test('preserves source when an inline style plan fails workspace validation', async () => {
    const state = selectedState('text', 0, 4)
    const plan = {
      edits: [{ startOffset: 0, endOffset: 4, replacement: '`text`' }],
      selectionStartOffset: 0,
      selectionEndOffset: 6
    }
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: false })
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn(),
      prepareSourceCommand: vi.fn().mockResolvedValue(plan),
      validateWorkspace,
      sourceCommands
    })

    await act(async () => {
      await controller.toggleDocumentInlineStyle('raw')
    })

    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: expect.objectContaining({
            contents: '`text`'
          })
        })
      })
    })
    expect(sourceCommands.applySourceCommandPlan).not.toHaveBeenCalled()
  })

  test('deletes only the provider-confirmed opening marker of an empty pair', async () => {
    const state = selectedState('__', 1, 1)
    const openingMarkerRange = sourceRange(state, 0, 1)
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range: openingMarkerRange
      }),
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await Promise.resolve()
    })

    expect(sourceCommands.deleteRange).toHaveBeenCalledWith(openingMarkerRange)
    expect(sourceCommands.delete).not.toHaveBeenCalled()
  })

  test.each([
    ['`t`', 'raw'],
    ['*t*', 'strong'],
    ['_t_', 'emph']
  ] as const)('deletes the complete %s pair when Backspace empties its content', async (
    source,
    _kind
  ) => {
    const state = selectedState(source, source.length - 1, source.length - 1)
    const pairRange = sourceRange(state, 0, source.length)
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range: pairRange
      }),
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await Promise.resolve()
    })

    expect(sourceCommands.deleteRange).toHaveBeenCalledWith(pairRange)
    expect(sourceCommands.delete).not.toHaveBeenCalled()
  })

  test('selects an empty-description term before the next Backspace deletes it', async () => {
    const source = '/ text:'
    const state = selectedState(source, source.length, source.length)
    const termRange = sourceRange(state, 0, source.length)
    const sourceCommands = commandSpies()
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'visibleStructure',
        range: termRange
      }),
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await Promise.resolve()
    })

    expect(getState().selectedSourceRange).toEqual(termRange)
    expect(sourceCommands.delete).not.toHaveBeenCalled()

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await vi.waitFor(() => {
        expect(sourceCommands.delete).toHaveBeenCalledWith('backspace', 'character')
      })
    })
  })

  test('opens a Lens instead of committing an invalid expanded deletion', async () => {
    const state = selectedState('before selected after', 7, 15)
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: false })
    const sourceCommands = commandSpies()
    const documentTargetForSourceOffset = vi.fn()
    const openSourceLensDraft = vi.fn()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset,
      validateWorkspace,
      openSourceLensDraft,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await vi.waitFor(() => expect(openSourceLensDraft).toHaveBeenCalled())
    })

    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: expect.objectContaining({
            contents: 'before  after'
          })
        })
      })
    })
    expect(openSourceLensDraft).toHaveBeenCalledWith(expect.objectContaining({
      value: 'selected',
      initialSelection: { start: 0, end: 8 }
    }))
    expect(sourceCommands.delete).not.toHaveBeenCalled()
  })

  test('rejects a provider-confirmed text deletion when candidate compilation fails', async () => {
    const source = 'before\n#rect[test]\nafter'
    const caret = source.indexOf('\nafter')
    const state = selectedState(source, caret, caret)
    const deletionRange = sourceRange(state, caret - 1, caret)
    const sourceCommands = commandSpies()
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: false })
    const openSourceLensDraft = vi.fn()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range: deletionRange
      }),
      validateWorkspace,
      openSourceLensDraft,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await vi.waitFor(() => expect(openSourceLensDraft).toHaveBeenCalled())
    })

    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: expect.objectContaining({
            contents: source.slice(0, caret - 1) + source.slice(caret)
          })
        })
      })
    })
    expect(sourceCommands.deleteRange).not.toHaveBeenCalled()
    expect(openSourceLensDraft).toHaveBeenCalledOnce()
  })

  test('selects an adjacent structure without validating on the first Backspace', async () => {
    const source = '#rect[test]'
    const state = selectedState(source, source.length, source.length)
    const structureRange = sourceRange(state, 0, source.length)
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
    const sourceCommands = commandSpies()
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'visibleStructure',
        range: structureRange
      }),
      validateWorkspace,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await Promise.resolve()
    })

    expect(getState().selectedSourceRange).toEqual(structureRange)
    expect(validateWorkspace).not.toHaveBeenCalled()
    expect(sourceCommands.delete).not.toHaveBeenCalled()
  })

  test.each([
    ['backspace', 1, 0, 1],
    ['delete', 5, 5, 6]
  ] as const)('deletes only the explicit %s marker of a nonempty pair', async (
    direction,
    caret,
    markerStart,
    markerEnd
  ) => {
    const state = selectedState('*text*', caret, caret)
    const markerRange = sourceRange(state, markerStart, markerEnd)
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range: markerRange
      }),
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion(direction)
      await Promise.resolve()
    })

    expect(sourceCommands.deleteRange).toHaveBeenCalledWith(markerRange)
    expect(sourceCommands.delete).not.toHaveBeenCalled()
  })

  test('uses the provider safe plan at adjacent inline-markup boundaries', async () => {
    const source = '*strong*_emph_'
    const caret = '*strong*'.length
    const state = selectedState(source, caret, caret)
    const markerRange = sourceRange(state, caret - 1, caret)
    const prepareSourceEdit = vi.fn().mockResolvedValue({
      replacement: '\\*strong#[]',
      replaceStartOffset: 0,
      replaceEndOffset: caret,
      selectionOffset: '\\*strong#[]'.length
    })
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range: markerRange,
        inlineMarkups: [inlineMarkup(state, 'strong', 0, 1, caret - 1, caret)]
      }),
      prepareSourceEdit,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await vi.waitFor(() => {
        expect(sourceCommands.applySourceCommandPlan).toHaveBeenCalled()
      })
    })

    expect(prepareSourceEdit).toHaveBeenCalledWith({
      workspace: expect.any(Object),
      filePath: state.workspace.mainFilePath,
      startOffset: caret - 1,
      endOffset: caret,
      replacement: ''
    })
    expect(sourceCommands.applySourceCommandPlan).toHaveBeenCalledWith({
      expectedSource: source,
      expectedSelection: { start: caret, end: caret },
      plan: {
        edits: [{
          startOffset: 0,
          endOffset: caret,
          replacement: '\\*strong#[]'
        }],
        selectionStartOffset: '\\*strong#[]'.length,
        selectionEndOffset: '\\*strong#[]'.length
      }
    })
    expect(sourceCommands.delete).not.toHaveBeenCalled()
    expect(sourceCommands.deleteRange).not.toHaveBeenCalled()
  })

  test.each(['_emphasis_ ', '*strong* ', '`raw` '] as const)(
    'deletes only the trailing space after %s with Backspace',
    async (source) => {
      const caret = source.length
      const spaceStart = caret - 1
      const state = selectedState(source, caret, caret)
      const sourceCommands = commandSpies()
      const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
      const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
        kind: 'text',
        range: sourceRange(state, spaceStart, spaceStart)
      })
      const { controller } = await renderController({
        state,
        documentTargetForSourceOffset,
        validateWorkspace,
        sourceCommands
      })

      await act(async () => {
        controller.resolveDocumentDeletion('backspace')
        await vi.waitFor(() => {
          expect(sourceCommands.delete).toHaveBeenCalledWith(
            'backspace',
            'character'
          )
        })
      })

      expect(documentTargetForSourceOffset).toHaveBeenCalledWith({
        workspace: expect.any(Object),
        filePath: state.workspace.mainFilePath,
        offset: spaceStart,
        context: {
          selectedStartOffset: caret,
          selectedEndOffset: caret,
          originStartOffset: null,
          originEndOffset: null,
          direction: 'left',
          intent: 'delete'
        }
      })
      expect(validateWorkspace).toHaveBeenCalledWith({
        workspace: expect.objectContaining({
          files: expect.objectContaining({
            [state.workspace.mainFilePath]: expect.objectContaining({
              contents: source.slice(0, -1)
            })
          })
        })
      })
      expect(sourceCommands.deleteRange).not.toHaveBeenCalled()
    }
  )

  test('applies a provider-planned safe boundary when deleting an inline-markup separator', async () => {
    const source = 'Being markup based, it supports *strong* _emphasis_ of text.'
    const caret = source.indexOf('of text')
    const spaceStart = caret - 1
    const state = selectedState(source, caret, caret)
    const sourceCommands = commandSpies()
    const openSourceLensDraft = vi.fn()
    const prepareSourceEdit = vi.fn().mockResolvedValue({
      replacement: '#[]',
      replaceStartOffset: spaceStart,
      replaceEndOffset: caret,
      selectionOffset: '#[]'.length
    })
    const validateWorkspace = vi.fn()
      .mockResolvedValueOnce({ valid: false })
      .mockResolvedValueOnce({ valid: true })
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range: sourceRange(state, spaceStart, spaceStart)
      }),
      prepareSourceEdit,
      validateWorkspace,
      openSourceLensDraft,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await vi.waitFor(() => {
        expect(sourceCommands.applySourceCommandPlan).toHaveBeenCalled()
      })
    })

    expect(validateWorkspace).toHaveBeenCalledTimes(2)
    expect(sourceCommands.delete).not.toHaveBeenCalled()
    expect(prepareSourceEdit).toHaveBeenCalled()
    expect(sourceCommands.applySourceCommandPlan).toHaveBeenCalled()

    expect(validateWorkspace).toHaveBeenNthCalledWith(1, {
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: expect.objectContaining({
            contents: source.slice(0, spaceStart) + source.slice(caret)
          })
        })
      })
    })
    expect(validateWorkspace).toHaveBeenNthCalledWith(2, {
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: expect.objectContaining({
            contents: source.slice(0, spaceStart) + '#[]' + source.slice(caret)
          })
        })
      })
    })
    expect(prepareSourceEdit).toHaveBeenCalledWith({
      workspace: expect.any(Object),
      filePath: state.workspace.mainFilePath,
      startOffset: spaceStart,
      endOffset: caret,
      replacement: ''
    })
    expect(sourceCommands.applySourceCommandPlan).toHaveBeenCalledWith({
      expectedSource: source,
      expectedSelection: { start: caret, end: caret },
      plan: {
        edits: [{
          startOffset: spaceStart,
          endOffset: caret,
          replacement: '#[]'
        }],
        selectionStartOffset: spaceStart + '#[]'.length,
        selectionEndOffset: spaceStart + '#[]'.length
      }
    })
    expect(openSourceLensDraft).not.toHaveBeenCalled()
  })

  test('keeps the current caret when Backspace has no source before it', async () => {
    const state = selectedState('test', 0, 0)
    const sourceCommands = commandSpies()
    const documentTargetForSourceOffset = vi.fn()
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await Promise.resolve()
    })

    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(sourceCommands.delete).not.toHaveBeenCalled()
    expect(sourceCommands.deleteRange).not.toHaveBeenCalled()
    expect(getState().documentAnchor).toBeNull()
    expect(getState().selectedSourceRange).toEqual(sourceRange(state, 0, 0))
  })

  test('keeps a visible empty-document caret when Backspace has nothing to delete', async () => {
    const selected = selectedState('', 0, 0)
    const state = applySelectedRenderedPositions(
      applyDocumentPlaceholderAnchorRange(selected, sourceRange(selected, 0, 0)),
      [{ pageIndex: 0, x: 72, y: 96, height: 16, kind: 'text' }]
    )
    const sourceCommands = commandSpies()
    const documentTargetForSourceOffset = vi.fn()
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await Promise.resolve()
    })

    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(sourceCommands.delete).not.toHaveBeenCalled()
    expect(getState().documentAnchor?.selectedSourceRange).toEqual(sourceRange(state, 0, 0))
    expect(getState().selectedRenderedPositions).toEqual(state.selectedRenderedPositions)
    expect(getState().workspace.files[state.workspace.mainFilePath]?.contents).toBe('')
  })

  test('serializes rapid paired navigation so the second Right exits the selected pair', async () => {
    const state = selectedState('*text*', 5, 5)
    const pairRange = sourceRange(state, 0, 6)
    const documentTargetForSourceOffset = vi.fn().mockImplementation((request) =>
      request.context?.selectedStartOffset === 5 &&
      request.context?.selectedEndOffset === 5
        ? Promise.resolve({
            kind: 'visibleStructure',
            range: pairRange,
            inlineMarkups: [inlineMarkup(state, 'strong', 0, 1, 5, 6)]
          })
        : Promise.resolve({
            kind: 'text',
            range: sourceRange(state, 6, 6),
            placeholderAnchor: true
          })
    )
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset,
      sourceCommands: commandSpies()
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('right')
      controller.resolveDocumentTargetMove('right')
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledTimes(2)
    expect(getState().documentAnchor?.selectedSourceRange.start.offset).toBe(6)
  })

  test('drops active and queued navigation after Source Lens takes input ownership', async () => {
    const state = selectedState('text', 0, 0)
    let finishTarget: (() => void) | null = null
    let sourceLensOpen = false
    const documentTargetForSourceOffset = vi.fn(async () => {
      await new Promise<void>((resolve) => {
        finishTarget = resolve
      })
      return {
        kind: 'text' as const,
        range: sourceRange(state, 1, 1)
      }
    })
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset,
      hasSourceLens: () => sourceLensOpen,
      sourceCommands: commandSpies()
    })

    controller.resolveDocumentTargetMove('right')
    controller.resolveDocumentTargetMove('right')
    await vi.waitFor(() => expect(documentTargetForSourceOffset).toHaveBeenCalledOnce())
    sourceLensOpen = true

    await act(async () => {
      finishTarget?.()
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledOnce()
    expect(getState().selectedSourceRange).toEqual(state.selectedSourceRange)
  })

  test('uses a provider-confirmed anchor to exit a coarse target at its boundary', async () => {
    const source = '<coarse>\n'
    const rendered = selectedState(source, 0, 0)
    const state = applyDocumentTargetMoveIntent(rendered, {
      kind: 'provider-coarse',
      range: sourceRange(rendered, 0, '<coarse>'.length),
      returnRange: sourceRange(rendered, source.length, source.length),
      fromDirection: 'up',
      openEnded: true
    })!
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'text',
      range: sourceRange(rendered, 0, 0),
      placeholderAnchor: true
    })
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset,
      sourceCommands: commandSpies()
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('up')
      await Promise.resolve()
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledOnce()
    expect(getState().documentProviderCoarseTarget).toBeNull()
    expect(getState().documentAnchor?.selectedSourceRange).toEqual(
      sourceRange(rendered, 0, 0)
    )
  })

  test('resolves the prior selection geometry before entering an invisible target', async () => {
    const source = 'Rendered structure\n#meanwhile\nAfter'
    const priorRangeEnd = 'Rendered structure'.length
    const state = selectedState(source, 0, priorRangeEnd)
    const targetStart = source.indexOf('#meanwhile')
    const targetRange = sourceRange(
      state,
      targetStart,
      targetStart + '#meanwhile'.length
    )
    const anchorBoxes = [
      { pageIndex: 0, x: 40, y: 50, width: 120, height: 16 }
    ]
    const renderedSelectionBoxesForSourceRange = vi
      .fn()
      .mockResolvedValue(anchorBoxes)
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'invisibleSource',
        range: targetRange
      }),
      renderedSelectionBoxesForSourceRange,
      sourceCommands: commandSpies()
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('right')
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(renderedSelectionBoxesForSourceRange).toHaveBeenCalledWith({
      workspace: expect.any(Object),
      filePath: state.workspace.mainFilePath,
      startOffset: 0,
      endOffset: priorRangeEnd
    })
    expect(getState().documentInvisibleSourceTarget?.anchorBoxes).toEqual(
      anchorBoxes
    )
  })

  test.each(['left', 'up'] as const)(
    'hands a %s move inside the leading prefix to the Preamble Area',
    async (direction) => {
      const source = '#let x = 1\n\nVisible'
      const visibleStart = source.indexOf('Visible')
      const state = selectedState(source, visibleStart, visibleStart)
      const openDocumentPreambleForMove = vi.fn().mockReturnValue(true)
      const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
        kind: 'invisibleSource',
        range: sourceRange(state, 0, source.indexOf('\n'))
      })
      const { controller, getState } = await renderController({
        state,
        documentTargetForSourceOffset,
        openDocumentPreambleForMove,
        sourceCommands: commandSpies()
      })

      await act(async () => {
        controller.resolveDocumentTargetMove(direction)
        await new Promise((resolve) => window.setTimeout(resolve, 20))
      })

      expect(openDocumentPreambleForMove).toHaveBeenCalledWith(
        expect.objectContaining({ filePath: state.workspace.mainFilePath }),
        expect.objectContaining({ kind: 'invisibleSource' })
      )
      expect(getState().selectedSourceRange).toEqual(state.selectedSourceRange)
    }
  )

  test('offers first-line Up to the empty Prefix boundary before target fallback', async () => {
    const source = '= Introduction'
    const state = selectedState(source, 5, 5)
    const openDocumentPreambleForBoundaryMove = vi.fn().mockReturnValue(true)
    const documentTargetForSourceOffset = vi.fn()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset,
      openDocumentPreambleForBoundaryMove,
      sourceCommands: commandSpies()
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('up')
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(openDocumentPreambleForBoundaryMove).toHaveBeenCalledWith(
      expect.objectContaining({
        start: expect.objectContaining({ line: 0, offset: 5 })
      }),
      'up'
    )
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
  })

  test('offers Up from the first structure after a real leading blank line to Prefix', async () => {
    const source = '\n= Introduction'
    const rendered = selectedState(source, 0, 0)
    const structureRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 1, end: source.length }
    })!
    const state = applyDocumentStructureSelectionRange(rendered, structureRange)
    const openDocumentPreambleForBoundaryMove = vi.fn().mockReturnValue(true)
    const documentTargetForSourceOffset = vi.fn()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset,
      openDocumentPreambleForBoundaryMove,
      sourceCommands: commandSpies()
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('up')
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(openDocumentPreambleForBoundaryMove).toHaveBeenCalledWith(
      expect.objectContaining({
        start: expect.objectContaining({ line: 1, offset: 1 })
      }),
      'up'
    )
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
  })

  test('offers first-line coarse Up to Prefix before its boundary anchor fallback', async () => {
    const source = '<coarse>\n'
    const rendered = selectedState(source, 0, 0)
    const state = applyDocumentTargetMoveIntent(rendered, {
      kind: 'provider-coarse',
      range: sourceRange(rendered, 0, '<coarse>'.length),
      returnRange: sourceRange(rendered, source.length, source.length),
      fromDirection: 'up',
      openEnded: true
    })!
    const openDocumentPreambleForBoundaryMove = vi.fn().mockReturnValue(true)
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn(),
      openDocumentPreambleForBoundaryMove,
      sourceCommands: commandSpies()
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('up')
      await Promise.resolve()
    })

    expect(openDocumentPreambleForBoundaryMove).toHaveBeenCalledWith(
      expect.objectContaining({ start: expect.objectContaining({ offset: 0 }) }),
      'up'
    )
    expect(getState().documentProviderCoarseTarget).not.toBeNull()
    expect(getState().documentAnchor).toBeNull()
  })

  test.each(['text', 'visibleStructure'] as const)(
    'keeps a Prefix-owned %s target in normal Document resolution',
    async (kind) => {
      const source = '#show: [Title]\n\nBody'
      const start = source.indexOf('Title')
      const state = selectedState(source, start + 1, start + 1)
      const target = {
        kind,
        range: sourceRange(state, start, kind === 'text' ? start : start + 5)
      }
      const openDocumentPreambleForMove = vi.fn().mockReturnValue(false)
      const { controller, getState } = await renderController({
        state,
        documentTargetForSourceOffset: vi.fn().mockResolvedValue(target),
        openDocumentPreambleForMove,
        sourceCommands: commandSpies()
      })

      await act(async () => {
        controller.resolveDocumentTargetMove('right')
        await new Promise((resolve) => window.setTimeout(resolve, 20))
      })

      expect(openDocumentPreambleForMove).toHaveBeenCalledWith(
        expect.any(Object),
        target
      )
      if (kind === 'text') {
        expect(getState().documentStructureSelectionReturnTarget).toBeNull()
      } else {
        expect(getState().documentStructureSelectionReturnTarget).not.toBeNull()
      }
    }
  )

  test('keeps async actions ordered and transfers queued input to a new Lens owner', async () => {
    const state = selectedState('Text', 4, 4)
    let sourceLensActive = false
    let finishFirst: () => void = () => undefined
    const first = vi.fn(() => new Promise<void>((resolve) => {
      finishFirst = resolve
    }))
    const documentAction = vi.fn()
    const sourceLensAction = vi.fn()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn(),
      hasSourceLens: () => sourceLensActive,
      sourceCommands: commandSpies()
    })

    controller.runAfterPendingDocumentCommands(first)
    controller.runAfterPendingDocumentCommands(documentAction, sourceLensAction)
    expect(first).toHaveBeenCalledOnce()
    expect(documentAction).not.toHaveBeenCalled()

    sourceLensActive = true
    finishFirst()
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 10))
    })

    expect(documentAction).not.toHaveBeenCalled()
    expect(sourceLensAction).toHaveBeenCalledOnce()
    expect(controller.hasPendingDocumentAction()).toBe(false)
  })

  test('cancels dependent structure actions but retains text after a failed move', async () => {
    const state = selectedState('Text', 2, 2)
    const dependentAction = vi.fn()
    const textAction = vi.fn()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue(null),
      sourceCommands: commandSpies()
    })

    controller.resolveDocumentSelectionMove('right')
    controller.runAfterPendingDocumentCommands(dependentAction)
    controller.runAfterPendingDocumentCommands(textAction, vi.fn())
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 10))
    })

    expect(dependentAction).not.toHaveBeenCalled()
    expect(textAction).toHaveBeenCalledOnce()
    expect(controller.hasPendingDocumentAction()).toBe(false)
  })
})

async function renderController({
  state,
  documentTargetForSourceOffset,
  prepareSourceEdit = vi.fn().mockImplementation(async ({ replacement }) => ({ replacement })),
  prepareSourceCommand = vi.fn().mockResolvedValue(null),
  validateWorkspace = vi.fn().mockResolvedValue({ valid: true }),
  renderedPositionsForSourceOffset = vi.fn().mockResolvedValue([]),
  renderedSelectionBoxesForSourceRange = vi.fn().mockResolvedValue([]),
  openSourceLensDraft = () => undefined,
  hasSourceLens = () => false,
  openDocumentPreambleForBoundaryMove,
  openDocumentPreambleForMove,
  onDocumentTargetResolved,
  sourceCommands
}: {
  state: EditorState
  documentTargetForSourceOffset: ReturnType<typeof vi.fn>
  prepareSourceEdit?: ReturnType<typeof vi.fn>
  prepareSourceCommand?: ReturnType<typeof vi.fn>
  validateWorkspace?: ReturnType<typeof vi.fn>
  renderedPositionsForSourceOffset?: ReturnType<typeof vi.fn>
  renderedSelectionBoxesForSourceRange?: ReturnType<typeof vi.fn>
  openSourceLensDraft?: (draft: SourceLensDraft) => void
  hasSourceLens?: () => boolean
  openDocumentPreambleForBoundaryMove?: (
    candidateRange: SourceRange,
    direction: 'left' | 'right' | 'up' | 'down'
  ) => boolean
  openDocumentPreambleForMove?: (
    candidateRange: SourceRange,
    target: DocumentTarget | null
  ) => boolean
  onDocumentTargetResolved?: (target: DocumentTarget | null) => void
  sourceCommands: ReturnType<typeof commandSpies>
}): Promise<{
  controller: DocumentTargetResolutionController
  getState(): EditorState
}> {
  let controller: DocumentTargetResolutionController | null = null
  let latestState = state
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => {
    root?.render(
      <ControllerHarness
        initialState={state}
        documentIntelligence={{
          documentTargetForSourceOffset,
          labelAttachTargetForSourceOffset: vi.fn(),
          prepareSourceEdit,
          prepareSourceCommand,
          validateWorkspace,
          renderedPositionsForSourceOffset,
          renderedSelectionBoxesForSourceRange
        } as unknown as TylinaApi['documentIntelligence']}
        sourceCommands={sourceCommands as unknown as DocumentSourceCommands}
        hasSourceLens={hasSourceLens}
        openSourceLensDraft={openSourceLensDraft}
        openDocumentPreambleForBoundaryMove={openDocumentPreambleForBoundaryMove}
        openDocumentPreambleForMove={openDocumentPreambleForMove}
        onDocumentTargetResolved={onDocumentTargetResolved}
        onController={(next) => {
          controller = next
        }}
        onState={(next) => {
          latestState = next
        }}
      />
    )
  })

  if (!controller) {
    throw new Error('controller did not render')
  }
  return {
    controller,
    getState: () => latestState
  }
}

function ControllerHarness({
  initialState,
  documentIntelligence,
  sourceCommands,
  hasSourceLens,
  openSourceLensDraft,
  openDocumentPreambleForBoundaryMove,
  openDocumentPreambleForMove,
  onDocumentTargetResolved,
  onController,
  onState
}: {
  initialState: EditorState
  documentIntelligence: TylinaApi['documentIntelligence']
  sourceCommands: DocumentSourceCommands
  hasSourceLens: () => boolean
  openSourceLensDraft: (draft: SourceLensDraft) => void
  openDocumentPreambleForBoundaryMove?: (
    candidateRange: SourceRange,
    direction: 'left' | 'right' | 'up' | 'down'
  ) => boolean
  openDocumentPreambleForMove?: (
    candidateRange: SourceRange,
    target: DocumentTarget | null
  ) => boolean
  onDocumentTargetResolved?: (target: DocumentTarget | null) => void
  onController(controller: DocumentTargetResolutionController): void
  onState(state: EditorState): void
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
    hasSourceLens,
    openSourceLensDraft,
    openDocumentPreambleForBoundaryMove,
    openDocumentPreambleForMove,
    onDocumentTargetResolved
  }))
  return null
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

function selectedState(source: string, start: number, end: number): EditorState {
  const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 595, height: 842 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
  }])
  return applySelectedSourceRange(initial, sourceRange(initial, start, end))
}

function sourceRange(state: EditorState, start: number, end: number) {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}

function inlineMarkup(
  state: EditorState,
  kind: 'strong' | 'emph' | 'raw',
  start: number,
  contentStart: number,
  contentEnd: number,
  end: number,
  options: { exitTextInputPlanning?: boolean } = {}
) {
  return {
    kind,
    range: sourceRange(state, start, end),
    openingMarkerRange: sourceRange(state, start, contentStart),
    contentRange: sourceRange(state, contentStart, contentEnd),
    closingMarkerRange: sourceRange(state, contentEnd, end),
    ...(options.exitTextInputPlanning ? { exitTextInputPlanning: true } : {})
  }
}
