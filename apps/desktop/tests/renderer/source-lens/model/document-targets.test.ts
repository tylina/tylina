import { describe, expect, test } from 'vitest'

import {
  applyDocumentTargetMoveIntent,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  applySourceLensPreviewDraft,
  createDocumentTargetMoveIntent,
  createEditorCompileWorkspace,
  createInitialEditorState
} from '../../../../../../packages/editor/src/editor/state'
import type { SourceLensDraft } from '../../../../../../packages/editor/src/source-lens/model'
import {
  createClosedSourceLensCommitTarget,
  createCodeTriggerSourceLensDraft,
  createDocumentTargetSourceLensDraft,
  createInlineMathTriggerSourceLensDraft,
  createInvisibleSourceTargetSourceLensDraft,
  createLabelAttachTargetSourceLensDraft,
  createLabelTriggerSourceLensDraft,
  createProviderCoarseTargetSourceLensDraft,
  createReferenceTriggerSourceLensDraft,
  createSourceLensDraftReplacement,
  shouldExitClosedSourceLensTarget
} from '../../../../../../packages/editor/src/source-lens/model'
import { restoreSourceLensAnchorSelection } from '../../../../../../packages/editor/src/source-lens/app-bridge'

import { createSourceRangeForOffsets } from './helpers'

