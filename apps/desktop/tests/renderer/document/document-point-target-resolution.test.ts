import { describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import { resolveDocumentPointTarget } from '../../../../../packages/editor/src/document/document-point-target-resolution'
import { createSourcePositionForOffset } from '../../../../../packages/editor/src/editor/source-text'
import {
  applyDocumentPlaceholderAnchorRange,
  applyDocumentPointTargetResolution,
  applyRenderedSvgPages,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'

describe('Document point target compile projections', () => {
  test('does not query new transient source with coordinates from the previous frame', async () => {
    const renderedCanonical = renderState(createInitialEditorState('alpha'))
    const pendingAnchor = applyDocumentPlaceholderAnchorRange(
      renderedCanonical,
      sourceRange(renderedCanonical, 2, 2)
    )
    const documentTargetForHit = vi.fn()

    const resolution = await resolveDocumentPointTarget({
      provider: { documentTargetForHit } as unknown as TylinaApi['documentIntelligence'],
      state: pendingAnchor,
      point: { pageIndex: 0, pagePoint: { x: 20, y: 20 } }
    })

    expect(resolution).toBeNull()
    expect(documentTargetForHit).not.toHaveBeenCalled()
  })

  test('restores hits after a preview-only placeholder to canonical offsets', async () => {
    const canonical = createInitialEditorState('alpha omega')
    const anchored = renderState(applyDocumentPlaceholderAnchorRange(
      canonical,
      sourceRange(canonical, 5, 5)
    ))
    const projectedCaret = sourceRange(anchored, 8, 8)
    const projectedText = sourceRange(anchored, 7, 12)
    const documentTargetForHit = vi.fn().mockResolvedValue({
      hitRange: projectedCaret,
      target: {
        kind: 'text',
        range: projectedCaret,
        textEditRange: projectedText
      }
    })

    const resolution = await resolveDocumentPointTarget({
      provider: { documentTargetForHit } as unknown as TylinaApi['documentIntelligence'],
      state: anchored,
      point: { pageIndex: 0, pagePoint: { x: 20, y: 20 } }
    })

    expect(documentTargetForHit).toHaveBeenCalledWith(expect.objectContaining({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [anchored.workspace.mainFilePath]: expect.objectContaining({
            contents: 'alpha\u00A0 omega'
          })
        })
      })
    }))
    expect(resolution).toEqual({
      blocked: false,
      hitRange: sourceRange(canonical, 7, 7),
      target: {
        kind: 'text',
        range: sourceRange(canonical, 7, 7),
        textEditRange: sourceRange(canonical, 6, 11),
        inlineMarkups: []
      }
    })
  })

  test('keeps the provider-confirmed placeholder active when its glyph is clicked', async () => {
    const canonical = createInitialEditorState('alpha\nomega')
    const anchorRange = sourceRange(canonical, 6, 6)
    const anchored = renderState(
      applyDocumentPlaceholderAnchorRange(canonical, anchorRange)
    )
    const projectedAnchorRange = sourceRange(anchored, 7, 7)
    const documentTargetForHit = vi.fn().mockResolvedValue({
      hitRange: projectedAnchorRange,
      target: {
        kind: 'text',
        range: projectedAnchorRange,
        textEditRange: sourceRange(anchored, 6, 7)
      }
    })

    const resolution = await resolveDocumentPointTarget({
      provider: { documentTargetForHit } as unknown as TylinaApi['documentIntelligence'],
      state: anchored,
      point: { pageIndex: 0, pagePoint: { x: 20, y: 20 } }
    })

    expect(resolution).toEqual({
      blocked: false,
      hitRange: anchorRange,
      target: {
        kind: 'text',
        range: anchorRange,
        textEditRange: anchorRange,
        inlineMarkups: [],
        placeholderAnchor: true
      }
    })
    if (!resolution || resolution.blocked) {
      throw new Error('expected a restored placeholder target')
    }
    const applied = applyDocumentPointTargetResolution(
      anchored,
      resolution.hitRange,
      resolution.target
    )
    expect(applied.documentAnchor?.selectedSourceRange).toEqual(anchorRange)
    expect(applied.selectedSourceRange).toEqual(anchorRange)
  })
})

function renderState(state: EditorState): EditorState {
  return applyRenderedSvgPages(state, [{
    pageIndex: 0,
    pageSize: { width: 100, height: 100 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
  }])
}

function sourceRange(state: EditorState, start: number, end: number) {
  const filePath = state.workspace.mainFilePath
  const source = state.documentAnchor?.anchorSource ??
    state.workspace.files[filePath]!.contents
  return {
    filePath,
    start: createSourcePositionForOffset({ source, path: filePath, offset: start }),
    end: createSourcePositionForOffset({ source, path: filePath, offset: end })
  }
}
