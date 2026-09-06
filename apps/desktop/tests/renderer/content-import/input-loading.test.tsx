// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import { ContentImportTool } from '../../../../../packages/editor/src/content-import/tool-ui'
import { createInitialEditorState } from '../../../../../packages/editor/src/editor/state'
import type { EditorClipboardPayload } from '@tylina/editor-host/clipboard'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let root: ReturnType<typeof createRoot> | undefined
afterEach(() => { act(() => root?.unmount()); root = undefined; document.body.replaceChildren() })
function mount(readClipboard?: () => Promise<EditorClipboardPayload>) {
  const container = document.createElement('div'); document.body.append(container); root = createRoot(container)
  act(() => root!.render(<ContentImportTool state={createInitialEditorState('Keep the document.')}
    documentIntelligence={{ prepareContentPaste: vi.fn(async () => ({ detectedFormat: 'plain', plainSource: 'Text' })),
      compileToSvgPages: vi.fn(async () => []) } as never}
    locale="en" readClipboard={readClipboard} onClose={() => undefined} onInsert={() => true} />))
  return container
}
function type(container: HTMLElement, text: string) {
  const input = container.querySelector('textarea')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function choose(container: HTMLElement, file: Partial<File>) {
  const input = container.querySelector('input[type="file"]')!
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  act(() => input.dispatchEvent(new Event('change', { bubbles: true })))
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}

test('a delayed clipboard permission result cannot replace text entered while it was pending', async () => {
  const pending = deferred<EditorClipboardPayload>(), container = mount(() => pending.promise)
  act(() => container.querySelector<HTMLButtonElement>('.contentImportClipboardButton')!.click())
  type(container, 'New local notes.')
  await act(async () => { pending.resolve({ plainText: 'Older clipboard', html: '' }) })
  expect(container.querySelector('textarea')!.value).toBe('New local notes.')
  expect(container.querySelectorAll('.contentImportSourceTabButton')).toHaveLength(1)
})

test('a delayed file read cannot overwrite a newer source tab or source input', async () => {
  const pending = deferred<string>(), container = mount()
  choose(container, { name: 'older.md', size: 20, text: () => pending.promise,
    arrayBuffer: async () => new TextEncoder().encode(await pending.promise).buffer })
  type(container, 'Keep this input.')
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="New source"]')!.click())
  type(container, 'Keep the new tab.')
  await act(async () => { pending.resolve('Older file') })
  expect(container.querySelector('textarea')!.value).toBe('Keep the new tab.')
  expect(container.querySelectorAll('.contentImportSourceTabButton')).toHaveLength(2)
  act(() => container.querySelector<HTMLButtonElement>('.contentImportSourceTabButton')!.click())
  expect(container.querySelector('textarea')!.value).toBe('Keep this input.')
})

test('a late clipboard failure does not replace feedback for newer input', async () => {
  const pending = deferred<EditorClipboardPayload>(), container = mount(() => pending.promise)
  act(() => container.querySelector<HTMLButtonElement>('.contentImportClipboardButton')!.click())
  type(container, 'New local notes.')
  await act(async () => { pending.reject(new Error('Old clipboard permission denied')) })
  expect(container.textContent).not.toContain('Old clipboard permission denied')
  expect(container.querySelector('textarea')!.value).toBe('New local notes.')
})

test('oversized files are rejected before reading and leave the current source available', async () => {
  const container = mount(), arrayBuffer = vi.fn(async () => new ArrayBuffer(0))
  type(container, 'Keep this source.')
  await act(async () => { choose(container, { name: 'large.typ', size: 33 * 1024 * 1024, arrayBuffer }) })
  expect(arrayBuffer).not.toHaveBeenCalled()
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('32 MB')
  expect(container.querySelector('textarea')!.value).toBe('Keep this source.')
  type(container, 'Continue editing.')
  expect(container.querySelector('[role="alert"]')).toBeNull()
})

test.each(['decode', 'read'])('a file %s failure is handled without replacing source or inserting replacement characters', async (failure) => {
  const container = mount()
  type(container, 'Keep this source.')
  await act(async () => { choose(container, { name: 'notes.txt', size: 2, arrayBuffer: async () => {
    if (failure === 'read') throw new Error('File read denied')
    return new Uint8Array([0xc0, 0xaf]).buffer
  } }) })
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(failure === 'read' ? 'File read denied' : 'UTF-8')
  expect(container.querySelector('textarea')!.value).toBe('Keep this source.')
})

test('beginning an IME composition cancels a pending clipboard replacement before its first input event', async () => {
  const pending = deferred<EditorClipboardPayload>(), container = mount(() => pending.promise)
  act(() => container.querySelector<HTMLButtonElement>('.contentImportClipboardButton')!.click())
  act(() => container.querySelector('textarea')!.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })))
  await act(async () => { pending.resolve({ plainText: 'Old clipboard', html: '' }) })
  expect(container.querySelector('textarea')!.value).toBe('')
})

test('changing raw input disables the previous compiled candidate before the conversion debounce runs', async () => {
  const container = mount()
  type(container, 'First source.')
  await act(async () => { await new Promise((done) => setTimeout(done, 160)) })
  const insert = container.querySelector<HTMLButtonElement>('.contentImportPrimaryButton')!
  expect(insert.disabled).toBe(false)
  type(container, 'A different source.')
  expect(insert.disabled).toBe(true)
})
