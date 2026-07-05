import { describe, expect, test } from 'vitest'

import {
  applyDocumentStructureSelectionRange,
  applyDocumentTargetMoveIntent,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  applyRenderedSvgPages,
  createDocumentCaretMoveTargetRange,
  createDocumentTargetMoveIntent,
  createDocumentTargetMoveWorkspace,
  createEditorCompileWorkspace,
  createEditorCompileRequestKey,
  createInitialEditorState,
  canApplyDocumentTargetMoveResolution,
  markEditorCompiling,
  createSourceRangeForSelection,
  type EditorState
} from '../src/editor-state'

describe('document target feedback', () => {
  test('keeps the existing caret feedback when ArrowUp cannot leave the first line', () => {
    const source = 'Alpha\nBeta\n'
    const rendered = renderSource(source)
    const offset = source.indexOf('Alpha') + 'Al'.length
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, offset)),
      [{ pageIndex: 0, x: 90, y: 96, height: 16, kind: 'text' }]
    )

    const candidateRange = createDocumentCaretMoveTargetRange(selected, 'up')
    const intent = createDocumentTargetMoveIntent({
      candidateRange: candidateRange ?? sourceRange(selected, offset),
      direction: 'up',
      target: { kind: 'text', range: candidateRange ?? sourceRange(selected, offset) }
    })
    const nextState = applyDocumentTargetMoveIntent(selected, intent)

    expect(candidateRange).toEqual(selected.selectedSourceRange)
    expect(nextState?.selectedRenderedPositions).toEqual(selected.selectedRenderedPositions)
    expect(nextState?.selectedSourceRange).toEqual(selected.selectedSourceRange)
  })

  test('uses a boundary anchor when leaving a visible structure selection', () => {
    const source = '#rect()[test]\n'
    const rendered = renderSource(source)
    const structureStart = source.indexOf('#rect')
    const structureEnd = source.indexOf('\n')
    const structureRange = sourceRange(rendered, structureStart, structureEnd)
    const selectedStructure = applyDocumentStructureSelectionRange(rendered, structureRange, {
      fromDirection: 'right',
      range: sourceRange(rendered, structureStart)
    })
    const leaveStructureIntent = createDocumentTargetMoveIntent({
      candidateRange: sourceRange(rendered, structureStart),
      direction: 'left',
      target: { kind: 'visibleStructure', range: structureRange }
    })

    const boundaryState = applyDocumentTargetMoveIntent(
      selectedStructure,
      leaveStructureIntent
    )

    expect(boundaryState?.selectedSourceRange).toEqual(sourceRange(rendered, structureStart))
    expect(boundaryState?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(createEditorCompileWorkspace(boundaryState ?? selectedStructure).files[
      rendered.workspace.mainFilePath
    ]?.contents).toBe('\u00A0#rect()[test]\n')
  })

  test('selects a visible structure when moving from its boundary anchor into the structure', () => {
    const source = '#rect()[test]\n'
    const rendered = renderSource(source)
    const structureStart = source.indexOf('#rect')
    const structureEnd = source.indexOf('\n')
    const boundaryState =
      applyDocumentTargetMoveIntent(
        applySelectedSourceRange(rendered, sourceRange(rendered, structureStart)),
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, structureStart),
          direction: 'left',
          target: null
        })
      ) ?? rendered
    const structureRange = sourceRange(rendered, structureStart, structureEnd)
    const structureInterior = structureStart + '#'.length
    const enterStructureIntent = createDocumentTargetMoveIntent({
      candidateRange: sourceRange(rendered, structureInterior),
      direction: 'right',
      target: { kind: 'visibleStructure', range: structureRange }
    })

    const structureState = applyDocumentTargetMoveIntent(
      boundaryState,
      enterStructureIntent
    )

    expect(boundaryState.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(structureState?.selectedSourceRange).toEqual(structureRange)
    expect(structureState?.pendingSourcePatch).toBeNull()
  })

  test('continues navigation from a visible structure selection in every arrow direction', () => {
    const source = '#rect()[test]\n'
    const rendered = renderSource(source)
    const structureStart = source.indexOf('#rect')
    const structureEnd = source.indexOf('\n')
    const structureRange = sourceRange(rendered, structureStart, structureEnd)
    const selectedStructure =
      applyDocumentTargetMoveIntent(
        applySelectedSourceRange(rendered, sourceRange(rendered, structureStart)),
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, structureStart + '#'.length),
          direction: 'right',
          target: { kind: 'visibleStructure', range: structureRange }
        })
      ) ?? rendered

    expect(selectedStructure.selectedSourceRange).toEqual(structureRange)
    expect(selectedStructure.documentStructureSelectionReturnTarget).toEqual({
      fromDirection: 'right',
      range: sourceRange(rendered, structureStart)
    })

    for (const [direction, expectedOffset, expectedSource] of [
      ['left', structureStart, '\u00A0#rect()[test]\n'],
      ['up', structureStart, '\u00A0#rect()[test]\n'],
      ['right', structureEnd, '#rect()[test]\u00A0\n'],
      ['down', structureEnd, '#rect()[test]\u00A0\n']
    ] as const) {
      const candidateRange = createDocumentCaretMoveTargetRange(selectedStructure, direction)
      const moved =
        candidateRange &&
        applyDocumentTargetMoveIntent(
          selectedStructure,
          createDocumentTargetMoveIntent({
            candidateRange,
            direction,
            target: null
          })
        )

      expect(candidateRange).toEqual(sourceRange(rendered, expectedOffset))
      expect(moved?.selectedSourceRange).toEqual(sourceRange(rendered, expectedOffset))
      expect(moved?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
      expect(createEditorCompileWorkspace(moved ?? rendered).files[
        rendered.workspace.mainFilePath
      ]?.contents).toBe(expectedSource)
    }
  })

  test('keeps a vertical movement candidate on a visible structure boundary as an anchor target', () => {
    const source = '== 结构对象\n\n#rect(fill: blue)[test]\n'
    const rendered = renderSource(source)
    const emptyLineOffset = source.indexOf('\n\n') + 1
    const structureStart = source.indexOf('#rect')
    const emptyLineAnchor =
      applyDocumentTargetMoveIntent(
        applySelectedSourceRange(rendered, sourceRange(rendered, source.indexOf('对象'))),
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, emptyLineOffset),
          direction: 'down',
          target: null
        })
      ) ?? rendered
    const candidateRange = sourceRange(rendered, structureStart)
    const boundaryAnchor =
      applyDocumentTargetMoveIntent(
        emptyLineAnchor,
        createDocumentTargetMoveIntent({
          candidateRange,
          direction: 'down',
          target: null
        })
      ) ?? emptyLineAnchor

    expect(boundaryAnchor.selectedSourceRange).toEqual(candidateRange)
    expect(boundaryAnchor.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(createEditorCompileWorkspace(boundaryAnchor).files[
      rendered.workspace.mainFilePath
    ]?.contents).toBe('== 结构对象\n\n\u00A0#rect(fill: blue)[test]\n')
  })

  test('keeps fast repeated Down movement provider queries aligned while an anchor preview is pending', () => {
    const source = '== 结构对象\n\n#rect(fill: blue)[test]\n'
    const rendered = renderSource(source)
    const emptyLineOffset = source.indexOf('\n\n') + 1
    const emptyLineAnchor =
      applyDocumentTargetMoveIntent(
        applySelectedSourceRange(rendered, sourceRange(rendered, source.indexOf('对象'))),
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, emptyLineOffset),
          direction: 'down',
          target: null
        })
      ) ?? rendered
    const compilingAnchor = markEditorCompiling(emptyLineAnchor)
    const targetWorkspace = createDocumentTargetMoveWorkspace(compilingAnchor)
    const compileWorkspace = createEditorCompileWorkspace(compilingAnchor)

    expect(compilingAnchor.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(compilingAnchor.compileStatus).toBe('compiling')
    expect(targetWorkspace.files[targetWorkspace.mainFilePath]?.contents).toBe(source)
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      '== 结构对象\n\u00A0\n#rect(fill: blue)[test]\n'
    )
    expect(
      canApplyDocumentTargetMoveResolution(compilingAnchor, {
        requestKey: createEditorCompileRequestKey(compilingAnchor),
        workspace: targetWorkspace,
        previousRange: emptyLineAnchor.selectedSourceRange
      })
    ).toBe(true)
  })

  test('keeps feedback through heading Down Down into a visible structure boundary', () => {
    const source = '== 结构对象\n\n#rect(fill: blue)[test]\n'
    const rendered = renderSource(source)
    const headingOffset = source.indexOf('对象')
    const selectedHeading = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, headingOffset)),
      [{ pageIndex: 0, x: 120, y: 96, height: 24, kind: 'text' }]
    )
    const firstDownRange = createDocumentCaretMoveTargetRange(selectedHeading, 'down')
    const firstDown =
      firstDownRange &&
      applyDocumentTargetMoveIntent(
        selectedHeading,
        createDocumentTargetMoveIntent({
          candidateRange: firstDownRange,
          direction: 'down',
          target: null
        })
      )
    const compilingFirstDown = firstDown ? markEditorCompiling(firstDown) : null
    const secondDownRange =
      compilingFirstDown && createDocumentCaretMoveTargetRange(compilingFirstDown, 'down')
    const secondDown =
      compilingFirstDown &&
      secondDownRange &&
      applyDocumentTargetMoveIntent(
        compilingFirstDown,
        createDocumentTargetMoveIntent({
          candidateRange: secondDownRange,
          direction: 'down',
          target: null
        })
      )

    expect(firstDownRange).toEqual(sourceRange(rendered, source.indexOf('\n\n') + 1))
    expect(firstDown?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(secondDownRange).toEqual(sourceRange(rendered, source.indexOf('#rect')))
    expect(secondDown?.selectedSourceRange).toEqual(sourceRange(rendered, source.indexOf('#rect')))
    expect(secondDown?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(createEditorCompileWorkspace(secondDown ?? rendered).files[
      rendered.workspace.mainFilePath
    ]?.contents).toBe('== 结构对象\n\n\u00A0#rect(fill: blue)[test]\n')
  })

  test('uses placeholder as the final feedback target when movement leaves an anchor preview without a provider target', () => {
    const source = '== 结构对象\n\n#rect(fill: blue)[test]\n'
    const rendered = renderSource(source)
    const emptyLineOffset = source.indexOf('\n\n') + 1
    const structureStart = source.indexOf('#rect')
    const emptyLineAnchor =
      applyDocumentTargetMoveIntent(
        applySelectedSourceRange(rendered, sourceRange(rendered, source.indexOf('对象'))),
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, emptyLineOffset),
          direction: 'down',
          target: null
        })
      ) ?? rendered
    const compilingAnchor = markEditorCompiling(emptyLineAnchor)
    const structureBoundaryIntent = createDocumentTargetMoveIntent({
      candidateRange: sourceRange(rendered, structureStart),
      direction: 'down',
      target: null
    })

    const nextState = applyDocumentTargetMoveIntent(
      compilingAnchor,
      structureBoundaryIntent
    )

    expect(nextState?.selectedSourceRange).toEqual(sourceRange(rendered, structureStart))
    expect(nextState?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(createEditorCompileWorkspace(nextState ?? compilingAnchor).files[
      rendered.workspace.mainFilePath
    ]?.contents).toBe('== 结构对象\n\n\u00A0#rect(fill: blue)[test]\n')
  })

  test('treats empty rendered positions for placeholder anchor as a resolver miss', () => {
    const source = '== 结构对象\n\n#rect(fill: blue)[test]\n'
    const rendered = renderSource(source)
    const structureStart = source.indexOf('#rect')
    const anchorState =
      applyDocumentTargetMoveIntent(
        applySelectedSourceRange(rendered, sourceRange(rendered, structureStart)),
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, structureStart),
          direction: 'down',
          target: null
        })
      ) ?? rendered
    const previewedAnchor = applyRenderedSvgPages(markEditorCompiling(anchorState), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])

    const failed = applySelectedRenderedPositions(previewedAnchor, [])

    expect(previewedAnchor.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(failed.pendingSourcePatch).toBeNull()
    expect(failed.source).toBe(rendered.source)
    expect(failed.workspace.files[failed.workspace.mainFilePath]?.contents).toBe(
      rendered.source
    )
    expect(failed.selectedSourceRange).toEqual(sourceRange(rendered, structureStart))
    expect(failed.selectedRenderedPositions).toEqual([])
    expect(failed.compileStatus).toBe('failed')
    expect(failed.compileError).toContain('DocumentTarget placeholder anchor failed')
    expect(failed.compileError).toContain('no rendered text caret')
  })
})

function renderSource(source: string): EditorState {
  return applyRenderedSvgPages(createInitialEditorState(source), [
    {
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }
  ])
}

function sourceRange(
  state: EditorState,
  startOffset: number,
  endOffset = startOffset
): NonNullable<EditorState['selectedSourceRange']> {
  const range = createSourceRangeForSelection({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    selection: {
      start: startOffset,
      end: endOffset
    }
  })

  if (!range) {
    throw new Error(`Invalid test source range: ${startOffset}..${endOffset}`)
  }

  return range
}
