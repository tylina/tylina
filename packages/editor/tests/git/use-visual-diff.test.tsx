// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  createWorkspaceState,
  type DocumentNode,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type {
  WorkspaceGitCommitDetail,
  WorkspaceGitHistoryApi,
  WorkspaceGitSnapshotComparison
} from '@tylina/editor-host/workspace-git'
import { afterEach, expect, test, vi } from 'vitest'
import { useGitHistoryVisualDiff } from '../../src/git/use-visual-diff'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null
afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
})

test('reuses one immutable tree snapshot while switching files in a commit', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': '= Current' }
  })
  const comparison: WorkspaceGitSnapshotComparison = {
    before: {
      oid: 'a'.repeat(40),
      entries: [
        { path: 'main.typ', mode: 0o644, size: 8, text: '= Before' },
        { path: 'chapter.typ', mode: 0o644, size: 14, text: 'Before chapter' }
      ]
    },
    after: {
      oid: 'b'.repeat(40),
      entries: [
        { path: 'main.typ', mode: 0o644, size: 7, text: '= After' },
        { path: 'chapter.typ', mode: 0o644, size: 13, text: 'After chapter' }
      ]
    }
  }
  const snapshot = vi.fn(async () => comparison)
  const api = { snapshot } as unknown as WorkspaceGitHistoryApi
  const detail = {
    commit: {
      oid: 'b'.repeat(40),
      parents: ['a'.repeat(40)],
      author: { name: 'Author', email: 'author@example.test' },
      timestamp: 1,
      message: 'Change two files',
      tree: 'c'.repeat(40),
      unpublished: false
    },
    parent: 'a'.repeat(40),
    changes: [
      { path: 'main.typ', kind: 'modified', before: '1', after: '2' },
      { path: 'chapter.typ', kind: 'modified', before: '3', after: '4' }
    ]
  } satisfies WorkspaceGitCommitDetail
  const provider = {
    documentNodes: vi.fn(async ({ workspace, filePath }: {
      workspace: WorkspaceState
      filePath: string
    }) => [paragraph(workspace.files[filePath]!.contents, filePath)]),
    compileToSvgPages: vi.fn(async ({ workspace: input }: { workspace: WorkspaceState }) => [{
      pageIndex: 0,
      pageSize: { width: 320, height: 220 },
      pageOffset: { x: 0, y: 0 },
      svg: `<svg><text>${Object.values(input.files).map((file) => file.contents).join()}</text></svg>`
    }]),
    renderedSelectionBoxesForSourceRanges: vi.fn(async () => [[{
      pageIndex: 0,
      x: 20,
      y: 30,
      width: 100,
      height: 18
    }]])
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => root?.render(<Probe api={api} provider={provider}
    workspace={workspace} detail={detail} filePath="main.typ" />))
  await vi.waitFor(() => expect(container.textContent).toBe('available'))

  await act(async () => root?.render(<Probe api={api} provider={provider}
    workspace={workspace} detail={detail} filePath="chapter.typ" />))
  await vi.waitFor(() => expect(container.textContent).toBe('available'))

  expect(snapshot).toHaveBeenCalledOnce()
})

test('retries a transient preview failure without reloading the immutable tree snapshot', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': '= Current' }
  })
  const comparison: WorkspaceGitSnapshotComparison = {
    before: {
      oid: 'a'.repeat(40),
      entries: [{ path: 'main.typ', mode: 0o644, size: 8, text: '= Before' }]
    },
    after: {
      oid: 'b'.repeat(40),
      entries: [{ path: 'main.typ', mode: 0o644, size: 7, text: '= After' }]
    }
  }
  const api = { snapshot: vi.fn(async () => comparison) } as unknown as WorkspaceGitHistoryApi
  const detail = commitDetail()
  let failed = false
  const provider = {
    documentNodes: vi.fn(async ({ workspace: input, filePath }: {
      workspace: WorkspaceState
      filePath: string
    }) => [paragraph(input.files[filePath]!.contents, filePath)]),
    compileToSvgPages: vi.fn(async ({ workspace: input }: { workspace: WorkspaceState }) => {
      if (!failed) {
        failed = true
        throw new Error('temporary compiler failure')
      }
      return [{
        pageIndex: 0,
        pageSize: { width: 320, height: 220 },
        pageOffset: { x: 0, y: 0 },
        svg: `<svg>${input.sourceRevision}</svg>`
      }]
    }),
    renderedSelectionBoxesForSourceRanges: vi.fn(async () => [[{
      pageIndex: 0, x: 20, y: 30, width: 100, height: 18
    }]])
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => root?.render(<Probe api={api} provider={provider}
    workspace={workspace} detail={detail} filePath="main.typ" />))
  await vi.waitFor(() => expect(container.textContent).toBe('unavailable'))

  await act(async () => root?.render(<Probe api={api} provider={provider}
    workspace={workspace} detail={detail} filePath="main.typ" requestRevision={1} />))
  await vi.waitFor(() => expect(container.textContent).toBe('available'))
  expect(api.snapshot).toHaveBeenCalledOnce()
})

function Probe({ api, provider, workspace, detail, filePath, enabled, requestRevision }: {
  api: WorkspaceGitHistoryApi
  provider: Parameters<typeof useGitHistoryVisualDiff>[0]['provider']
  workspace: WorkspaceState
  detail: WorkspaceGitCommitDetail
  filePath: string
  enabled?: boolean
  requestRevision?: number
}) {
  const state = useGitHistoryVisualDiff({
    api,
    provider,
    rootPath: workspace.rootPath,
    workspace,
    detail,
    filePath,
    enabled,
    requestRevision
  })
  return <span>{state.status}</span>
}

function commitDetail(): WorkspaceGitCommitDetail {
  return {
    commit: {
      oid: 'b'.repeat(40),
      parents: ['a'.repeat(40)],
      author: { name: 'Author', email: 'author@example.test' },
      timestamp: 1,
      message: 'Change main file',
      tree: 'c'.repeat(40),
      unpublished: false
    },
    parent: 'a'.repeat(40),
    changes: [{ path: 'main.typ', kind: 'modified', before: '1', after: '2' }]
  }
}

function paragraph(source: string, filePath: string): DocumentNode {
  return {
    id: `paragraph:${source}`,
    sourceRevision: 0,
    moveScope: 'root',
    kind: 'paragraph',
    preview: source,
    range: {
      filePath,
      start: { path: filePath, offset: 0, line: 0, column: 0 },
      end: { path: filePath, offset: source.length, line: 0, column: source.length }
    },
    movable: true,
    duplicable: true,
    insertableBelow: true,
    children: []
  }
}
