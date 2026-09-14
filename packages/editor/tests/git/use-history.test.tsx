// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type {
  WorkspaceGitCommit,
  WorkspaceGitHistoryApi
} from '@tylina/editor-host/workspace-git'
import { afterEach, expect, test, vi } from 'vitest'
import { useGitHistory } from '../../src/git/use-history'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null
afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
})

test('paragraph mode waits for an affecting commit before reading commit detail', async () => {
  const commit: WorkspaceGitCommit = {
    oid: 'a'.repeat(40),
    tree: 'b'.repeat(40),
    parents: [],
    author: { name: 'Author', email: 'author@example.test' },
    timestamp: 1,
    message: 'Latest commit',
    unpublished: false
  }
  const read = vi.fn(async () => ({ commit, parent: null, changes: [] }))
  const api = {
    list: vi.fn(async () => ({ commits: [commit], nextCursor: null })),
    read
  } as unknown as WorkspaceGitHistoryApi
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => root?.render(<Probe api={api} selectFirstCommit={false} />))
  await vi.waitFor(() => expect(container.textContent).toBe('none:1'))
  expect(read).not.toHaveBeenCalled()

  await act(async () => root?.render(<Probe api={api} selectFirstCommit />))
  await vi.waitFor(() => expect(container.textContent).toBe(`${commit.oid}:1`))
  expect(read).toHaveBeenCalledOnce()
})

function Probe({ api, selectFirstCommit }: {
  api: WorkspaceGitHistoryApi
  selectFirstCommit: boolean
}) {
  const model = useGitHistory(
    api,
    '/workspace',
    null,
    'main.typ',
    selectFirstCommit
  )
  return <span>{model.selected ?? 'none'}:{model.commits.length}</span>
}
