// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { DocumentPreambleOpenSuggestion } from '../../src/document/preamble-area/open-suggestion'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  document.body.replaceChildren()
})

describe('Document Preamble open suggestion', () => {
  test('stays non-modal and exposes explicit open and stay actions', () => {
    const onOpen = vi.fn()
    const onStay = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)

    act(() => root.render(
      <DocumentPreambleOpenSuggestion visible onOpen={onOpen} onStay={onStay} />
    ))

    expect(container.querySelector('[data-preamble-open-suggestion]')).toBeTruthy()
    act(() => container.querySelector<HTMLElement>(
      '[data-preamble-open-suggestion-action="open"]'
    )?.click())
    expect(onOpen).toHaveBeenCalledTimes(1)
    act(() => container.querySelector<HTMLElement>(
      '[data-preamble-open-suggestion-action="stay"]'
    )?.click())
    expect(onStay).toHaveBeenCalledTimes(1)

    act(() => root.unmount())
  })
})
