// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { useDocumentInputHandlers } from '../../../../../packages/editor/src/document/use-document-input-handlers'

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
  test('reports native composition synchronously before its queued source transaction starts', async () => {
    const queued: (() => unknown)[] = []
    const beginComposition = vi.fn(() => true), cancelComposition = vi.fn()
    let handlers: ReturnType<typeof useDocumentInputHandlers>
    function Harness() {
      handlers = useDocumentInputHandlers({ sourceSelection: null,
        sourceCommands: { beginComposition, cancelComposition } as unknown as DocumentSourceCommands,
        pendingAnchoredSourceLensTriggerRef: useRef(null),
        scheduleDocumentInput: (action) => queued.push(action) })
      return null
    }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(<Harness />))
    const captured = handlers!
    act(() => {
      captured.handleDocumentCompositionStart()
      expect(captured.hasPendingComposition()).toBe(true)
      expect(beginComposition).not.toHaveBeenCalled()
      captured.handleDocumentCompositionEnd({ nativeEvent: { data: '' } } as Parameters<typeof captured.handleDocumentCompositionEnd>[0])
      expect(captured.hasPendingComposition()).toBe(true)
      queued[0]!()
      expect(captured.hasPendingComposition()).toBe(false)
    })
    expect(cancelComposition).toHaveBeenCalledOnce()
  })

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

  test('keeps native composition active while its queued owner changes to Lens', async () => {
    const beginComposition = vi.fn()
    const insertSourceLensText = vi.fn(() => true)
    const queued: Array<() => unknown> = []
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<CompositionHarness
        sourceCommands={{ beginComposition } as unknown as DocumentSourceCommands}
        insertSourceLensText={insertSourceLensText}
        scheduleDocumentInput={(_document, lens) => { if (lens) queued.push(lens) }}
      />)
    })
    const textarea = container.querySelector('textarea')!
    await act(async () => {
      textarea.dispatchEvent(createCompositionEvent('compositionstart', ''))
      textarea.dispatchEvent(createCompositionEvent('compositionupdate', 'ceshi'))
      queued.shift()?.()
    })
    expect(textarea.dataset.composing).toBe('true')
    expect(beginComposition).not.toHaveBeenCalled()
    expect(insertSourceLensText).not.toHaveBeenCalled()
    await act(async () => {
      textarea.dispatchEvent(createCompositionEvent('compositionend', '测试'))
      textarea.value = '测试'
      textarea.dispatchEvent(new InputEvent('input', {
        bubbles: true, data: '测试', inputType: 'insertText'
      }))
    })
    expect(textarea.dataset.composing).toBe('false')
    expect(insertSourceLensText).toHaveBeenCalledExactlyOnceWith('测试')
    expect(textarea.value).toBe('')
  })

  test('replays bridge text through the Document command queue', async () => {
    const insertText = vi.fn()
    const queuedActions: Array<() => void> = []
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <CompositionHarness
          sourceCommands={{ insertText } as unknown as DocumentSourceCommands}
          scheduleDocumentInput={(action) => queuedActions.push(action)}
        />
      )
    })
    const textarea = container.querySelector('textarea')

    await act(async () => {
      if (!textarea) return
      textarea.value = '后'
      textarea.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        data: '后',
        inputType: 'insertText'
      }))
    })

    expect(textarea?.value).toBe('')
    expect(insertText).not.toHaveBeenCalled()
    expect(queuedActions).toHaveLength(1)
    queuedActions[0]?.()
    expect(insertText).toHaveBeenCalledWith('后')
  })

  test('replays a completed IME session at the settled Document target', async () => {
    const beginComposition = vi.fn(() => true)
    const updateComposition = vi.fn()
    const commitComposition = vi.fn()
    const queuedActions: Array<() => void> = []
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <CompositionHarness
          sourceCommands={{
            beginComposition,
            updateComposition,
            commitComposition
          } as unknown as DocumentSourceCommands}
          scheduleDocumentInput={(action) => queuedActions.push(action)}
        />
      )
    })
    const textarea = container.querySelector('textarea')

    await act(async () => {
      textarea?.dispatchEvent(createCompositionEvent('compositionstart', ''))
      textarea?.dispatchEvent(createCompositionEvent('compositionupdate', 'zhong'))
      textarea?.dispatchEvent(createCompositionEvent('compositionend', '中'))
    })

    expect(beginComposition).not.toHaveBeenCalled()
    expect(updateComposition).not.toHaveBeenCalled()
    expect(commitComposition).not.toHaveBeenCalled()
    expect(queuedActions).toHaveLength(1)

    queuedActions[0]?.()

    expect(beginComposition).toHaveBeenCalledOnce()
    expect(updateComposition).toHaveBeenCalledWith('zhong')
    expect(commitComposition).toHaveBeenCalledWith('中')
  })

  test('transfers a queued IME commit when a trigger Lens wins ownership', async () => {
    const beginComposition = vi.fn(() => true)
    const insertSourceLensText = vi.fn(() => true)
    const queuedActions: Array<{
      document(): unknown
      sourceLens?(): unknown
    }> = []
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <CompositionHarness
          sourceCommands={{ beginComposition } as unknown as DocumentSourceCommands}
          insertSourceLensText={insertSourceLensText}
          scheduleDocumentInput={(document, sourceLens) => {
            queuedActions.push({ document, sourceLens })
          }}
        />
      )
    })
    const textarea = container.querySelector('textarea')

    await act(async () => {
      textarea?.dispatchEvent(createCompositionEvent('compositionstart', ''))
      textarea?.dispatchEvent(createCompositionEvent('compositionupdate', 'zhong'))
      textarea?.dispatchEvent(createCompositionEvent('compositionend', '中'))
    })
    queuedActions[0]?.sourceLens?.()

    expect(beginComposition).not.toHaveBeenCalled()
    expect(insertSourceLensText).toHaveBeenCalledWith('中')
  })
})

function CompositionHarness({
  sourceCommands,
  onDocumentKeyDown,
  scheduleDocumentInput,
  insertSourceLensText
}: {
  sourceCommands: DocumentSourceCommands
  onDocumentKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void
  scheduleDocumentInput?: (
    action: () => unknown,
    onSourceLens?: () => unknown
  ) => void
  insertSourceLensText?: (text: string) => boolean
}): React.JSX.Element {
  const pendingTriggerRef = useRef(null)
  const handlers = useDocumentInputHandlers({
    sourceSelection: { start: 0, end: 0 },
    sourceCommands,
    onDocumentKeyDown,
    scheduleDocumentInput,
    insertSourceLensText,
    pendingAnchoredSourceLensTriggerRef: pendingTriggerRef
  })

  return (
    <textarea
      data-composing={handlers.compositionActive}
      onKeyDown={handlers.handleDocumentKeyDown}
      onInput={handlers.handleDocumentInputBridgeInput}
      onCompositionStart={handlers.handleDocumentCompositionStart}
      onCompositionUpdate={handlers.handleDocumentCompositionUpdate}
      onCompositionEnd={handlers.handleDocumentCompositionEnd}
    />
  )
}

function createCompositionEvent(type: string, data: string): Event {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true })
  Object.defineProperty(event, 'data', { value: data })
  return event
}
