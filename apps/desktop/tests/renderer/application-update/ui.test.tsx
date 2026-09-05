// @vitest-environment happy-dom

import { act } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  AboutUpdateControl,
  ApplicationUpdateNotice
} from '../../../../../packages/editor/src/application-update/ui'
import type {
  ApplicationUpdateApi,
  ApplicationUpdateRelease
} from '@tylina/editor-host/application-update'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []
const release: ApplicationUpdateRelease = {
  version: '0.3.0',
  downloadUrl: 'https://tylina.github.io/download/',
  releaseNotesUrl:
    'https://github.com/tylina/tylina-issues/releases/tag/v0.3.0',
  highlights: {
    en: ['Faster document editing.', 'New Agent connections.'],
    'zh-CN': ['更快的文档编辑。', '新增 Agent 连接。']
  }
}

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('application update UI', () => {
  test('shows website-authored highlights and persists an explicit skip', async () => {
    const onDismiss = vi.fn()
    const api = createApi()
    const container = render(
      <ApplicationUpdateNotice
        api={api}
        release={release}
        onDismiss={onDismiss}
      />
    )

    expect(container.textContent).toContain('Faster document editing.')
    expect(container.querySelector<HTMLAnchorElement>(
      `a[href="${release.releaseNotesUrl}"]`
    )).not.toBeNull()
    expect(container.querySelector<HTMLAnchorElement>(
      `a[href="${release.downloadUrl}"]`
    )).not.toBeNull()

    await act(async () => {
      findButton(container, 'Skip this version').click()
      await Promise.resolve()
    })
    expect(api.skip).toHaveBeenCalledWith('0.3.0')
    expect(onDismiss).toHaveBeenCalledOnce()
  })

  test('manual About check reports current and available versions', async () => {
    const api = createApi()
    const container = render(<AboutUpdateControl api={api} />)

    await act(async () => {
      findButton(container, 'Check for updates').click()
      await Promise.resolve()
    })
    expect(container.textContent).toContain('Tylina is up to date.')

    vi.mocked(api.check).mockResolvedValueOnce({
      status: 'available',
      release
    })
    await act(async () => {
      findButton(container, 'Check for updates').click()
      await Promise.resolve()
    })
    expect(container.textContent).toContain('Version 0.3.0')
    expect(container.textContent).toContain('New Agent connections.')
  })
})

function createApi(): ApplicationUpdateApi {
  return {
    check: vi.fn(async () => ({ status: 'up-to-date' as const })),
    skip: vi.fn(async () => undefined),
    onAvailable: vi.fn(() => () => undefined)
  }
}

function render(element: ReactNode): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  act(() => root.render(element))
  return container
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find((candidate) => candidate.textContent?.trim() === label)
  if (!button) throw new Error(`Button not found: ${label}`)
  return button
}
