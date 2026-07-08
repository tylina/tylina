import { describe, expect, test } from 'vitest'

import {
  applyDocumentTargetMoveIntent,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  applySourceLensPreviewDraft,
  commitSourceLensPreviewDraft,
  createDocumentTargetMoveIntent,
  createInitialEditorState
} from '../../../../src/renderer/src/editor/state'
import type { SourceLensDraft } from '../../../../src/renderer/src/source-lens/model'
import {
  createInvisibleSourceTargetSourceLensDraft,
  hasSuccessfulSourceLensPreviewDraftForValue,
  shouldApplySourceLensExternalValue
} from '../../../../src/renderer/src/source-lens/model'

import { createSourceRangeForOffsets } from './helpers'

describe('source lens preview commit', () => {
  test('clears stale invisible source feedback after committing its source lens draft', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const alphaOffset = source.indexOf('Alpha') + 'Alpha'.length
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, alphaOffset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )
    const invisibleTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, setStart),
          direction: 'down',
          target: {
            kind: 'invisibleSource',
            range: createSourceRangeForOffsets(rendered, setStart, setEnd)
          }
        })
      ) ?? selected
    const draft = createInvisibleSourceTargetSourceLensDraft(invisibleTarget)

    expect(draft).not.toBeNull()

    const previewed = applyRenderedSvgPages(
      applySourceLensPreviewDraft(invisibleTarget, {
        range: draft?.range ?? createSourceRangeForOffsets(rendered, setStart, setEnd),
        replacement: '#set text(blue)'
      }),
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
        }
      ]
    )
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(committed.source).toBe('Alpha\n#set text(blue)\nBeta\n')
    expect(committed.documentInvisibleSourceTarget).toBeNull()
    expect(committed.selectedRenderedPositions).toEqual([])
    expect(committed.selectedRenderedSelectionBoxes).toEqual([])
  })

  test('keeps a successful source lens preview committable when the same draft is applied again', () => {
    const source = 'Alpha $x$ Beta'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha x Beta</text></svg>'
      }
    ])
    const mathStart = source.indexOf('$x$')
    const mathEnd = mathStart + '$x$'.length
    const range = createSourceRangeForOffsets(rendered, mathStart, mathEnd)
    const previewed = applySourceLensPreviewDraft(rendered, {
      range,
      replacement: '$y$'
    })
    const successfulPreview = applyRenderedSvgPages(previewed, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha y Beta</text></svg>'
      }
    ])

    const appliedAgain = applySourceLensPreviewDraft(successfulPreview, {
      range,
      replacement: '$y$'
    })
    const committed = commitSourceLensPreviewDraft(appliedAgain)

    expect(appliedAgain.compileStatus).toBe('success')
    expect(committed.source).toBe('Alpha $y$ Beta')
    expect(committed.pendingSourcePatch).toBeNull()
  })

  test('does not treat a stale successful preview as committable for a newer lens value', () => {
    const source = 'Alpha $x$ Beta'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha x Beta</text></svg>'
      }
    ])
    const mathStart = source.indexOf('$x$')
    const mathEnd = mathStart + '$x$'.length
    const range = createSourceRangeForOffsets(rendered, mathStart, mathEnd)
    const draft: SourceLensDraft = {
      range,
      value: '$xy$',
      originalValue: '$x$',
      anchorBoxes: [{ pageIndex: 0, x: 120, y: 96, width: 12, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      triggerKind: 'inline-math'
    }
    const successfulPreview = applyRenderedSvgPages(
      applySourceLensPreviewDraft(rendered, {
        range,
        replacement: draft.value
      }),
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha xy Beta</text></svg>'
        }
      ]
    )
    const newerDraft = {
      ...draft,
      value: '$x$'
    }

    expect(
      hasSuccessfulSourceLensPreviewDraftForValue({
        state: successfulPreview,
        draft
      })
    ).toBe(true)
    expect(
      hasSuccessfulSourceLensPreviewDraftForValue({
        state: successfulPreview,
        draft: newerDraft
      })
    ).toBe(false)
  })

  test('does not apply stale external lens values over the latest local Monaco edit', () => {
    expect(
      shouldApplySourceLensExternalValue({
        modelValue: '$x$',
        externalValue: '$xy$',
        lastLocalValue: '$x$'
      })
    ).toBe(false)

    expect(
      shouldApplySourceLensExternalValue({
        modelValue: '$x$',
        externalValue: '$x$',
        lastLocalValue: '$x$'
      })
    ).toBe(false)

    expect(
      shouldApplySourceLensExternalValue({
        modelValue: '$x$',
        externalValue: '$z$',
        lastLocalValue: null
      })
    ).toBe(true)
  })
})