describe('source lens document targets', () => {
  test('moves out after a closed lens when the provider repeats invisible or coarse source', () => {
    const source = 'Text\n\n\n== Title\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Text</text><text>Title</text></svg>'
      }
    ])
    const insertionOffset = 'Text\n\n'.length
    const insertionRange = createSourceRangeForOffsets(rendered, insertionOffset)
    const visualState = applySelectedRenderedPositions(
      applySelectedSourceRange(
        rendered,
        createSourceRangeForOffsets(rendered, source.indexOf('=='))
      ),
      [{ pageIndex: 0, x: 72, y: 120, height: 16, kind: 'text' }]
    )
    const draft = createCodeTriggerSourceLensDraft(visualState, { range: insertionRange })
    const editedDraft = draft && { ...draft, value: '#let x = 1' }

    expect(editedDraft).not.toBeNull()

    const commitTarget = createClosedSourceLensCommitTarget({
      draft: editedDraft as SourceLensDraft,
      replacement: createSourceLensDraftReplacement(editedDraft as SourceLensDraft),
      sourceRevision: rendered.workspace.sourceRevision + 1
    })
    const committedSource = 'Text\n\n#let x = 1\n== Title\n'
    const committed = createInitialEditorState(committedSource)
    const selectedSourceRange = createSourceRangeForOffsets(
      committed,
      insertionOffset + '#let x = 1'.length
    )
    const invisibleRange = createSourceRangeForOffsets(
      committed,
      insertionOffset,
      insertionOffset + '#let x = 1'.length + 1
    )

    expect(
      shouldExitClosedSourceLensTarget({
        commitTarget,
        sourceRevision: rendered.workspace.sourceRevision + 1,
        selectedSourceRange,
        target: {
          kind: 'invisibleSource',
          range: invisibleRange
        }
      })
    ).toBe(true)
    expect(
      shouldExitClosedSourceLensTarget({
        commitTarget,
        sourceRevision: rendered.workspace.sourceRevision + 1,
        selectedSourceRange,
        target: {
          kind: 'providerCoarse',
          range: invisibleRange
        }
      })
    ).toBe(true)
    expect(
      shouldExitClosedSourceLensTarget({
        commitTarget,
        sourceRevision: rendered.workspace.sourceRevision + 1,
        selectedSourceRange,
        target: {
          kind: 'visibleStructure',
          range: invisibleRange
        }
      })
    ).toBe(false)
    expect(
      shouldExitClosedSourceLensTarget({
        commitTarget,
        sourceRevision: rendered.workspace.sourceRevision + 1,
        selectedSourceRange: createSourceRangeForOffsets(committed, insertionOffset),
        target: {
          kind: 'invisibleSource',
          range: invisibleRange
        }
      })
    ).toBe(false)

    expect(
      shouldExitClosedSourceLensTarget({
        commitTarget,
        sourceRevision: rendered.workspace.sourceRevision + 1,
        selectedSourceRange: createSourceRangeForOffsets(
          committed,
          insertionOffset + 2
        ),
        target: {
          kind: 'invisibleSource',
          range: invisibleRange
        }
      })
    ).toBe(true)
  })

  test('retains the requested direction when leaving a repeated target', () => {
    const state = createInitialEditorState('#speaker-note[Note]')
    const draft = {
      range: createSourceRangeForOffsets(state, 0, '#speaker-note[Note]'.length),
      value: '#speaker-note[Note]',
      originalValue: '#speaker-note[Note]',
      anchorBoxes: [],
      sourceRevision: 0,
      triggerKind: 'invisible-source' as const
    }

    expect(createClosedSourceLensCommitTarget({
      draft,
      replacement: draft.value,
      sourceRevision: 0,
      exitDirection: 'left'
    })).toMatchObject({ offset: 0, exitDirection: 'left' })
  })

  test('restores provider-owned Lens exits to the requested target boundary', () => {
    const source = 'Before\n#speaker-note[Note]\nAfter'
    const state = createInitialEditorState(source)
    const range = createSourceRangeForOffsets(
      state,
      source.indexOf('#speaker-note'),
      source.indexOf('\nAfter')
    )
    const internal = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, range.start.offset + 5)
    )
    const draft = {
      range,
      value: source.slice(range.start.offset, range.end.offset),
      originalValue: source.slice(range.start.offset, range.end.offset),
      anchorBoxes: [],
      sourceRevision: 0,
      triggerKind: 'invisible-source' as const
    }

    expect(
      restoreSourceLensAnchorSelection(internal, draft, 'right')
        .selectedSourceRange?.start.offset
    ).toBe(range.end.offset)
    expect(
      restoreSourceLensAnchorSelection(internal, draft, 'left')
        .selectedSourceRange?.start.offset
    ).toBe(range.start.offset)
  })

  test('collapses an unchanged provider Lens exit to the requested target boundary', () => {
    const source = 'Before\n#pagebreak(weak: true)\nAfter'
    const state = createInitialEditorState(source)
    const start = source.indexOf('#pagebreak')
    const range = createSourceRangeForOffsets(state, start, source.indexOf('\nAfter'))
    const origin = createSourceRangeForOffsets(state, start - 1)
    const targetState = applyDocumentTargetMoveIntent(
      applySelectedSourceRange(state, origin),
      createDocumentTargetMoveIntent({
        candidateRange: range,
        direction: 'left',
        target: { kind: 'invisibleSource', range }
      })
    )!
    const draft = createInvisibleSourceTargetSourceLensDraft({
      ...targetState,
      compileStatus: 'success',
      documentInvisibleSourceTarget: {
        ...targetState.documentInvisibleSourceTarget!,
        anchorBoxes: [{ pageIndex: 0, x: 10, y: 20, width: 2, height: 16 }]
      }
    })!

    const restoredLeft = restoreSourceLensAnchorSelection(targetState, draft, 'left')
    const restoredRight = restoreSourceLensAnchorSelection(targetState, draft, 'right')

    expect(restoredLeft.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(state, range.start.offset)
    )
    expect(restoredLeft.documentInvisibleSourceTarget).toBeNull()
    expect(restoredRight.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(state, range.end.offset)
    )
    expect(restoredRight.documentInvisibleSourceTarget).toBeNull()
  })

  test('does not create a label trigger draft for a plain paragraph text caret', () => {
    const source = 'Before after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Before after.</text></svg>'
      }
    ])
    const offset = source.indexOf('after')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )

    expect(createLabelTriggerSourceLensDraft(selected)).toBeNull()
  })

  test('creates a label trigger draft after a provider-backed structure selection', () => {
    const source = '#rect(width: 40pt, height: 20pt)\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="20" height="20" /></svg>'
      }
    ])
    const start = source.indexOf('#rect')
    const end = source.indexOf('\n')
    const selected = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, start, end)),
      [{ pageIndex: 0, x: 72, y: 120, width: 40, height: 20 }]
    )

    expect(createLabelTriggerSourceLensDraft(selected)).toEqual({
      range: createSourceRangeForOffsets(rendered, end),
      value: ' <_>',
      originalValue: ' <_>',
      anchorBoxes: [{ pageIndex: 0, x: 72, y: 120, width: 40, height: 20 }],
      sourceRevision: rendered.workspace.sourceRevision,
      initialSelection: { start: 2, end: 3 },
      triggerKind: 'label'
    })
  })

  test('creates a label trigger draft from a provider-backed attach target at a text caret', () => {
    const source = '= Heading label target\nAfter.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Heading label target</text><text>After.</text></svg>'
      }
    ])
    const headingStart = source.indexOf('= Heading')
    const headingEnd = source.indexOf('\nAfter.')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, headingEnd)),
      [{ pageIndex: 0, x: 190, y: 96, height: 22, kind: 'text' }]
    )
    const labelTarget = {
      kind: 'visibleStructure' as const,
      range: createSourceRangeForOffsets(rendered, headingStart, headingEnd)
    }

    expect(createLabelAttachTargetSourceLensDraft(selected, labelTarget)).toEqual({
      range: createSourceRangeForOffsets(rendered, headingEnd),
      value: ' <_>',
      originalValue: ' <_>',
      anchorBoxes: [{ pageIndex: 0, x: 190, y: 96, width: 2, height: 22 }],
      sourceRevision: rendered.workspace.sourceRevision,
      initialSelection: { start: 2, end: 3 },
      triggerKind: 'label'
    })
    expect(createLabelAttachTargetSourceLensDraft(selected, null)).toBeNull()
    expect(
      createLabelAttachTargetSourceLensDraft(selected, {
        kind: 'text',
        range: createSourceRangeForOffsets(rendered, headingEnd)
      })
    ).toBeNull()
    expect(
      createLabelAttachTargetSourceLensDraft(selected, {
        kind: 'providerCoarse',
        range: createSourceRangeForOffsets(rendered, headingStart, headingEnd)
      })
    ).toBeNull()
  })

  test('does not create an inline math trigger draft for structure selections', () => {
    const source = '#rect(width: 40pt, height: 20pt)\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="20" height="20" /></svg>'
      }
    ])
    const offset = source.indexOf('rect')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 72, y: 120, height: 20, kind: 'element' }]
    )

    expect(createInlineMathTriggerSourceLensDraft(selected)).toBeNull()
    expect(createCodeTriggerSourceLensDraft(selected)).toBeNull()
    expect(createReferenceTriggerSourceLensDraft(selected)).toBeNull()
  })

  test('creates a source lens draft from a provider-backed invisible source target', () => {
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

    expect(invisibleTarget.documentInvisibleSourceTarget?.anchorBoxes).toEqual([
      { pageIndex: 0, x: 118, y: 96, width: 2, height: 16 }
    ])
    expect(createInvisibleSourceTargetSourceLensDraft(invisibleTarget)).toEqual({
      range: createSourceRangeForOffsets(rendered, setStart, setEnd),
      value: '#set text(red)',
      originalValue: '#set text(red)',
      anchorBoxes: [{ pageIndex: 0, x: 118, y: 96, width: 2, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      triggerKind: 'invisible-source'
    })
  })

  test('edits the exact provider-owned invisible range without hiding source suffixes', () => {
    const source = '#let x = 0\n== 标题\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>标题</text></svg>'
      }
    ])
    const letStart = source.indexOf('#let')
    const letEndWithNewline = source.indexOf('==')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, letStart)),
      [{ pageIndex: 0, x: 72, y: 96, height: 16, kind: 'text' }]
    )
    const invisibleTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, letStart),
          direction: 'down',
          target: {
            kind: 'invisibleSource',
            range: createSourceRangeForOffsets(rendered, letStart, letEndWithNewline)
          }
        })
      ) ?? selected

    const draft = createInvisibleSourceTargetSourceLensDraft(invisibleTarget)
    expect(draft).toMatchObject({
      value: '#let x = 0\n',
      originalValue: '#let x = 0\n',
      triggerKind: 'invisible-source'
    })

    const editedDraft = draft && { ...draft, value: '#let x = 1\n' }
    const previewed = editedDraft
      ? applySourceLensPreviewDraft(invisibleTarget, {
          sessionId: 1,
          range: editedDraft.range,
          replacement: createSourceLensDraftReplacement(editedDraft)
        })
      : invisibleTarget

    expect(createEditorCompileWorkspace(previewed).files[
      previewed.workspace.mainFilePath
    ]?.contents).toBe('#let x = 1\n== 标题\n')
  })

  test('does not create an invisible source lens draft without rendered positioning', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const invisibleTarget =
      applyDocumentTargetMoveIntent(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, setStart)),
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, setStart),
          direction: 'down',
          target: {
            kind: 'invisibleSource',
            range: createSourceRangeForOffsets(rendered, setStart, setEnd)
          }
        })
      ) ?? rendered

    expect(invisibleTarget.documentInvisibleSourceTarget?.anchorBoxes).toEqual([])
    expect(createInvisibleSourceTargetSourceLensDraft(invisibleTarget)).toBeNull()
  })

  test('creates a source-target lens draft from a provider-backed coarse target', () => {
    const source =
      '#show raw.where(block: true): it => rect(width: 100pt, height: 20pt, fill: rgb("#ddeeff"))\n```mermaid\ngraph TD\nA-->B\n```\nAfter.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="20"/><text>After.</text></svg>'
      }
    ])
    const rawStart = source.indexOf('```mermaid')
    const rawEnd = source.indexOf('\nAfter.')
    const rawTextOffset = source.indexOf('graph TD')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, rawTextOffset)),
      [{ pageIndex: 0, x: 64, y: 96, height: 16, kind: 'text' }]
    )
    const coarseTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, rawTextOffset),
          direction: 'down',
          target: {
            kind: 'providerCoarse',
            range: createSourceRangeForOffsets(rendered, rawStart, rawEnd)
          }
        })
      ) ?? selected
    const coarseBoxes = [{ pageIndex: 0, x: 72, y: 120, width: 100, height: 20 }]
    const withBoxes = applySelectedRenderedSelectionBoxes(coarseTarget, coarseBoxes)

    expect(coarseTarget.documentInvisibleSourceTarget).toBeNull()
    expect(coarseTarget.documentProviderCoarseTarget?.range).toEqual(
      createSourceRangeForOffsets(rendered, rawStart, rawEnd)
    )
    expect(createInvisibleSourceTargetSourceLensDraft(withBoxes)).toBeNull()
    expect(createProviderCoarseTargetSourceLensDraft(withBoxes)).toEqual({
      range: createSourceRangeForOffsets(rendered, rawStart, rawEnd),
      value: '```mermaid\ngraph TD\nA-->B\n```',
      originalValue: '```mermaid\ngraph TD\nA-->B\n```',
      anchorBoxes: coarseBoxes,
      sourceRevision: rendered.workspace.sourceRevision,
      triggerKind: 'provider-coarse'
    })
    expect(createDocumentTargetSourceLensDraft(withBoxes)?.triggerKind).toBe('provider-coarse')
  })

  test('creates a provider coarse source lens draft before remapped selection boxes arrive', () => {
    const source =
      '#show raw.where(block: true): it => rect(width: 100pt, height: 20pt, fill: rgb("#ddeeff"))\n```mermaid\ngraph TD\nA-->B\n```\nAfter.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="20"/><text>After.</text></svg>'
      }
    ])
    const rawStart = source.indexOf('```mermaid')
    const rawEnd = source.indexOf('\nAfter.')
    const rawTextOffset = source.indexOf('graph TD')
    const anchorBox = { pageIndex: 0, x: 64, y: 96, width: 2, height: 16 }
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, rawTextOffset)),
      [
        {
          pageIndex: anchorBox.pageIndex,
          x: anchorBox.x,
          y: anchorBox.y,
          height: anchorBox.height,
          kind: 'text'
        }
      ]
    )
    const coarseTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, rawTextOffset),
          direction: 'down',
          target: {
            kind: 'providerCoarse',
            range: createSourceRangeForOffsets(rendered, rawStart, rawEnd)
          }
        })
      ) ?? selected

    expect(coarseTarget.documentInvisibleSourceTarget).toBeNull()
    expect(coarseTarget.documentProviderCoarseTarget?.range).toEqual(
      createSourceRangeForOffsets(rendered, rawStart, rawEnd)
    )
    expect(coarseTarget.selectedRenderedSelectionBoxes).toEqual([])
    expect(createInvisibleSourceTargetSourceLensDraft(coarseTarget)).toBeNull()
    expect(createProviderCoarseTargetSourceLensDraft(coarseTarget)).toEqual({
      range: createSourceRangeForOffsets(rendered, rawStart, rawEnd),
      value: '```mermaid\ngraph TD\nA-->B\n```',
      originalValue: '```mermaid\ngraph TD\nA-->B\n```',
      anchorBoxes: [anchorBox],
      sourceRevision: rendered.workspace.sourceRevision,
      triggerKind: 'provider-coarse'
    })
    expect(createDocumentTargetSourceLensDraft(coarseTarget)?.triggerKind).toBe('provider-coarse')
  })
})
