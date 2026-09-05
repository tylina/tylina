import { describe, expect, test } from 'vitest'

import {
  applyDocumentTargetMoveIntent,
  applyResolvedDocumentSelectionMove,
  applyDocumentStructureSelectionReturnMove,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createDocumentCaretMoveTargetRange,
  createDocumentTargetMoveIntent,
  createEditorCompileWorkspace,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { readWorkspaceMainSource } from '../../../../../packages/editor/src/editor/workspace-source'
import { createDocumentTargetSourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'

describe('document target boundary matrix', () => {
  test.each([
    '$x + y$',
    '#rect(width: 20pt, height: 10pt)',
    '#box[]'
  ])('%s\n<caret> --Left--> visual end anchor', (expression) => {
    const source = `${expression}\n`
    const rendered = renderSource(source)
    const afterLineBreak = source.length
    const selected = selectCaret(rendered, afterLineBreak)
    const candidateRange = createDocumentCaretMoveTargetRange(selected, 'left')

    expect(candidateRange).toEqual(sourceRange(rendered, expression.length))
    const anchored = candidateRange && applyDocumentTargetMoveIntent(
      selected,
      createDocumentTargetMoveIntent({
        candidateRange,
        direction: 'left',
        target: placeholderTarget(candidateRange)
      })
    )

    expectFeedback(anchored, 'anchor')
    expect(anchored?.selectedSourceRange).toEqual(sourceRange(rendered, expression.length))
    expect(readCompileSource(anchored ?? rendered)).toBe(`${expression}\u00A0\n`)
  })

  test.each([
    '$x + y$',
    '#rect(width: 20pt, height: 10pt)',
    '#box[]'
  ])('moving to either outer boundary of %s produces a visual anchor', (expression) => {
    const source = `Text ${expression} tail\n`
    const rendered = renderSource(source)
    const start = source.indexOf(expression)
    const end = start + expression.length

    for (const [previousOffset, offset, direction] of [
      [start - 1, start, 'right'],
      [end + 1, end, 'left']
    ] as const) {
      const boundaryRange = sourceRange(rendered, offset)
      const anchored = applyDocumentTargetMoveIntent(
        selectCaret(rendered, previousOffset),
        createDocumentTargetMoveIntent({
          candidateRange: boundaryRange,
          direction,
          target: placeholderTarget(boundaryRange)
        })
      )

      expectFeedback(anchored, 'anchor')
      expect(anchored?.selectedSourceRange).toEqual(sourceRange(rendered, offset))
      expect(createDocumentTargetSourceLensDraft(anchored ?? rendered)).toBeNull()
    }
  })

  test.each([
    ['== Title', 'heading'],
    ['#rect(width: 20pt, height: 10pt)', 'shape']
  ])('blank line\n<caret>%s resolves as a complete visual %s selection', (
    expression,
    _label
  ) => {
    const source = `Before\n\n${expression}\nAfter\n`
    const rendered = renderSource(source)
    const start = source.indexOf(expression)
    const end = start + expression.length
    const selected = selectCaret(rendered, start - 1)
    const structureRange = sourceRange(rendered, start, end)
    const resolved = applyDocumentTargetMoveIntent(
      selected,
      createDocumentTargetMoveIntent({
        candidateRange: sourceRange(rendered, start),
        direction: 'down',
        target: { kind: 'visibleStructure', range: structureRange }
      })
    )

    expectFeedback(resolved, 'visible-selection')
    expect(resolved?.selectedSourceRange).toEqual(structureRange)
    expect(createDocumentTargetSourceLensDraft(resolved ?? rendered)).toBeNull()
  })

  test('visible interior movement selects the structure, then its exterior is an anchor', () => {
    const expression = '#rect(width: 20pt, height: 10pt)'
    const source = `Text ${expression}\n`
    const rendered = renderSource(source)
    const start = source.indexOf(expression)
    const end = start + expression.length
    const startRange = sourceRange(rendered, start)
    const boundaryAnchor = applyDocumentTargetMoveIntent(
      selectCaret(rendered, start - 1),
      createDocumentTargetMoveIntent({
        candidateRange: startRange,
        direction: 'right',
        target: placeholderTarget(startRange)
      })
    ) ?? rendered
    const selected = applyDocumentTargetMoveIntent(
      boundaryAnchor,
      createDocumentTargetMoveIntent({
        candidateRange: sourceRange(rendered, start + 1),
        direction: 'right',
        target: {
          kind: 'visibleStructure',
          range: sourceRange(rendered, start, end)
        }
      })
    )

    expectFeedback(boundaryAnchor, 'anchor')
    expectFeedback(selected, 'visible-selection')

    const endRange = sourceRange(rendered, end)
    const exterior = selected && applyDocumentTargetMoveIntent(
      selected,
      createDocumentTargetMoveIntent({
        candidateRange: endRange,
        direction: 'right',
        target: placeholderTarget(endRange)
      })
    )
    expectFeedback(exterior, 'anchor')
    expect(exterior?.selectedSourceRange).toEqual(sourceRange(rendered, end))
  })

  test.each(['*text*', '_text_'])(
    '%s content-end Right selects the pair, then Right exits instead of looping',
    (expression) => {
      const rendered = renderSource(`${expression}\n`)
      const contentEnd = expression.length - 1
      const pairRange = sourceRange(rendered, 0, expression.length)
      const candidateRange = createDocumentCaretMoveTargetRange(
        selectCaret(rendered, contentEnd),
        'right'
      )!
      const selected = applyDocumentTargetMoveIntent(
        selectCaret(rendered, contentEnd),
        createDocumentTargetMoveIntent({
          candidateRange,
          direction: 'right',
          target: { kind: 'visibleStructure', range: pairRange }
        })
      )!

      expectFeedback(selected, 'visible-selection')
      expect(selected.documentStructureSelectionReturnTarget?.originRange).toEqual(
        sourceRange(rendered, contentEnd)
      )
      expect(applyDocumentStructureSelectionReturnMove(selected, 'right')).toBeNull()
      expect(applyDocumentStructureSelectionReturnMove(selected, 'left')?.selectedSourceRange)
        .toEqual(sourceRange(rendered, contentEnd))

      const exitCandidate = createDocumentCaretMoveTargetRange(selected, 'right')!
      const exited = applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: exitCandidate,
          direction: 'right',
          target: placeholderTarget(exitCandidate)
        })
      )
      expectFeedback(exited, 'anchor')
      expect(exited?.selectedSourceRange).toEqual(sourceRange(rendered, expression.length))
    }
  )

  test('Shift expansion from inside a structure absorbs its complete range, then continues outside', () => {
    const source = '#rect[text sel] tail\n'
    const rendered = renderSource(source)
    const structureEnd = source.indexOf(' tail')
    const internalCaret = source.indexOf('sel')
    const structureRange = sourceRange(rendered, 0, structureEnd)
    const absorbed = applyResolvedDocumentSelectionMove(
      selectCaret(rendered, internalCaret),
      'right',
      { kind: 'visibleStructure', range: structureRange }
    )

    expect(absorbed.selectedSourceRange).toEqual(structureRange)
    expect(absorbed.documentSelectionAnchorOffset).toBe(0)
    expect(absorbed.documentSelectionFocusOffset).toBe(structureEnd)

    const continued = applyResolvedDocumentSelectionMove(absorbed, 'right', {
      kind: 'text',
      range: sourceRange(rendered, structureEnd + 1)
    })
    expect(continued.selectedSourceRange).toEqual(
      sourceRange(rendered, 0, structureEnd + 1)
    )
    expect(continued.documentSelectionAnchorOffset).toBe(0)
    expect(continued.documentSelectionFocusOffset).toBe(structureEnd + 1)
  })

  test.each([
    ['space', ' ', '#sym.AA <caret>'],
    ['semicolon', ';', '#sym.AA;<caret>'],
    ['newline', '\n', '#sym.AA\n<caret>']
  ])('%s-terminated field access selects on Left and restores after the terminator on Right', (
    _terminatorName,
    terminator,
    _notation
  ) => {
    const expression = '#sym.AA'
    const source = `${expression}${terminator}`
    const rendered = renderSource(source)
    const originOffset = source.length
    const originRange = sourceRange(rendered, originOffset)
    const structureRange = sourceRange(rendered, 0, expression.length)
    const selected = applyDocumentTargetMoveIntent(
      selectCaret(rendered, originOffset),
      createDocumentTargetMoveIntent({
        candidateRange: sourceRange(rendered, expression.length),
        direction: 'left',
        target: { kind: 'visibleStructure', range: structureRange }
      })
    )

    expectFeedback(selected, 'visible-selection')
    expect(selected?.selectedSourceRange).toEqual(structureRange)
    expect(selected?.documentStructureSelectionReturnTarget?.originRange).toEqual(originRange)

    const restored = selected && applyDocumentStructureSelectionReturnMove(selected, 'right')
    expect(restored?.selectedSourceRange).toEqual(originRange)
    expect(restored?.documentAnchor).toBeNull()
    expect(restored?.documentStructureSelectionReturnTarget).toBeNull()
  })

  test('continues Left past a structure selected from its right exterior', () => {
    const expression = '#sym.arrow.t'
    const source = `trend: [${expression} 5x YoY]`
    const rendered = renderSource(source)
    const start = source.indexOf(expression)
    const end = start + expression.length
    const selected = applyDocumentTargetMoveIntent(
      selectCaret(rendered, end + 1),
      createDocumentTargetMoveIntent({
        candidateRange: sourceRange(rendered, end),
        direction: 'left',
        target: {
          kind: 'visibleStructure',
          range: sourceRange(rendered, start, end)
        }
      })
    )!

    expect(createDocumentCaretMoveTargetRange(selected, 'left')).toEqual(
      sourceRange(rendered, start)
    )
  })

  test('retains the exit direction when a restored structure has no return metadata', () => {
    const source = 'Before\n= Theorems\nAfter'
    const rendered = renderSource(source)
    const start = source.indexOf('= Theorems')
    const structureRange = sourceRange(rendered, start, start + '= Theorems'.length)
    const restored = applySelectedSourceRange(rendered, structureRange)
    const candidateRange = sourceRange(rendered, start)
    const exited = applyDocumentTargetMoveIntent(restored, {
      kind: 'visible-structure',
      range: structureRange,
      returnRange: candidateRange,
      fromDirection: 'left'
    })

    expect(exited?.documentAnchor?.selectedSourceRange).toEqual(candidateRange)
    expect(exited?.documentAnchor?.pageCountMismatchDirection).toBe('left')
  })

  test('coarse Lens exit probes outside the complete source target instead of reopening it', () => {
    const source = 'A <coarse> B'
    const expressionStart = source.indexOf('<coarse>')
    const expressionEnd = expressionStart + '<coarse>'.length
    const rendered = renderSource(source)
    const targetRange = sourceRange(rendered, expressionStart, expressionEnd)
    const selected = applyDocumentTargetMoveIntent(
      selectCaret(rendered, expressionStart - 1),
      createDocumentTargetMoveIntent({
        candidateRange: sourceRange(rendered, expressionStart),
        direction: 'right',
        target: { kind: 'providerCoarse', range: targetRange, openEnded: true }
      })
    )

    expect(createDocumentCaretMoveTargetRange(selected ?? rendered, 'right')).toEqual(
      sourceRange(rendered, expressionEnd + 1)
    )
    expect(createDocumentCaretMoveTargetRange(selected ?? rendered, 'left')).toEqual(
      sourceRange(rendered, expressionStart - 1)
    )
  })

  test('invisible boundaries select the semantic source and open an invisible Lens', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = renderSource(source)
    const start = source.indexOf('#set')
    const end = source.indexOf('\nBeta')
    const targetRange = sourceRange(rendered, start, end)

    for (const [offset, direction] of [
      [start, 'right'],
      [end, 'left']
    ] as const) {
      const resolved = applyDocumentTargetMoveIntent(
        selectCaret(rendered, offset),
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, offset),
          direction,
          target: { kind: 'invisibleSource', range: targetRange }
        })
      )

      expectFeedback(resolved, 'invisible-lens')
      expect(resolved?.selectedSourceRange).toEqual(targetRange)
      expect(createDocumentTargetSourceLensDraft(resolved ?? rendered)?.triggerKind).toBe(
        'invisible-source'
      )
    }
  })

  test('leaving an invisible target at EOF does not re-enter the same target', () => {
    const source = '\n// test\n'
    const rendered = renderSource(source)
    const targetRange = sourceRange(rendered, 1, '// test'.length + 1)
    const selected = applyDocumentTargetMoveIntent(
      selectCaret(rendered, 0),
      createDocumentTargetMoveIntent({
        candidateRange: sourceRange(rendered, 1),
        direction: 'down',
        target: { kind: 'invisibleSource', range: targetRange }
      })
    )
    const exitCandidate = createDocumentCaretMoveTargetRange(selected ?? rendered, 'down')!
    const exited = applyDocumentTargetMoveIntent(
      selected ?? rendered,
      createDocumentTargetMoveIntent({
        candidateRange: exitCandidate,
        direction: 'down',
        target: { kind: 'invisibleSource', range: targetRange }
      })
    )

    expect(exitCandidate).toEqual(sourceRange(rendered, source.length))
    expectFeedback(exited, 'anchor')
    expect(exited?.selectedSourceRange).toEqual(sourceRange(rendered, source.length))
    expect(exited?.documentAnchor?.pageCountMismatchDirection).toBe('down')
  })

  test('coarse boundaries select the semantic source and open a coarse Lens', () => {
    const source =
      '#show raw.where(block: true): it => rect(width: 100pt, height: 20pt, fill: rgb("#ddeeff"))\n```mermaid\ngraph TD\nA-->B\n```\nAfter.\n'
    const rendered = renderSource(source)
    const start = source.indexOf('```mermaid')
    const end = source.indexOf('\nAfter.')
    const targetRange = sourceRange(rendered, start, end)

    for (const [offset, direction] of [
      [start, 'right'],
      [end, 'left']
    ] as const) {
      const resolved = applyDocumentTargetMoveIntent(
        selectCaret(rendered, offset),
        createDocumentTargetMoveIntent({
          candidateRange: sourceRange(rendered, offset),
          direction,
          target: { kind: 'providerCoarse', range: targetRange }
        })
      )

      expectFeedback(resolved, 'coarse-lens')
      expect(resolved?.selectedSourceRange).toEqual(targetRange)
      expect(createDocumentTargetSourceLensDraft(resolved ?? rendered)?.triggerKind).toBe(
        'provider-coarse'
      )
    }
  })

  test('provider-confirmed blank line uses an anchor without creating a Lens', () => {
    const source = 'Alpha\n\nBeta\n'
    const rendered = renderSource(source)
    const blankLine = source.indexOf('\n\n') + 1
    const blankLineRange = sourceRange(rendered, blankLine)
    const resolved = applyDocumentTargetMoveIntent(
      selectCaret(rendered, source.indexOf('Alpha') + 'Alpha'.length),
      createDocumentTargetMoveIntent({
        candidateRange: blankLineRange,
        direction: 'down',
        target: placeholderTarget(blankLineRange)
      })
    )

    expectFeedback(resolved, 'anchor')
    expect(createDocumentTargetSourceLensDraft(resolved ?? rendered)).toBeNull()
    expect(readCompileSource(resolved ?? rendered)).toBe('Alpha\n\u00A0\nBeta\n')
  })
})

