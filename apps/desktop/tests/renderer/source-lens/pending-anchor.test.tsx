// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test } from 'vitest'
import { createInitialEditorState, type EditorState } from '../../../../../packages/editor/src/editor/state'
import { usePendingSourceLensAnchor } from '../../../../../packages/editor/src/source-lens/use-pending-anchor'
import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'
import { createSourceRangeForOffsets } from './model/helpers'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

test('a waiting Lens accepts only matching current mapping without replacing its input session', async () => {
  const initial = createInitialEditorState('Hello')
  const range = createSourceRangeForOffsets(initial, 0, 5)
  const draft: SourceLensDraft = { range, value: 'Typed replacement', originalValue: 'Hello',
    anchorBoxes: [], sourceRevision: initial.workspace.sourceRevision, languageVersion: 1 }
  let observed: SourceLensDraft | null = null
  function Harness({ state }: { state: EditorState }) {
    const [current, setCurrent] = useState<SourceLensDraft | null>(draft)
    usePendingSourceLensAnchor(state, current, setCurrent)
    observed = current
    return null
  }
  const container = document.createElement('div')
  const root = createRoot(container)
  const box = { pageIndex: 0, x: 10, y: 20, width: 80, height: 12 }
  const selected = { ...initial, selectedSourceRange: range }
  try {
    await act(async () => root.render(<Harness state={selected} />))
    expect(observed).toBe(draft)
    await act(async () => root.render(<Harness state={{ ...selected,
      workspace: { ...selected.workspace, sourceRevision: selected.workspace.sourceRevision + 1 },
      selectedRenderedSelectionBoxes: [box] }} />))
    expect(observed).toBe(draft)
    await act(async () => root.render(<Harness state={{ ...selected,
      selectedSourceRange: createSourceRangeForOffsets(initial, 1, 3),
      selectedRenderedSelectionBoxes: [box] }} />))
    expect(observed).toBe(draft)
    await act(async () => root.render(<Harness state={{ ...selected, selectedRenderedSelectionBoxes: [box] }} />))
    expect(observed).toEqual({ ...draft, anchorBoxes: [box] })
  } finally { await act(async () => root.unmount()) }
})
