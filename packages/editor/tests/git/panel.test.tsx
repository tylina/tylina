// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type {
  WorkspaceGitApi,
  WorkspaceGitChange,
  WorkspaceGitStatus
} from '@tylina/editor-host/workspace-git'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { GitPanel } from '../../src/git/panel'
import { HistoryNavigationContext } from '../../src/history/navigation'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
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

  test('persists the canonical workspace before a native pull review', async () => {
    const current = status(3, [])
    current.remote = 'https://example.test/repository.git'
    const api = createApi(current)
    api.preparePull = vi.fn(async () => null)
    const prepare = vi.fn(async () => false)
    await render(api, prepare)

    await act(async () => {
      button('Pull…').click()
      await flushPromises()
    })

    expect(prepare).toHaveBeenCalledWith('/workspace')
    expect(api.preparePull).not.toHaveBeenCalled()
    expect(container?.textContent).toContain('Save or resolve the current workspace before using Git.')
  })

  test('reviews the refreshed Git snapshot after canonical pull persistence', async () => {
    const current = status(4, [])
    current.remote = 'https://example.test/repository.git'
    const api = createApi(current)
    api.preparePull = vi.fn(async () => null)
    const prepare = vi.fn(async () => true)
    await render(api, prepare)

    await act(async () => {
      button('Pull…').click()
      await flushPromises()
    })

    const prepareOrder = vi.mocked(api.preparePull).mock.invocationCallOrder[0]!
    expect(vi.mocked(api.status).mock.invocationCallOrder.filter((order) => order < prepareOrder).length)
      .toBeGreaterThanOrEqual(2)
  })

  test('blocks document focus while preparing a pull and cancels the active fetch', async () => {
    const current = status(5, [])
    current.remote = 'https://example.test/repository.git'
    const api = createApi(current)
    let finishPull!: (preview: null) => void
    api.preparePull = vi.fn(() => new Promise<null>((resolve) => { finishPull = resolve }))
    await render(api, vi.fn(async () => true))

    await act(async () => {
      button('Pull…').click()
      await flushPromises()
    })

    const dialog = document.body.querySelector<HTMLElement>('[aria-modal="true"]')
    expect(dialog?.textContent).toContain('Preparing remote changes…')
    expect(dialog?.contains(document.activeElement)).toBe(true)

    await act(async () => {
      dialogButton('Cancel').click()
      finishPull(null)
      await flushPromises()
    })

    expect(api.cancel).toHaveBeenCalledOnce()
    expect(document.body.querySelector('[aria-modal="true"]')).toBeNull()
    expect(container?.textContent).not.toContain('The remote branch is up to date.')
  })

  test('does not mistake a prototype-shaped conflict filename for a resolution', async () => {
    const current = status(6, [])
    current.remote = 'https://example.test/repository.git'
    const api = createApi(current)
    api.preparePull = vi.fn(async () => ({
      id: 'pull-prototype-path',
      rootPath: '/workspace',
      remoteCommit: 'b'.repeat(40),
      mergeCommit: true,
      changes: [],
      conflicts: [{
        path: 'toString',
        kind: 'content' as const,
        base: ['toString'],
        local: ['toString'],
        remote: ['toString']
      }]
    }))
    api.pullDiff = vi.fn(async () => ({
      path: 'toString',
      before: { text: 'local\n', size: 6 },
      after: { text: 'remote\n', size: 7 },
      suggestion: 'local\nremote\n'
    }))
    api.applyPull = vi.fn(async () => undefined)
    await render(api, vi.fn(async () => true))

    await act(async () => {
      button('Pull…').click()
      await flushPromises()
    })

    const review = document.body.querySelector<HTMLElement>('[aria-label="Review remote changes"]')
    const apply = Array.from(review!.querySelectorAll('button')).find((item) => item.textContent === 'Apply pull')!
    expect(review?.textContent).toContain('1 unresolved')
    expect(apply.disabled).toBe(true)
  })

  test('a cancelled persistence step never starts the native fetch', async () => {
    const current = status(7, [])
    current.remote = 'https://example.test/repository.git'
    const api = createApi(current)
    api.preparePull = vi.fn(async () => null)
    let finishSave!: (saved: boolean) => void
    const prepare = vi.fn(() => new Promise<boolean>((resolve) => { finishSave = resolve }))
    await render(api, prepare)

    await act(async () => {
      button('Pull…').click()
      await flushPromises()
      dialogButton('Cancel').click()
      finishSave(true)
      await flushPromises()
    })

    expect(api.cancel).toHaveBeenCalledOnce()
    expect(api.preparePull).not.toHaveBeenCalled()
  })

  test('opens parser-resolved paragraph history from the shared Git review surface', async () => {
    const api = createApi(status(8, []))
    api.history = {
      list: vi.fn(),
      read: vi.fn(),
      diff: vi.fn(),
      pathDiff: vi.fn(),
      snapshot: vi.fn()
    }
    const source = 'Intro\n\nTracked paragraph.'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': source }
    })
    const start = source.indexOf('Tracked')
    const selectedSourceRange = {
      filePath: '/workspace/main.typ',
      start: { path: '/workspace/main.typ', offset: start, line: 2, column: 0 },
      end: { path: '/workspace/main.typ', offset: start, line: 2, column: 0 }
    }
    const inspectDocumentContext = vi.fn(async () => ({
      kind: 'paragraph' as const,
      range: {
        filePath: '/workspace/main.typ',
        start: { path: '/workspace/main.typ', offset: start, line: 2, column: 0 },
        end: { path: '/workspace/main.typ', offset: source.length, line: 2, column: 18 }
      },
      styles: []
    }))
    const openHistory = vi.fn()
    const prepare = vi.fn(async () => true)
    container = document.createElement('div')
    const headerActions = document.createElement('div')
    document.body.append(container, headerActions)
    root = createRoot(container)
    await act(async () => {
      root!.render(<HistoryNavigationContext value={openHistory}>
        <GitPanel api={api} rootPath="/workspace" workspace={workspace}
          documentIntelligence={{ inspectDocumentContext } as never}
          selectedSourceRange={selectedSourceRange}
          prepareMutation={prepare} headerActions={headerActions} />
      </HistoryNavigationContext>)
      await flushPromises()
    })

    await act(async () => {
      headerActions.querySelector<HTMLButtonElement>('[aria-label="Paragraph history"]')!.click()
      await flushPromises()
    })

    expect(prepare).toHaveBeenCalledWith('/workspace')
    expect(inspectDocumentContext).toHaveBeenCalledOnce()
    expect(openHistory).toHaveBeenCalledWith('/workspace', undefined, {
      path: 'main.typ',
      headSource: source,
      startOffset: start,
      endOffset: source.length,
      includesUncommittedChanges: false
    })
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

function dialogButton(name: string): HTMLButtonElement {
  return Array.from(document.body.querySelectorAll('button'))
    .find((item) => item.closest('[aria-modal="true"]') && item.textContent === name)!
}

async function flushPromises(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}
