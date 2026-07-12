// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { createInitialEditorState } from '../../../src/renderer/src/editor/state'
import type { DocumentSourceCommands } from '../../../src/renderer/src/editor/source-repository/document-source-commands'
import { useDocumentInputHandlers } from '../../../src/renderer/src/document/use-document-input-handlers'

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

describe('Document input handlers', () => {
  test('sends every non-empty compositionupdate directly to the compile draft', async () => {
    const beginComposition = vi.fn()
    const updateComposition = vi.fn()
    const sourceCommands = {
      beginComposition,
      updateComposition
    } as unknown as DocumentSourceCommands
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(<CompositionHarness sourceCommands={sourceCommands} />)
    })
    const textarea = container.querySelector('textarea')

    await act(async () => {
      textarea?.dispatchEvent(createCompositionEvent('compositionstart', ''))
      textarea?.dispatchEvent(createCompositionEvent('compositionupdate', 'ce'))
      textarea?.dispatchEvent(createCompositionEvent('compositionupdate', 'ces'))
    })

    expect(beginComposition).toHaveBeenCalledOnce()
    expect(updateComposition).toHaveBeenNthCalledWith(1, 'ce')
    expect(updateComposition).toHaveBeenNthCalledWith(2, 'ces')
  })
})

function CompositionHarness({
  sourceCommands
}: {
  sourceCommands: DocumentSourceCommands
}): React.JSX.Element {
  const pendingTriggerRef = useRef(null)
  const handlers = useDocumentInputHandlers({
    editorState: createInitialEditorState('Text'),
    sourceSelection: { start: 0, end: 0 },
    sourceCommands,
    pendingAnchoredSourceLensTriggerRef: pendingTriggerRef
  })

  return (
    <textarea
      onCompositionStart={handlers.handleDocumentCompositionStart}
      onCompositionUpdate={handlers.handleDocumentCompositionUpdate}
    />
  )
}

function createCompositionEvent(type: string, data: string): Event {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true })
  Object.defineProperty(event, 'data', { value: data })
  return event
}
