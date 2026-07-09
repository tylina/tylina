import { describe, expect, test } from 'vitest'

import {
  applyDocumentBackspace,
  applyDocumentCaretMappingResult,
  applyDocumentDeletionTargetResolution,
  applyDocumentStructureSelectionRange,
  applyDocumentTextInput,
  applyDocumentTargetMoveIntent,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  applyRenderedSvgPages,
  createDocumentDeletionTargetContext,
  createDocumentDeletionTargetProbeRange,
  createDocumentCaretMoveTargetRange,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveIntent,
  createDocumentTargetMoveWorkspace,
  createEditorCompileWorkspace,
  createEditorCompileRequestKey,
  createInitialEditorState,
  canApplyDocumentTargetMoveResolution,
  markEditorCompiling,
  createSourceRangeForSelection,
  type EditorState
} from '../../../src/renderer/src/editor/state'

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

  test('does not replace a no-op first-line ArrowUp with a placeholder anchor after a provider miss', () => {
    const source = 'Alpha\nBeta\n'
    const rendered = renderSource(source)
    const offset = source.indexOf('Alpha') + 'Al'.length
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, offset)),
      [{ pageIndex: 0, x: 90, y: 96, height: 16, kind: 'text' }]
    )
    const candidateRange = createDocumentCaretMoveTargetRange(selected, 'up')

    const nextState =
      candidateRange &&
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange,
          direction: 'up',
          target: null
        })
      )

    expect(candidateRange).toEqual(selected.selectedSourceRange)
    expect(nextState).toBe(selected)
    expect(nextState?.pendingSourcePatch).toBeNull()
    expect(nextState?.selectedRenderedPositions).toEqual(selected.selectedRenderedPositions)
  })

  test('moves upward through consecutive leading blank lines', () => {
    const source = '\n\n= Tylina\n'
    const rendered = renderSource(source)
    const headingOffset = source.indexOf('Tylina') + 'Tyl'.length
    const selectedHeading = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, headingOffset)),
      [{ pageIndex: 0, x: 96, y: 96, height: 24, kind: 'text' }]
    )

    const firstUpRange = createDocumentCaretMoveTargetRange(selectedHeading, 'up')
    const firstUp =
      firstUpRange &&
      applyDocumentTargetMoveIntent(
        selectedHeading,
        createDocumentTargetMoveIntent({
          candidateRange: firstUpRange,
          direction: 'up',
          target: null
        })
      )
    const secondUpRange = firstUp && createDocumentCaretMoveTargetRange(firstUp, 'up')
    const secondUp =
      firstUp &&
      secondUpRange &&
      applyDocumentTargetMoveIntent(
        firstUp,
        createDocumentTargetMoveIntent({
          candidateRange: secondUpRange,
          direction: 'up',
          target: null
        })
      )

    expect(firstUpRange).toEqual(sourceRange(rendered, 1))
    expect(firstUp?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(createEditorCompileWorkspace(firstUp ?? rendered).files[
      rendered.workspace.mainFilePath
    ]?.contents).toBe('\n\u00A0\n= Tylina\n')
    expect(secondUpRange).toEqual(sourceRange(rendered, 0))
    expect(secondUp?.selectedSourceRange).toEqual(sourceRange(rendered, 0))
    expect(secondUp?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(createEditorCompileWorkspace(secondUp ?? rendered).files[
      rendered.workspace.mainFilePath
    ]?.contents).toBe('\u00A0\n\n= Tylina\n')
  })

  test('clears an anchor preview when a document click resolves to the current source range', () => {
    const source = 'Alpha\nBeta\n'
    const rendered = renderSource(source)
    const offset = source.indexOf('Alpha') + 'Al'.length
    const anchorOffset = offset + 1
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, offset)),
      [{ pageIndex: 0, x: 90, y: 96, height: 16, kind: 'text' }]
    )
    const anchorState =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, anchorOffset),
          direction: 'right',
          target: null
        })
      ) ?? selected

    const clickedState = applySelectedSourceRange(anchorState, sourceRange(rendered, anchorOffset))

    expect(anchorState.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(clickedState.pendingSourcePatch).toBeNull()
    expect(clickedState.selectedSourceRange).toEqual(sourceRange(rendered, anchorOffset))
  })

  test('uses placeholder anchor after Backspace returns to a visible structure boundary', () => {
    const source = 'd#rect()[text]\n'
    const rendered = renderSource(source)
    const afterInsertedCharacter = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, 1)),
      [{ pageIndex: 0, x: 80, y: 96, height: 16, kind: 'text' }]
    )

    const backspaced = applyDocumentBackspace(afterInsertedCharacter)
    const resolved = applyDocumentCaretMappingResult(backspaced, {
      kind: 'target',
      target: null
    })

    expect(backspaced.source).toBe('#rect()[text]\n')
    expect(backspaced.selectedSourceRange).toEqual(sourceRange(backspaced, 0))
    expect(backspaced.pendingSourcePatch?.kind).not.toBe('document-anchor-preview')
    expect(resolved.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(resolved.selectedSourceRange).toEqual(sourceRange(resolved, 0))
    expect(createEditorCompileWorkspace(resolved).files[
      resolved.workspace.mainFilePath
    ]?.contents).toBe('\u00A0#rect()[text]\n')
  })

  test('uses a boundary anchor when leaving a visible structure selection', () => {
    const source = '#rect()[test]\n'
    const rendered = renderSource(source)
    const structureStart = source.indexOf('#rect')
    const structureEnd = source.indexOf('\n')
    const structureRange = sourceRange(rendered, structureStart, structureEnd)
    const selectedStructure = applyDocumentStructureSelectionRange(rendered, structureRange, {
      enteredByDirection: 'right',
      originKind: 'placeholder-anchor',
      originRange: sourceRange(rendered, structureStart)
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
      enteredByDirection: 'right',
      originKind: 'text-caret',
      originRange: sourceRange(rendered, structureStart)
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

  test('records the actual caret before a structure selection instead of guessing from structure edges', () => {
    const source = 'Above caret\n#rect(fill: blue)[test]\nAfter.\n'
    const rendered = renderSource(source)
    const previousCaret = source.indexOf('caret')
    const structureStart = source.indexOf('#rect')
    const structureEnd = source.indexOf('\nAfter.')
    const structureRange = sourceRange(rendered, structureStart, structureEnd)
    const selected = applyDocumentTargetMoveIntent(
      applySelectedSourceRange(rendered, sourceRange(rendered, previousCaret)),
      createDocumentTargetMoveIntent({
        candidateRange: sourceRange(rendered, structureStart + '#'.length),
        direction: 'down',
        target: { kind: 'visibleStructure', range: structureRange }
      })
    )

    expect(selected?.selectedSourceRange).toEqual(structureRange)
    expect(selected?.documentStructureSelectionReturnTarget).toEqual({
      enteredByDirection: 'down',
      originKind: 'text-caret',
      originRange: sourceRange(rendered, previousCaret)
    })
  })

  test('restores the origin caret when the provider repeats the same structure on the opposite move', () => {
    const source = '#rect(fill: blue)[test] after\n'
    const rendered = renderSource(source)
    const structureStart = source.indexOf('#rect')
    const structureEnd = source.indexOf(' after')
    const structureRange = sourceRange(rendered, structureStart, structureEnd)
    const originRange = sourceRange(rendered, structureEnd)
    const selected =
      applyDocumentTargetMoveIntent(
        applySelectedSourceRange(rendered, originRange),
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, structureEnd - 1),
          direction: 'left',
          target: { kind: 'visibleStructure', range: structureRange }
        })
      ) ?? rendered

    const restored = applyDocumentTargetMoveIntent(
      selected,
      createDocumentTargetMoveIntent({
        candidateRange: originRange,
        direction: 'right',
        target: { kind: 'visibleStructure', range: structureRange }
      })
    )

    expect(selected.documentStructureSelectionReturnTarget).toEqual({
      enteredByDirection: 'left',
      originKind: 'text-caret',
      originRange
    })
    expect(restored?.selectedSourceRange).toEqual(originRange)
    expect(restored?.pendingSourcePatch).toBeNull()
    expect(restored?.documentStructureSelectionReturnTarget).toBeNull()
  })

  test('passes selected structure context only when movement should enter inner editable text', () => {
    const source = '#figure(rect(), caption: [Caption]) <label>\nAfter.\n'
    const rendered = renderSource(source)
    const structureStart = source.indexOf('#figure')
    const structureEnd = source.indexOf('\nAfter.')
    const captionStart = source.indexOf('Caption')
    const captionEnd = captionStart + 'Caption'.length
    const structureRange = sourceRange(rendered, structureStart, structureEnd)

    for (const direction of ['left', 'right', 'up', 'down'] as const) {
      const selectedStructure = applyDocumentStructureSelectionRange(rendered, structureRange, {
        enteredByDirection: direction,
        originKind: 'text-caret',
        originRange: sourceRange(
          rendered,
          direction === 'left' || direction === 'up' ? structureEnd : structureStart
        )
      })

      expect(createDocumentTargetMoveContext(selectedStructure, direction)).toEqual({
        selectedStartOffset: structureStart,
        selectedEndOffset: structureEnd,
        originStartOffset:
          direction === 'left' || direction === 'up' ? structureEnd : structureStart,
        originEndOffset:
          direction === 'left' || direction === 'up' ? structureEnd : structureStart,
        direction
      })
    }

    const selectedFromInnerCaptionStart = applyDocumentStructureSelectionRange(
      rendered,
      structureRange,
      {
        enteredByDirection: 'left',
        originKind: 'text-caret',
        originRange: sourceRange(rendered, captionStart)
      }
    )
    const selectedFromInnerCaptionEnd = applyDocumentStructureSelectionRange(
      rendered,
      structureRange,
      {
        enteredByDirection: 'right',
        originKind: 'text-caret',
        originRange: sourceRange(rendered, captionEnd)
      }
    )

    expect(createDocumentTargetMoveContext(selectedFromInnerCaptionStart, 'left')).toEqual({
      selectedStartOffset: structureStart,
      selectedEndOffset: structureEnd,
      originStartOffset: captionStart,
      originEndOffset: captionStart,
      direction: 'left'
    })
    expect(createDocumentCaretMoveTargetRange(selectedFromInnerCaptionStart, 'left')).toEqual(
      sourceRange(rendered, structureStart)
    )
    expect(createDocumentCaretMoveTargetRange(selectedFromInnerCaptionStart, 'right')).toEqual(
      sourceRange(rendered, captionStart)
    )
    expect(createDocumentTargetMoveContext(selectedFromInnerCaptionEnd, 'right')).toEqual({
      selectedStartOffset: structureStart,
      selectedEndOffset: structureEnd,
      originStartOffset: captionEnd,
      originEndOffset: captionEnd,
      direction: 'right'
    })
    expect(createDocumentCaretMoveTargetRange(selectedFromInnerCaptionEnd, 'right')).toEqual(
      sourceRange(rendered, structureEnd)
    )
    expect(createDocumentCaretMoveTargetRange(selectedFromInnerCaptionEnd, 'left')).toEqual(
      sourceRange(rendered, captionEnd)
    )

    const selectedStructure = applyDocumentStructureSelectionRange(rendered, structureRange, {
      enteredByDirection: 'right',
      originKind: 'text-caret',
      originRange: sourceRange(rendered, structureStart)
    })
    const textCaretState = applyDocumentTargetMoveIntent(
      selectedStructure,
      createDocumentTargetMoveIntent({
        candidateRange: sourceRange(rendered, structureEnd),
        direction: 'right',
        target: { kind: 'text', range: sourceRange(rendered, captionStart) }
      })
    )

    expect(textCaretState?.selectedSourceRange).toEqual(sourceRange(rendered, captionStart))
    expect(textCaretState?.pendingSourcePatch).toBeNull()
    expect(textCaretState?.documentStructureSelectionReturnTarget).toBeNull()
  })

  test('uses the structure end anchor after moving down past the last editable text in a multiline figure', () => {
    const source = `#figure(
  rect(width: 80pt, height: 28pt, fill: rgb("#dbeafe"))[Figure text],
  caption: [中英文 figure caption],
) <fig:demo>
After figure.
`
    const rendered = renderSource(source)
    const structureStart = source.indexOf('#figure(')
    const structureEnd = source.indexOf('\nAfter figure.')
    const captionEnd = source.indexOf(' caption') + ' caption'.length
    const structureRange = sourceRange(rendered, structureStart, structureEnd)
    const selectedFromCaptionEnd = applyDocumentStructureSelectionRange(
      rendered,
      structureRange,
      {
        enteredByDirection: 'down',
        originKind: 'text-caret',
        originRange: sourceRange(rendered, captionEnd)
      }
    )
    const candidateRange = createDocumentCaretMoveTargetRange(selectedFromCaptionEnd, 'down')
    const movedPastFigure =
      candidateRange &&
      applyDocumentTargetMoveIntent(
        selectedFromCaptionEnd,
        createDocumentTargetMoveIntent({
          candidateRange,
          direction: 'down',
          target: null
        })
      )

    expect(createDocumentTargetMoveContext(selectedFromCaptionEnd, 'down')).toEqual({
      selectedStartOffset: structureStart,
      selectedEndOffset: structureEnd,
      originStartOffset: captionEnd,
      originEndOffset: captionEnd,
      direction: 'down'
    })
    expect(candidateRange).toEqual(sourceRange(rendered, structureEnd))
    expect(movedPastFigure?.selectedSourceRange).toEqual(sourceRange(rendered, structureEnd))
    expect(movedPastFigure?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(createEditorCompileWorkspace(movedPastFigure ?? rendered).files[
      rendered.workspace.mainFilePath
    ]?.contents).toBe(source.replace('\nAfter figure.', '\u00A0\nAfter figure.'))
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

  test('uses canonical draft source for provider queries while a text-input anchor preview is pending', () => {
    const source = 'English Typst preview sample.\n#let x = 1\n'
    const rendered = renderSource(source)
    const paragraphEnd = source.indexOf('\n#let')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, paragraphEnd)),
      [{ pageIndex: 0, x: 240, y: 96, height: 16, kind: 'text' }]
    )
    const firstSpace = applyDocumentTextInput(selected, ' ')
    const secondSpace = applyDocumentTextInput(firstSpace, ' ')
    const targetWorkspace = createDocumentTargetMoveWorkspace(secondSpace)
    const compileWorkspace = createEditorCompileWorkspace(secondSpace)

    expect(secondSpace.source).toBe('English Typst preview sample.  \n#let x = 1\n')
    expect(secondSpace.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(targetWorkspace.files[targetWorkspace.mainFilePath]?.contents).toBe(
      secondSpace.source
    )
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      'English Typst preview sample.  \u00A0\n#let x = 1\n'
    )

    const firstEnter = applyDocumentTextInput(selected, '\n')
    const secondEnter = applyDocumentTextInput(firstEnter, '\n')
    const enterTargetWorkspace = createDocumentTargetMoveWorkspace(secondEnter)
    const enterCompileWorkspace = createEditorCompileWorkspace(secondEnter)

    expect(secondEnter.source).toBe('English Typst preview sample.\n\n\n#let x = 1\n')
    expect(secondEnter.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(enterTargetWorkspace.files[enterTargetWorkspace.mainFilePath]?.contents).toBe(
      secondEnter.source
    )
    expect(enterCompileWorkspace.files[enterCompileWorkspace.mainFilePath]?.contents).toBe(
      'English Typst preview sample.\n\n\u00A0\n#let x = 1\n'
    )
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

  test('keeps document feedback when movement lands on provider-backed invisible source', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = renderSource(source)
    const alphaOffset = source.indexOf('Alpha') + 'Alpha'.length
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, alphaOffset)),
      [{ pageIndex: 0, x: 90, y: 96, height: 16, kind: 'text' }]
    )

    const invisibleState = applyDocumentTargetMoveIntent(
      selected,
      createDocumentTargetMoveIntent({
        candidateRange: sourceRange(rendered, setStart),
        direction: 'down',
        target: { kind: 'invisibleSource', range: sourceRange(rendered, setStart, setEnd) }
      })
    )

    expect(invisibleState).not.toBeNull()
    expect(invisibleState?.selectedSourceRange).toEqual(sourceRange(rendered, setStart, setEnd))
    expect(invisibleState?.documentInvisibleSourceTarget).toEqual({
      enteredByDirection: 'down',
      range: sourceRange(rendered, setStart, setEnd),
      returnRange: sourceRange(rendered, setStart),
      anchorBoxes: [{ pageIndex: 0, x: 90, y: 96, width: 2, height: 16 }]
    })
    expect(invisibleState?.pendingSourcePatch).toBeNull()
    expect(invisibleState?.selectedRenderedPositions).toEqual([])
    expect(invisibleState?.selectedRenderedSelectionBoxes).toEqual([])
  })

  test('keeps provider coarse feedback semantic while sharing source lens behavior', () => {
    const source = '#unknown-package-rendered-output[Coarse text]\nAfter.\n'
    const rendered = renderSource(source)
    const coarseStart = source.indexOf('#unknown')
    const coarseEnd = source.indexOf('\nAfter.')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, source.indexOf('After'))),
      [{ pageIndex: 0, x: 90, y: 120, height: 16, kind: 'text' }]
    )

    const coarseState = applyDocumentTargetMoveIntent(
      selected,
      createDocumentTargetMoveIntent({
        candidateRange: sourceRange(rendered, coarseStart),
        direction: 'up',
        target: { kind: 'providerCoarse', range: sourceRange(rendered, coarseStart, coarseEnd) }
      })
    )

    expect(coarseState?.selectedSourceRange).toEqual(
      sourceRange(rendered, coarseStart, coarseEnd)
    )
    expect(coarseState?.documentStructureSelectionReturnTarget).toBeNull()
    expect(coarseState?.documentInvisibleSourceTarget).toBeNull()
    expect(coarseState?.documentProviderCoarseTarget).toEqual({
      enteredByDirection: 'up',
      range: sourceRange(rendered, coarseStart, coarseEnd),
      returnRange: sourceRange(rendered, coarseStart),
      anchorBoxes: [{ pageIndex: 0, x: 90, y: 120, width: 2, height: 16 }]
    })
    expect(coarseState?.pendingSourcePatch).toBeNull()

    const boxedCoarseState =
      coarseState &&
      applySelectedRenderedSelectionBoxes(coarseState, [
        { pageIndex: 0, x: 80, y: 96, width: 120, height: 20 }
      ])

    expect(boxedCoarseState?.documentProviderCoarseTarget).toEqual(
      coarseState?.documentProviderCoarseTarget
    )
    expect(boxedCoarseState?.selectedRenderedSelectionBoxes).toEqual([
      { pageIndex: 0, x: 80, y: 96, width: 120, height: 20 }
    ])
  })

  test('selects provider-backed visible structure before Backspace deletes source characters', () => {
    const source = 'Alpha #rect()[Box]Beta\n'
    const rendered = renderSource(source)
    const structureStart = source.indexOf('#rect')
    const structureEnd = source.indexOf('Beta')
    const betaStart = source.indexOf('Beta')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, betaStart)),
      [{ pageIndex: 0, x: 160, y: 96, height: 16, kind: 'text' }]
    )
    const probeRange = createDocumentDeletionTargetProbeRange(selected, 'backspace')
    const context = createDocumentDeletionTargetContext(selected, 'backspace')

    const resolved = applyDocumentDeletionTargetResolution(selected, 'backspace', {
      kind: 'visibleStructure',
      range: sourceRange(rendered, structureStart, structureEnd)
    })

    expect(probeRange).toEqual(sourceRange(rendered, structureEnd - 1))
    expect(context).toEqual({
      selectedStartOffset: betaStart,
      selectedEndOffset: betaStart,
      originStartOffset: null,
      originEndOffset: null,
      direction: 'left',
      intent: 'delete'
    })
    expect(resolved.source).toBe(source)
    expect(resolved.selectedSourceRange).toEqual(
      sourceRange(rendered, structureStart, structureEnd)
    )
    expect(resolved.selectedRenderedPositions).toEqual([])
    expect(resolved.documentStructureSelectionReturnTarget).toEqual({
      enteredByDirection: 'left',
      originKind: 'text-caret',
      originRange: sourceRange(rendered, betaStart)
    })
  })

  test('keeps provider-backed invisible source visible before Delete edits source', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = renderSource(source)
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, setStart)),
      [{ pageIndex: 0, x: 90, y: 96, height: 16, kind: 'text' }]
    )
    const probeRange = createDocumentDeletionTargetProbeRange(selected, 'delete')
    const context = createDocumentDeletionTargetContext(selected, 'delete')

    const resolved = applyDocumentDeletionTargetResolution(selected, 'delete', {
      kind: 'invisibleSource',
      range: sourceRange(rendered, setStart, setEnd)
    })

    expect(probeRange).toEqual(sourceRange(rendered, setStart + '#'.length))
    expect(context).toEqual({
      selectedStartOffset: setStart,
      selectedEndOffset: setStart,
      originStartOffset: null,
      originEndOffset: null,
      direction: 'right',
      intent: 'delete'
    })
    expect(resolved.source).toBe(source)
    expect(resolved.selectedSourceRange).toEqual(sourceRange(rendered, setStart, setEnd))
    expect(resolved.documentInvisibleSourceTarget).toEqual({
      enteredByDirection: 'right',
      range: sourceRange(rendered, setStart, setEnd),
      returnRange: sourceRange(rendered, setStart),
      anchorBoxes: [{ pageIndex: 0, x: 90, y: 96, width: 2, height: 16 }]
    })
  })

  test('allows arrow movement to leave an invisible source target through its boundary', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = renderSource(source)
    const alphaOffset = source.indexOf('Alpha') + 'Alpha'.length
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, sourceRange(rendered, alphaOffset)),
      [{ pageIndex: 0, x: 90, y: 96, height: 16, kind: 'text' }]
    )
    const invisibleState =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, setStart),
          direction: 'down',
          target: { kind: 'invisibleSource', range: sourceRange(rendered, setStart, setEnd) }
        })
      ) ?? selected

    const candidateRange = createDocumentCaretMoveTargetRange(invisibleState, 'down')
    const movedOut =
      candidateRange &&
      applyDocumentTargetMoveIntent(
        invisibleState,
        createDocumentTargetMoveIntent({
          candidateRange,
          direction: 'down',
          target: null
        })
      )

    expect(candidateRange).toEqual(sourceRange(rendered, source.indexOf('Beta')))
    expect(movedOut?.documentInvisibleSourceTarget).toBeNull()
    expect(movedOut?.selectedSourceRange).toEqual(sourceRange(rendered, source.indexOf('Beta')))
    expect(movedOut?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(createEditorCompileWorkspace(movedOut ?? invisibleState).files[
      rendered.workspace.mainFilePath
    ]?.contents).toBe('Alpha\n#set text(red)\n\u00A0Beta\n')
  })

  test('clears invisible source feedback when document click resolves to text', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = renderSource(source)
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const betaOffset = source.indexOf('Beta') + 'Be'.length
    const invisibleState =
      applyDocumentTargetMoveIntent(
        applySelectedSourceRange(rendered, sourceRange(rendered, source.indexOf('Alpha'))),
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, setStart),
          direction: 'down',
          target: { kind: 'invisibleSource', range: sourceRange(rendered, setStart, setEnd) }
        })
      ) ?? rendered

    const clickedText = applySelectedSourceRange(
      invisibleState,
      sourceRange(rendered, betaOffset)
    )

    expect(invisibleState.documentInvisibleSourceTarget).not.toBeNull()
    expect(clickedText.documentInvisibleSourceTarget).toBeNull()
    expect(clickedText.selectedSourceRange).toEqual(sourceRange(rendered, betaOffset))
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