type ExpectedFeedback =
  | 'anchor'
  | 'visible-selection'
  | 'invisible-lens'
  | 'coarse-lens'

function placeholderTarget(
  range: NonNullable<EditorState['selectedSourceRange']>
) {
  return { kind: 'text' as const, range, placeholderAnchor: true }
}

function expectFeedback(state: EditorState | null, expected: ExpectedFeedback): void {
  expect({
    anchor: Boolean(state?.documentAnchor),
    visibleSelection: Boolean(state?.documentStructureSelectionReturnTarget),
    invisibleLens: Boolean(state?.documentInvisibleSourceTarget),
    coarseLens: Boolean(state?.documentProviderCoarseTarget)
  }).toEqual({
    anchor: expected === 'anchor',
    visibleSelection: expected === 'visible-selection',
    invisibleLens: expected === 'invisible-lens',
    coarseLens: expected === 'coarse-lens'
  })
}

function renderSource(source: string): EditorState {
  return applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 595, height: 842 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
  }])
}

function selectCaret(state: EditorState, offset: number): EditorState {
  return applySelectedRenderedPositions(
    applySelectedSourceRange(state, sourceRange(state, offset)),
    [{ pageIndex: 0, x: 72, y: 96, height: 16, kind: 'text' }]
  )
}

function readCompileSource(state: EditorState): string | undefined {
  const workspace = createEditorCompileWorkspace(state)
  return workspace.files[workspace.mainFilePath]?.contents
}

function sourceRange(
  state: EditorState,
  startOffset: number,
  endOffset = startOffset
): NonNullable<EditorState['selectedSourceRange']> {
  const source = readWorkspaceMainSource(state.workspace)
  return {
    filePath: state.workspace.mainFilePath,
    start: sourcePosition(state.workspace.mainFilePath, source, startOffset),
    end: sourcePosition(state.workspace.mainFilePath, source, endOffset)
  }
}

function sourcePosition(filePath: string, source: string, offset: number) {
  const lines = source.slice(0, offset).split('\n')
  return {
    path: filePath,
    offset,
    line: lines.length - 1,
    column: lines.at(-1)?.length ?? 0
  }
}
