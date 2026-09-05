// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { LocaleProvider } from '../../../../../packages/editor/src/app/locale'
import { RootErrorBoundary } from '../../../../../packages/editor/src/app/root-error-boundary'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  for (const root of mounted.splice(0)) {
    act(() => root.unmount())
  }
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('root error boundary', () => {
  test('keeps a renderer exception visible and offers a reload action', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mounted.push(root)

    await act(async () => {
      root.render(
        <LocaleProvider>
          <RootErrorBoundary onReload={reload}>
            <CrashedApp />
          </RootErrorBoundary>
        </LocaleProvider>
      )
    })

    expect(container.querySelector('[role="alert"]')).not.toBeNull()
    expect(container.textContent).toContain('Renderer test failure')

    const button = container.querySelector('button')
    expect(button).not.toBeNull()
    act(() => button?.click())
    expect(reload).toHaveBeenCalledOnce()
  })
})

function CrashedApp(): React.JSX.Element {
  throw new Error('Renderer test failure')
}
