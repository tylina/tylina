// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { QuiverToolModal } from '../../../../../packages/editor/src/quiver/ui'
import type { QuiverToolState } from '../../../../../packages/editor/src/quiver/use-quiver-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => {
    for (const unmount of mountedRoots.splice(0)) unmount()
  })
  document.body.replaceChildren()
})

describe('Quiver tool UI', () => {
  test('accepts exports only from its bundled iframe and enables insert after preview', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const onPreview = vi.fn(async () => undefined)
    const props = {
      isOpen: true,
      state: idleState(),
      previewOnBlankDocument: false,
      onClose: vi.fn(),
      onPreview,
      onPreviewOnBlankDocumentChange: vi.fn(),
      onInsert: vi.fn(),
      onBridgeError: vi.fn(),
      editorUrl: 'about:blank'
    }

    await act(async () => root.render(<QuiverToolModal {...props} />))
    const iframe = container.querySelector('iframe')
    const target = iframe?.contentWindow
    if (!iframe || !target) throw new Error('Quiver iframe was not mounted')
    const postMessage = vi.spyOn(target, 'postMessage')

    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        source: target,
        data: { type: 'tylina:quiver-ready', version: 1 }
      }))
    })
    const [previewButton] = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.quiverToolActions button')
    )
    expect(previewButton.disabled).toBe(false)

    act(() => previewButton.click())
    const request = postMessage.mock.calls[0]?.[0] as { requestId: number }
    expect(request).toMatchObject({ type: 'tylina:quiver-export', version: 1 })

    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        source: target,
        data: {
          type: 'tylina:quiver-export-result',
          version: 1,
          requestId: request.requestId,
          source: '#align(center, diagram({}))',
          incompatibilities: []
        }
      }))
      await Promise.resolve()
    })
    expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({
      source: '#align(center, diagram({}))'
    }))

    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        source: window,
        data: {
          type: 'tylina:quiver-export-result',
          version: 1,
          requestId: request.requestId,
          source: '#malicious',
          incompatibilities: []
        }
      }))
    })
    expect(onPreview).toHaveBeenCalledTimes(1)

    await act(async () => root.render(
      <QuiverToolModal
        {...props}
        state={{
          stage: 'ready',
          issue: null,
          draft: {
            edit: {
              filePath: '/workspace/main.typ',
              startOffset: 0,
              endOffset: 0,
              before: '',
              replacement: '#{[diagram]}'
            },
            incompatibilities: []
          },
          pages: [{
            pageIndex: 0,
            pageSize: { width: 100, height: 100 },
            svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
          }]
        }}
      />
    ))
    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.quiverToolActions button')
    )
    expect(buttons[0].disabled).toBe(false)
    expect(buttons[1].disabled).toBe(false)
    expect(container.querySelector('.quiverPreviewPages img')).not.toBeNull()
    const [, sourceTab] = container.querySelectorAll<HTMLButtonElement>(
      '.editorToolResultTabs [role="tab"]'
    )
    act(() => sourceTab.click())
    expect(container.querySelector('.quiverPreviewPages')).toBeNull()
    expect(container.querySelector('.quiverSourcePanel')?.textContent).toContain('#{[diagram]}')

    await act(async () => root.render(
      <QuiverToolModal
        {...props}
        state={{
          ...idleState(),
          stage: 'compiling',
          draft: {
            edit: {
              filePath: '/workspace/main.typ',
              startOffset: 0,
              endOffset: 0,
              before: '',
              replacement: '#{[diagram]}'
            },
            incompatibilities: []
          }
        }}
      />
    ))
    const compilingButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.quiverToolActions button')
    )
    expect(compilingButtons[0].disabled).toBe(false)
    expect(compilingButtons[1].disabled).toBe(false)
  })
})

function idleState(): QuiverToolState {
  return { stage: 'idle', issue: null, draft: null, pages: [] }
}
