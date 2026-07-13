// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { createInitialEditorState, createSourcePaneState } from '../../../src/renderer/src/editor/state'
import { FontBrowserModal } from '../../../src/renderer/src/fonts/ui'
import type { SourceEditorLanguageServiceSession } from '../../../src/renderer/src/source-editor/language-service/session'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

describe('font browser UI', () => {
  test('copies a style setting and dismisses the confirmation notice', async () => {
    vi.useFakeTimers()
    const state = createInitialEditorState('Hello')
    const session = {
      executeSyncedCommand: vi.fn().mockResolvedValue({
        families: [{
          name: 'Libertinus Serif',
          infos: [{ name: 'Libertinus Serif', style: 'normal', weight: 400 }]
        }]
      })
    } as unknown as SourceEditorLanguageServiceSession
    const onCopy = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <FontBrowserModal
          isOpen
          session={session}
          workspace={state.workspace}
          document={createSourcePaneState(state).document}
          onClose={() => undefined}
          onCopy={onCopy}
        />
      )
      await Promise.resolve()
    })

    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('.fontBrowserActions button'))
    expect(buttons).toHaveLength(2)

    act(() => buttons[1].click())
    expect(onCopy).toHaveBeenCalledWith('#set text(font: "Libertinus Serif")')
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'Style setting copied'
    )

    act(() => vi.advanceTimersByTime(1800))
    expect(container.querySelector('[role="status"]')).toBeNull()

    act(() => root.unmount())
  })
})
