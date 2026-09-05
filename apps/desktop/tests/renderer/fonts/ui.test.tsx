// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { createInitialEditorState, createSourcePaneState } from '../../../../../packages/editor/src/editor/state'
import { FontBrowserModal } from '../../../../../packages/editor/src/fonts/ui'
import type { SourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

describe('font browser UI', () => {
  test('inserts or copies a style setting and dismisses the confirmation notice', async () => {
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
    const onInsertPreamble = vi.fn()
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
          preambleInsertionState={{
            stage: 'idle',
            issue: null,
            draft: null,
            pages: []
          }}
          successfulPreambleInsertionCount={0}
          onClose={() => undefined}
          onCopy={onCopy}
          onInsertPreamble={onInsertPreamble}
        />
      )
      await Promise.resolve()
    })

    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('.fontBrowserActions button'))
    expect(buttons).toHaveLength(3)
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      'Copy name',
      'Copy style setting',
      'Insert into preamble'
    ])

    act(() => buttons[2].click())
    expect(onInsertPreamble).toHaveBeenCalledWith('Libertinus Serif')

    await act(async () => {
      root.render(
        <FontBrowserModal
          isOpen
          session={session}
          workspace={state.workspace}
          document={createSourcePaneState(state).document}
          preambleInsertionState={{
            stage: 'idle',
            issue: null,
            draft: null,
            pages: []
          }}
          successfulPreambleInsertionCount={1}
          onClose={() => undefined}
          onCopy={onCopy}
          onInsertPreamble={onInsertPreamble}
        />
      )
    })
    expect(container.querySelector('.fontBrowserCopyNotice[role="status"]')?.textContent).toBe(
      'Style setting inserted into the preamble'
    )

    act(() => buttons[1].click())
    expect(onCopy).toHaveBeenCalledWith('#set text(font: "Libertinus Serif")')
    expect(container.querySelector('.fontBrowserCopyNotice[role="status"]')?.textContent).toBe(
      'Style setting copied'
    )

    await act(async () => {
      root.render(
        <FontBrowserModal
          isOpen
          session={session}
          workspace={state.workspace}
          document={createSourcePaneState(state).document}
          preambleInsertionState={{
            stage: 'error',
            issue: { code: 'stale' },
            draft: null,
            pages: []
          }}
          successfulPreambleInsertionCount={1}
          onClose={() => undefined}
          onCopy={onCopy}
          onInsertPreamble={onInsertPreamble}
        />
      )
    })
    expect(container.querySelectorAll('.fontBrowserCopyNotice')).toHaveLength(1)
    expect(container.querySelector('.fontBrowserCopyNotice[role="status"]')).toBeNull()
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'The document changed. Insert the font setting again.'
    )

    act(() => vi.advanceTimersByTime(1800))
    expect(container.querySelector('.fontBrowserCopyNotice[role="status"]')).toBeNull()

    act(() => root.unmount())
  })
})
