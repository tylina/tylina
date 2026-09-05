// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { WorkspaceSaveNotice } from '../../../../../packages/editor/src/workspace/save-notice'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe('WorkspaceSaveNotice', () => {
  test('keeps short atomic-replace gaps quiet, then offers restore and Save As', async () => {
    vi.useFakeTimers()
    const onSave = vi.fn()
    const onSaveAs = vi.fn()
    const onUseExternalVersion = vi.fn()
    const onKeepCurrentChanges = vi.fn()
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceSaveNotice
          issue={{ kind: 'missing', paths: ['/workspace/main.typ'] }}
          message="main.typ was deleted"
          saveLabel="Restore File"
          saveAsLabel="Save As"
          useExternalVersionLabel="Use External Version"
          keepCurrentChangesLabel="Keep Current Changes"
          onSave={onSave}
          onSaveAs={onSaveAs}
          onUseExternalVersion={onUseExternalVersion}
          onKeepCurrentChanges={onKeepCurrentChanges}
        />
      )
    })
    expect(document.querySelector('[role="alert"]')).toBeNull()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const buttons = [...document.querySelectorAll('button')]
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Restore File',
      'Save As'
    ])

    await act(async () => buttons[0]?.click())
    expect(onSave).toHaveBeenCalledOnce()
  })

  test('shows ordinary save failures immediately without a misleading restore action', async () => {
    const onUseExternalVersion = vi.fn()
    const onKeepCurrentChanges = vi.fn()
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceSaveNotice
          issue={{ kind: 'conflict', paths: ['/workspace/main.typ'] }}
          message="conflict"
          saveLabel="Restore File"
          saveAsLabel="Save As"
          useExternalVersionLabel="Use External Version"
          keepCurrentChangesLabel="Keep Current Changes"
          onSave={vi.fn()}
          onSaveAs={vi.fn()}
          onUseExternalVersion={onUseExternalVersion}
          onKeepCurrentChanges={onKeepCurrentChanges}
        />
      )
    })

    expect(document.querySelector('[role="alert"]')?.textContent).toContain('conflict')
    expect([...document.querySelectorAll('button')].map((button) => button.textContent))
      .toEqual(['Save As', 'Use External Version', 'Keep Current Changes'])

    await act(async () => {
      document.querySelector<HTMLButtonElement>(
        '[data-workspace-conflict-action="external"]'
      )?.click()
      document.querySelector<HTMLButtonElement>(
        '[data-workspace-conflict-action="current"]'
      )?.click()
    })
    expect(onUseExternalVersion).toHaveBeenCalledOnce()
    expect(onKeepCurrentChanges).toHaveBeenCalledOnce()
  })
})
