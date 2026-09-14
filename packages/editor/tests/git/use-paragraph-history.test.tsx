// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  type DocumentContext,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type {
  WorkspaceGitCommitSummary,
  WorkspaceGitHistoryApi
} from '@tylina/editor-host/workspace-git'
import { afterEach, expect, test, vi } from 'vitest'
import type { GitParagraphHistoryAnchor } from '../../src/git/paragraph-history'
import { useGitParagraphHistory } from '../../src/git/use-paragraph-history'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null
afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
})

test('loads only newly appended first-parent commits after requesting more history', async () => {
  const current = 'Header\n\nTracked newest'
  const middle = 'Header\n\nTracked middle'
  const oldest = 'Header\n\nTracked oldest'
  const commits = ['3', '2'].map(commit)
  const pathDiff = vi.fn(async ({ oid }: { oid: string }) => ({
    path: 'main.typ',
    before: {
      text: oid === commits[0]!.oid ? middle : oldest,
      size: oid === commits[0]!.oid ? middle.length : oldest.length
    },
    after: {
      text: oid === commits[0]!.oid ? current : middle,
      size: oid === commits[0]!.oid ? current.length : middle.length
    }
  }))
  const api = { pathDiff } as unknown as WorkspaceGitHistoryApi
  const provider = {
    inspectDocumentContext: vi.fn(async ({ workspace, filePath, startOffset }: {
      workspace: WorkspaceState
      filePath: string
      startOffset: number
    }) => {
      const source = workspace.files[filePath]!.contents
      const token = ['Tracked newest', 'Tracked middle', 'Tracked oldest']
        .find((candidate) => {
          const start = source.indexOf(candidate)
          return start >= 0 && start <= startOffset &&
            startOffset <= start + candidate.length
        })!
      const start = source.indexOf(token)
      return {
        kind: 'paragraph',
        range: {
          filePath,
          start: { path: filePath, offset: start, line: 2, column: 0 },
          end: {
            path: filePath,
            offset: start + token.length,
            line: 2,
            column: token.length
          }
        },
        styles: []
      } satisfies DocumentContext
    })
  }
  const selected = current.indexOf('Tracked newest')
  const anchor: GitParagraphHistoryAnchor = {
    path: 'main.typ',
    headSource: current,
    startOffset: selected,
    endOffset: selected + 'Tracked newest'.length,
    includesUncommittedChanges: false
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => root?.render(<Probe
    api={api}
    provider={provider}
    commits={commits.slice(0, 1)}
    anchor={anchor}
  />))
  await vi.waitFor(() => expect(container.textContent).toBe('ready:1:1'))

  await act(async () => root?.render(<Probe
    api={api}
    provider={provider}
    commits={commits}
    anchor={anchor}
  />))
  await vi.waitFor(() => expect(container.textContent).toBe('ready:2:2'))

  expect(pathDiff).toHaveBeenCalledTimes(2)
  expect(pathDiff.mock.calls.map(([request]) => request.oid)).toEqual(
    commits.map((item) => item.oid)
  )
})

function Probe({ api, provider, commits, anchor }: {
  api: WorkspaceGitHistoryApi
  provider: Parameters<typeof useGitParagraphHistory>[0]['provider']
  commits: WorkspaceGitCommitSummary[]
  anchor: GitParagraphHistoryAnchor
}) {
  const state = useGitParagraphHistory({
    api,
    provider,
    rootPath: '/workspace',
    workspaceRootPath: '/workspace',
    commits,
    anchor,
    enabled: true
  })
  return <span>{state.status}:{state.processed}:{state.entries.length}</span>
}

function commit(value: string): WorkspaceGitCommitSummary {
  return {
    oid: value.repeat(40),
    parents: [],
    author: { name: 'Author', email: 'author@example.test' },
    timestamp: Number(value),
    message: `Commit ${value}`,
    unpublished: false
  }
}
