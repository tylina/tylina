// @vitest-environment happy-dom

import { act, type JSX } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES,
  type EditorSettingsApi,
  type EditorTypographyPreferences
} from '@tylina/editor-host/editor-settings'
import {
  EDITOR_TYPOGRAPHY_STORAGE_KEY,
  updateEditorTypographyPreferences,
  useEditorTypographyPreferences
} from '../../src/app/typography'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
  window.localStorage.clear()
})

describe('editor typography preference store', () => {
  test('merges rapid field edits from the latest snapshot before host acknowledgements', async () => {
    const calls: EditorTypographyPreferences[] = []
    const handlers = new Set<(value: EditorTypographyPreferences) => void>()
    const settings = {
      updateTypographyPreferences: vi.fn(async (value: EditorTypographyPreferences) => {
        calls.push(value)
        handlers.forEach((handler) => handler(value))
      }),
      onTypographyPreferencesChange(handler: (value: EditorTypographyPreferences) => void) {
        handlers.add(handler)
        return () => handlers.delete(handler)
      }
    } as unknown as EditorSettingsApi
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(<TypographyValues settings={settings} />)
    })

    await act(async () => {
      const familyUpdate = updateEditorTypographyPreferences(settings, {
        sourceFontFamily: 'Cascadia Mono, monospace'
      })
      const sizeUpdate = updateEditorTypographyPreferences(settings, {
        sourceFontSize: 18
      })
      await Promise.all([familyUpdate, sizeUpdate])
    })

    expect(calls).toEqual([
      {
        sourceFontFamily: 'Cascadia Mono, monospace',
        sourceFontSize: 13,
        aiFontSize: 11
      },
      {
        sourceFontFamily: 'Cascadia Mono, monospace',
        sourceFontSize: 18,
        aiFontSize: 11
      }
    ])
    expect(JSON.parse(window.localStorage.getItem(EDITOR_TYPOGRAPHY_STORAGE_KEY)!))
      .toEqual(calls[1])
    expect(container.textContent).toBe('18/11')
  })

  test('shares current preferences and never echoes host events back as updates', async () => {
    const initial: EditorTypographyPreferences = {
      sourceFontFamily: 'Cascadia Mono, monospace',
      sourceFontSize: 18,
      aiFontSize: 15
    }
    window.localStorage.setItem(EDITOR_TYPOGRAPHY_STORAGE_KEY, JSON.stringify(initial))
    const handlers = new Set<(value: EditorTypographyPreferences) => void>()
    const updateTypographyPreferences = vi.fn(async () => {})
    const settings = {
      updateTypographyPreferences,
      onTypographyPreferencesChange(handler: (value: EditorTypographyPreferences) => void) {
        handlers.add(handler)
        return () => handlers.delete(handler)
      }
    } as unknown as EditorSettingsApi
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(<TypographyValues settings={settings} />)
    })
    expect(container.textContent).toBe('18/15')
    expect(updateTypographyPreferences).not.toHaveBeenCalled()

    const changed: EditorTypographyPreferences = {
      ...initial,
      sourceFontSize: 22,
      aiFontSize: 17
    }
    await act(async () => {
      handlers.forEach((handler) => handler(changed))
    })
    expect(container.textContent).toBe('22/17')
    expect(window.localStorage.getItem(EDITOR_TYPOGRAPHY_STORAGE_KEY))
      .toBe(JSON.stringify(changed))

    await act(async () => {
      root?.render(
        <>
          <TypographyValues settings={settings} />
          <TypographyValues settings={settings} />
        </>
      )
    })
    expect(container.textContent).toBe('22/1722/17')
    expect(updateTypographyPreferences).not.toHaveBeenCalled()

    await act(async () => {
      handlers.forEach((handler) => handler(DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES))
    })
    expect(container.textContent).toBe('13/1113/11')
    expect(window.localStorage.getItem(EDITOR_TYPOGRAPHY_STORAGE_KEY))
      .toBe(JSON.stringify(DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES))
    expect(updateTypographyPreferences).not.toHaveBeenCalled()
  })
})

function TypographyValues({ settings }: { settings: EditorSettingsApi }): JSX.Element {
  const { preferences } = useEditorTypographyPreferences(settings)
  return <span>{preferences.sourceFontSize}/{preferences.aiFontSize}</span>
}
