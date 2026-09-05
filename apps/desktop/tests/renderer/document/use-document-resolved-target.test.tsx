// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type {
  DocumentInlineMarkup,
  DocumentTarget,
  SourceRange
} from '@tylina/document-intelligence'

import {
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import {
  useDocumentResolvedTarget
} from '../../../../../packages/editor/src/document/use-document-resolved-target'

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

describe('resolved Document targets', () => {
  test('publishes inline markup projection state to the editor ref synchronously', async () => {
    const source = '*strong*\noutside'
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const inlineMarkup: DocumentInlineMarkup = {
      kind: 'strong',
      markerProjection: 'escapedMarkup',
      range: sourceRange(filePath, 0, 8),
      openingMarkerRange: sourceRange(filePath, 0, 1),
      contentRange: sourceRange(filePath, 1, 7),
      closingMarkerRange: sourceRange(filePath, 7, 8)
    }
    const insideTarget: DocumentTarget = {
      kind: 'text',
      range: sourceRange(filePath, 4, 4),
      inlineMarkups: [inlineMarkup]
    }
    const outsideTarget: DocumentTarget = {
      kind: 'text',
      range: sourceRange(filePath, 10, 10),
      inlineMarkups: []
    }
    const harness = await renderHarness(initialState)

    let projectionWasVisibleImmediately = false
    act(() => {
      harness.noteTarget(insideTarget)
      projectionWasVisibleImmediately = Boolean(
        harness.stateRef.current.documentInlineMarkupProjection
      )
    })

    expect(projectionWasVisibleImmediately).toBe(true)
    expect(harness.stateRef.current.documentInlineMarkupProjection)
      .toMatchObject({
        filePath,
        projectedSource: '\\**strong*\\*\noutside'
      })

    let projectionWasClearedImmediately = false
    act(() => {
      harness.noteTarget(outsideTarget)
      projectionWasClearedImmediately =
        harness.stateRef.current.documentInlineMarkupProjection === null
    })

    expect(projectionWasClearedImmediately).toBe(true)
  })
})

async function renderHarness(initialState: EditorState): Promise<{
  stateRef: { current: EditorState }
  noteTarget(target: DocumentTarget | null): void
}> {
  let noteTarget: ((target: DocumentTarget | null) => void) | null = null
  const stateRef = { current: initialState }
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => {
    root?.render(
      <Harness
        initialState={initialState}
        stateRef={stateRef}
        onReady={(callback) => {
          noteTarget = callback
        }}
      />
    )
  })

  if (!noteTarget) {
    throw new Error('resolved target harness did not render')
  }
  return {
    stateRef,
    noteTarget
  }
}

function Harness({
  initialState,
  stateRef,
  onReady
}: {
  initialState: EditorState
  stateRef: { current: EditorState }
  onReady(callback: (target: DocumentTarget | null) => void): void
}): null {
  const [state, setState] = useState(initialState)
  const editorStateRef = useRef(state)
  editorStateRef.current = state
  stateRef.current = editorStateRef.current
  const { noteResolvedDocumentTarget } = useDocumentResolvedTarget({
    editorStateRef,
    setEditorState: setState,
    noteDocumentTarget: vi.fn()
  })
  onReady((target) => {
    noteResolvedDocumentTarget(target)
    stateRef.current = editorStateRef.current
  })
  return null
}

function sourceRange(
  filePath: string,
  startOffset: number,
  endOffset: number
): SourceRange {
  return {
    filePath,
    start: {
      path: filePath,
      offset: startOffset,
      line: 0,
      column: startOffset
    },
    end: {
      path: filePath,
      offset: endOffset,
      line: 0,
      column: endOffset
    }
  }
}
