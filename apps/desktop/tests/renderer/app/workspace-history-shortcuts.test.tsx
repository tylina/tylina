// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { useEditorHistoryCommand } from '../../../../../packages/editor/src/app/use-editor-history-command'
import { createInitialLoadingEditorState } from '../../../../../packages/editor/src/editor/state'
import type { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
test('workspace history handles an empty surface but leaves native editors, dialogs and handled events alone', async () => {
  const undo = vi.fn(), redo = vi.fn(), hasActiveComposition = vi.fn(() => false)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  function App() {
    useEditorHistoryCommand({ tableEditor: { isOpen: false, undo() {}, redo() {} },
      sourceLensDraftRef: { current: null }, requestSourceLensHistory() {},
      editorStateRef: { current: createInitialLoadingEditorState() },
      editorSourceRuntimeRef: { current: { repository: { undo, redo, hasActiveComposition } } as unknown as EditorSourceRuntime },
      getMainlessHistoryTarget: () => '/workspace/deleted.typ' })
    return <><input /><textarea /><div contentEditable /><div role="dialog"><button>Modal</button></div></>
  }
  const press = (target: Element, extra: KeyboardEventInit = {}) => {
    const mac = /Mac|iPhone|iPad|iPod/u.test(navigator.platform)
    const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: !mac, metaKey: mac,
      bubbles: true, cancelable: true, ...extra })
    target.dispatchEvent(event)
    return event
  }
  try {
    await act(async () => root.render(<App />))
    expect(press(container).defaultPrevented).toBe(true)
    expect(undo).toHaveBeenCalledExactlyOnceWith('/workspace/deleted.typ')
    press(container, { shiftKey: true })
    expect(redo).toHaveBeenCalledExactlyOnceWith('/workspace/deleted.typ')
    for (const target of container.querySelectorAll('input,textarea,[contenteditable],button')) {
      expect(press(target).defaultPrevented).toBe(false)
    }
    const prevent = (event: Event) => event.preventDefault()
    container.addEventListener('keydown', prevent)
    press(container)
    container.removeEventListener('keydown', prevent)
    press(container, { isComposing: true })
    hasActiveComposition.mockReturnValue(true)
    press(container)
    expect(undo).toHaveBeenCalledTimes(1)
    expect(redo).toHaveBeenCalledTimes(1)
  } finally { await act(async () => root.unmount()); container.remove() }
  press(document.body)
  expect(undo).toHaveBeenCalledTimes(1)
})
