// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type {
  WorkspaceGitApi,
  WorkspaceGitChange,
  WorkspaceGitStatus
} from '@tylina/editor-host/workspace-git'
import { GitPanel } from '../../src/git/panel'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  sessionStorage.clear()
  root = null
  container = null
  vi.restoreAllMocks()
})

describe('native Git panel', () => {
  test('persists the workspace and stages the latest canonical file version', async () => {
    const reviewed = change('reviewed')
    const current = change('current')
    const api = createApi(
      status(1, [reviewed]),
      status(2, [current])
    )
    const prepareMutation = vi.fn(async () => true)
    await render(api, prepareMutation)

    await act(async () => {
      button('Stage all changes').click()
      await flushPromises()
    })

    expect(prepareMutation).toHaveBeenCalledWith('/workspace')
    expect(api.stage).toHaveBeenCalledWith({
      rootPath: '/workspace',
      revision: 2,
      changes: [current]
    })
  })

  test('does not access native Git when the canonical workspace cannot be persisted', async () => {
    const api = createApi(status(1, [change('reviewed')]))
    const prepareMutation = vi.fn(async () => false)
    await render(api, prepareMutation)

    await act(async () => {
      button('Stage all changes').click()
      await flushPromises()
    })

    expect(api.stage).not.toHaveBeenCalled()
    expect(container?.textContent).toContain('Save or resolve the current workspace before using Git.')
  })

  test('offers cancellation while a native upstream push is running', async () => {
    const current = status(2, [])
    current.remote = 'https://example.test/repository.git'
    current.outgoing = true
    current.commits = [{ oid: 'b'.repeat(40), message: 'local\n', timestamp: 1 }]
    const api = createApi(current)
    let finish!: () => void
    api.push = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))
    await render(api, vi.fn(async () => true))

    await act(async () => {
      button('Push (1)').click()
      await flushPromises()
    })
    expect(api.push).toHaveBeenCalledWith('/workspace')

    await act(async () => {
      button('Cancel').click()
      finish()
      await flushPromises()
    })
    expect(api.cancel).toHaveBeenCalledOnce()
  })
})

async function render(
  api: WorkspaceGitApi,
  prepareMutation: (rootPath: string) => Promise<boolean>
): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(<GitPanel api={api} rootPath="/workspace"
      prepareMutation={prepareMutation} headerActions={null} />)
    await flushPromises()
  })
}

function createApi(...statuses: WorkspaceGitStatus[]): WorkspaceGitApi {
  const fallback = statuses.at(-1)!
  const pending = [...statuses]
  return {
    localNative: true,
    status: vi.fn(async () => pending.shift() ?? fallback),
    initialize: vi.fn(async () => undefined),
    stage: vi.fn(async () => undefined),
    unstage: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    diff: vi.fn(async () => ({ path: 'main.typ', before: null, after: null })),
    author: vi.fn(() => ({ name: 'Tylina Test', email: 'test@example.invalid' })),
    onChange: vi.fn(() => () => undefined),
    cancel: vi.fn(),
    onShow: vi.fn(() => () => undefined)
  }
}

function status(revision: number, unstaged: WorkspaceGitChange[]): WorkspaceGitStatus {
  return {
    rootPath: '/workspace',
    revision,
    repository: true,
    branch: 'main',
    remote: null,
    head: 'a'.repeat(40),
    staged: [],
    unstaged,
    commits: []
  }
}

function change(after: string): WorkspaceGitChange {
  return {
    path: 'main.typ',
    kind: 'modified',
    before: 'a'.repeat(40),
    after
  }
}

function button(name: string): HTMLButtonElement {
  return Array.from(container!.querySelectorAll('button'))
    .find((item) => item.getAttribute('aria-label') === name || item.textContent === name)!
}

async function flushPromises(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}
