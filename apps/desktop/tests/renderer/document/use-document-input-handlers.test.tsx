// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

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

  test('forwards a false-composing Windows Process Enter to the command router', async () => {
    const onDocumentKeyDown = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <CompositionHarness
          onDocumentKeyDown={onDocumentKeyDown}
          sourceCommands={{} as DocumentSourceCommands}
        />
      )
    })
    const textarea = container.querySelector('textarea')
    const keydown = new KeyboardEvent('keydown', {
      key: 'Process',
      code: 'Enter',
      bubbles: true,
      cancelable: true
    })
    Object.defineProperty(keydown, 'keyCode', { value: 229 })

    await act(async () => {
      textarea?.dispatchEvent(keydown)
    })

    expect(onDocumentKeyDown).toHaveBeenCalledOnce()
  })

  test('keeps Process Enter inside an active IME composition', async () => {
    const onDocumentKeyDown = vi.fn()
    const beginComposition = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <CompositionHarness
          onDocumentKeyDown={onDocumentKeyDown}
          sourceCommands={{ beginComposition } as unknown as DocumentSourceCommands}
        />
      )
    })
    const textarea = container.querySelector('textarea')
    const processEnter = new KeyboardEvent('keydown', {
      key: 'Process',
      code: 'Enter',
      bubbles: true,
      cancelable: true
    })
    Object.defineProperty(processEnter, 'keyCode', { value: 229 })

    await act(async () => {
      textarea?.dispatchEvent(createCompositionEvent('compositionstart', ''))
      textarea?.dispatchEvent(processEnter)
    })

    expect(beginComposition).toHaveBeenCalledOnce()
    expect(onDocumentKeyDown).not.toHaveBeenCalled()
  })
})

function CompositionHarness({
  sourceCommands,
  onDocumentKeyDown
}: {
  sourceCommands: DocumentSourceCommands
  onDocumentKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void
}): React.JSX.Element {
  const pendingTriggerRef = useRef(null)
  const handlers = useDocumentInputHandlers({
    sourceSelection: { start: 0, end: 0 },
    sourceCommands,
    onDocumentKeyDown,
    pendingAnchoredSourceLensTriggerRef: pendingTriggerRef
  })

  return (
    <textarea
      onKeyDown={handlers.handleDocumentKeyDown}
      onInput={handlers.handleDocumentInputBridgeInput}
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
