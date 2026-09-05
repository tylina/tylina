// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createBrowserEditorCommands } from '../../../../../packages/browser-host/src/editor-commands'
import type { BrowserWorkspaceSurface } from '../../../../../packages/browser-host/src/workspace/surface'

afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren() })

describe('Browser clipboard request lifecycle', () => {
  test.each(['edit', 'dispose'] as const)('ignores a clipboard permission result after %s', async (reason) => {
    let finish!: (items: ClipboardItem[]) => void
    vi.stubGlobal('navigator', { clipboard: { read: () => new Promise<ClipboardItem[]>((resolve) => { finish = resolve }) } })
    const errors = vi.fn()
    const editor = createBrowserEditorCommands({} as BrowserWorkspaceSurface, errors)
    const paste = vi.fn()
    editor.api.onPaste(paste)
    const pending = editor.paste('plain-text')
    if (reason === 'edit') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    else editor.dispose()
    finish([{ types: ['text/plain'], getType: async () => new Blob(['late text']) } as unknown as ClipboardItem])
    await pending
    expect(paste).not.toHaveBeenCalled()
    expect(errors).not.toHaveBeenCalled()
    editor.dispose()
  })

  test('permission denial reports an error and a later attempt remains usable', async () => {
    vi.stubGlobal('navigator', { clipboard: { read: vi.fn()
      .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      .mockResolvedValueOnce([{ types: ['text/plain'], getType: async () => new Blob(['Retry']) }]) } })
    const errors = vi.fn()
    const editor = createBrowserEditorCommands({} as BrowserWorkspaceSurface, errors)
    const paste = vi.fn()
    editor.api.onPaste(paste)
    await editor.paste()
    await editor.paste('plain-text')
    expect(errors).toHaveBeenCalledOnce()
    expect(paste).toHaveBeenCalledWith(expect.objectContaining({ mode: 'plain-text', payload: expect.objectContaining({ plainText: 'Retry' }) }))
    editor.dispose()
  })

  test('disposing closes a context menu and releases its focus', async () => {
    const input = document.createElement('textarea')
    document.body.append(input); input.focus()
    const editor = createBrowserEditorCommands({} as BrowserWorkspaceSurface, vi.fn())
    const pending = editor.api.showDocumentContextMenu({ selectedText: 'Selected', canEdit: true })
    expect(document.querySelector('[role="menu"]')).not.toBeNull()
    editor.dispose()
    expect(await pending).toBeNull()
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(input)
    expect(await editor.api.showDocumentContextMenu({ selectedText: 'After dispose', canEdit: true })).toBeNull()
  })
})

test('disposing while the system is copying never returns a cut command', async () => {
  let finish!: () => void
  vi.stubGlobal('ClipboardItem', class {})
  vi.stubGlobal('navigator', { clipboard: { write: () => new Promise<void>((resolve) => { finish = resolve }) } })
  const editor = createBrowserEditorCommands({} as BrowserWorkspaceSurface, vi.fn())
  const pending = editor.api.showDocumentContextMenu({ selectedText: 'Selected', canEdit: true })
  ;(document.querySelectorAll('button')[1] as HTMLButtonElement).click()
  await Promise.resolve()
  editor.dispose()
  finish()
  expect(await pending).toBeNull()
})
