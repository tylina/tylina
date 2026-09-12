// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { WorkspaceGitApi } from '@tylina/editor-host/workspace-git'
import { GitBranches } from '../../src/git/branches'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.querySelector('.editorToolOverlay')?.remove()
  container?.remove()
  root = null
  container = null
  vi.restoreAllMocks()
})

describe('native Git branches', () => {
  test('prepares the active workspace before switching branches', async () => {
    const api = createApi()
    const prepareBranchSwitch = vi.fn(async () => true)
    const onClose = vi.fn()
    await render(api, prepareBranchSwitch, onClose)

    await act(async () => {
      button('feature').click()
      await flushPromises()
    })

    expect(prepareBranchSwitch).toHaveBeenCalledWith('/workspace')
    expect(api.openBranch).toHaveBeenCalledWith('/workspace', 'feature')
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('keeps the picker open when editor state cannot be saved', async () => {
    const api = createApi()
    const prepareBranchSwitch = vi.fn(async () => false)
    const onClose = vi.fn()
    await render(api, prepareBranchSwitch, onClose)

    await act(async () => {
      button('feature').click()
      await flushPromises()
    })

    expect(api.openBranch).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('Save or resolve workspace changes before switching branches.')
  })

  test('creates and switches to a local branch, then closes without reloading the picker', async () => {
    const api = createApi()
    const prepareBranchSwitch = vi.fn(async () => true)
    const onClose = vi.fn()
    await render(api, prepareBranchSwitch, onClose)
    const input = document.body.querySelector<HTMLInputElement>('.gitBranchCreate input')!
    const form = document.body.querySelector<HTMLFormElement>('.gitBranchCreate')!

    await act(async () => {
      setInput(input, 'feature/new')
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await flushPromises()
    })

    expect(prepareBranchSwitch).toHaveBeenCalledWith('/workspace')
    expect(api.createBranch).toHaveBeenCalledWith({ rootPath: '/workspace', name: 'feature/new' })
    expect(api.branches).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })
})

async function render(api: WorkspaceGitApi, prepareBranchSwitch: (rootPath: string) => Promise<boolean>, onClose: () => void) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(<GitBranches api={api} rootPath="/workspace" current="main" prepareBranchSwitch={prepareBranchSwitch}
      returnFocus={null} onClose={onClose} />)
    await flushPromises()
  })
}

function createApi(): WorkspaceGitApi {
  return {
    localNative: true,
    status: vi.fn(async () => ({} as never)),
    initialize: vi.fn(async () => undefined),
    stage: vi.fn(async () => undefined),
    unstage: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    diff: vi.fn(async () => ({ path: 'main.typ' } as never)),
    branches: vi.fn(async () => ({ names: ['main', 'feature'], more: false })),
    openBranch: vi.fn(async () => undefined),
    createBranch: vi.fn(async () => undefined),
    author: vi.fn(() => null),
    history: { list: vi.fn(), read: vi.fn(), diff: vi.fn() } as never,
    onChange: vi.fn(() => () => undefined),
    cancel: vi.fn(),
    onShow: vi.fn()
  }
}

function button(name: string): HTMLButtonElement {
  return Array.from(document.body.querySelectorAll('button')).find((item) => item.textContent?.includes(name))!
}

function setInput(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

async function flushPromises(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}
