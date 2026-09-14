import { createWorkspaceState, type DocumentContext, type SourceRange } from '@tylina/document-intelligence'
import type { WorkspaceGitApi, WorkspaceGitCommitSummary, WorkspaceGitHistoryApi } from '@tylina/editor-host/workspace-git'
import { describe, expect, test, vi } from 'vitest'
import {
  mapSourceRangeBackward,
  prepareGitParagraphHistoryAnchor,
  traceGitParagraphHistory
} from '../../src/git/paragraph-history'

describe('Git paragraph history', () => {
  test('maps a provider-owned paragraph through insertions and replacements', () => {
    const before = 'Intro\n\nTracked old\n\nEnd'
    const inserted = 'New top\n\nIntro\n\nTracked old\n\nEnd'
    const insertedRange = sourceOffsets(inserted, 'Tracked old')
    expect(mapSourceRangeBackward(before, inserted, insertedRange)).toEqual({
      ...sourceOffsets(before, 'Tracked old'),
      changed: false,
      created: false
    })

    const replaced = 'Intro\n\nTracked new\n\nEnd'
    expect(mapSourceRangeBackward(before, replaced, sourceOffsets(replaced, 'Tracked new')))
      .toEqual({
        startOffset: sourceOffsets(before, 'Tracked old').startOffset,
        endOffset: sourceOffsets(before, 'Tracked old').endOffset + 1,
        changed: true,
        created: false
      })

    const created = 'Intro\n\nEntirely new\n\nEnd'
    const without = 'Intro\n\nEnd'
    expect(mapSourceRangeBackward(without, created, sourceOffsets(created, 'Entirely new')))
      .toMatchObject({ changed: true, created: true })
  })

  test('aligns a current paragraph through unstaged Git contents before opening history', async () => {
    const head = 'Intro\n\nTracked old'
    const working = 'Intro\n\nTracked new'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': working }
    })
    const change = {
      path: 'main.typ',
      kind: 'modified' as const,
      before: 'a',
      after: 'b'
    }
    const api = {
      diff: vi.fn(async () => ({
        path: 'main.typ',
        before: { text: head, size: head.length },
        after: { text: working, size: working.length }
      }))
    } as unknown as WorkspaceGitApi
    const provider = paragraphProvider()
    const selected = sourceOffsets(working, 'Tracked new')
    const selection = range('/workspace/main.typ', selected.startOffset, selected.endOffset)

    const result = await prepareGitParagraphHistoryAnchor({
      api,
      provider,
      workspace,
      selection,
      status: {
        rootPath: '/workspace',
        revision: 1,
        repository: true,
        branch: 'main',
        remote: null,
        head: '3'.repeat(40),
        staged: [],
        unstaged: [change],
        commits: []
      }
    })

    expect(result).toEqual({
      status: 'ready',
      anchor: {
        path: 'main.typ',
        headSource: head,
        ...sourceOffsets(head, 'Tracked old'),
        includesUncommittedChanges: true
      }
    })
  })

  test('follows first-parent file changes and returns only commits touching the paragraph', async () => {
    const current = 'Header updated\n\nTracked new'
    const previousHeader = 'Header\n\nTracked new'
    const previousParagraph = 'Header\n\nTracked old'
    const commits = ['3', '2', '1'].map(commit)
    const comparisons = new Map([
      [commits[0]!.oid, comparison(previousHeader, current)],
      [commits[1]!.oid, comparison(previousParagraph, previousHeader)],
      [commits[2]!.oid, comparison(null, previousParagraph)]
    ])
    const history = {
      pathDiff: vi.fn(async ({ oid }) => comparisons.get(oid)!)
    } as unknown as WorkspaceGitHistoryApi

    const result = await traceGitParagraphHistory({
      api: history,
      provider: paragraphProvider(),
      rootPath: '/workspace',
      workspaceRootPath: '/workspace',
      commits,
      anchor: {
        path: 'main.typ',
        headSource: current,
        ...sourceOffsets(current, 'Tracked new'),
        includesUncommittedChanges: false
      },
      signal: new AbortController().signal
    })

    expect(result.complete).toBe(true)
    expect(result.processed).toBe(3)
    expect(result.entries.map((entry) => entry.commit.oid)).toEqual([
      commits[1]!.oid,
      commits[2]!.oid
    ])
    expect(result.entries[0]).toMatchObject({
      beforeSource: 'Tracked old',
      afterSource: 'Tracked new'
    })
  })

  test('stops instead of following a provider-owned paragraph into another structure', async () => {
    const current = 'Tracked paragraph'
    const previous = '= Former heading'
    const provider = {
      inspectDocumentContext: vi.fn(async ({ workspace, filePath }: {
        workspace: ReturnType<typeof createWorkspaceState>
        filePath: string
      }) => {
        const source = workspace.files[filePath]!.contents
        return {
          kind: source.startsWith('=') ? 'heading' : 'paragraph',
          range: range(filePath, 0, source.length),
          styles: []
        } satisfies DocumentContext
      })
    }
    const item = commit('1')
    const result = await traceGitParagraphHistory({
      api: {
        pathDiff: vi.fn(async () => comparison(previous, current))
      } as unknown as WorkspaceGitHistoryApi,
      provider,
      rootPath: '/workspace',
      workspaceRootPath: '/workspace',
      commits: [item],
      anchor: {
        path: 'main.typ',
        headSource: current,
        startOffset: 0,
        endOffset: current.length,
        includesUncommittedChanges: false
      },
      signal: new AbortController().signal
    })

    expect(result).toMatchObject({ complete: true, processed: 1 })
    expect(result.entries).toEqual([{
      commit: item,
      beforeSource: null,
      afterSource: current
    }])
  })

  test('resumes an immutable first-parent prefix without reading earlier commits again', async () => {
    const current = 'Header\n\nTracked newest'
    const middle = 'Header\n\nTracked middle'
    const oldest = 'Header\n\nTracked oldest'
    const commits = ['3', '2'].map(commit)
    const history = {
      pathDiff: vi.fn(async ({ oid }) => oid === commits[0]!.oid
        ? comparison(middle, current)
        : comparison(oldest, middle))
    } as unknown as WorkspaceGitHistoryApi
    const anchor = {
      path: 'main.typ',
      headSource: current,
      ...sourceOffsets(current, 'Tracked newest'),
      includesUncommittedChanges: false
    }
    const first = await traceGitParagraphHistory({
      api: history,
      provider: paragraphProvider('Tracked newest', 'Tracked middle', 'Tracked oldest'),
      rootPath: '/workspace',
      workspaceRootPath: '/workspace',
      commits: commits.slice(0, 1),
      anchor,
      signal: new AbortController().signal
    })
    expect(first).toMatchObject({ processed: 1, complete: false })
    expect(first.continuation).toMatchObject({ source: middle })

    const second = await traceGitParagraphHistory({
      api: history,
      provider: paragraphProvider('Tracked newest', 'Tracked middle', 'Tracked oldest'),
      rootPath: '/workspace',
      workspaceRootPath: '/workspace',
      commits: commits.slice(1),
      anchor,
      resume: {
        ...first.continuation!,
        entries: first.entries,
        processed: first.processed
      },
      signal: new AbortController().signal
    })

    expect(history.pathDiff).toHaveBeenCalledTimes(2)
    expect(second.processed).toBe(2)
    expect(second.entries.map((entry) => entry.commit.oid)).toEqual(
      commits.map((entry) => entry.oid)
    )
  })
})

function paragraphProvider(...provided: string[]) {
  return {
    inspectDocumentContext: vi.fn(async ({ workspace, filePath, startOffset }) => {
      const source = workspace.files[filePath]?.contents
      if (!source) return null
      const candidates = provided.length
        ? provided
        : ['Tracked new', 'Tracked old', 'Entirely new']
      const token = candidates.find((candidate) => {
        const offsets = sourceOffsets(source, candidate)
        return offsets.startOffset <= startOffset && startOffset <= offsets.endOffset
      })
      if (!token) return null
      const offsets = sourceOffsets(source, token)
      return {
        kind: 'paragraph',
        range: range(filePath, offsets.startOffset, offsets.endOffset),
        styles: []
      } satisfies DocumentContext
    })
  }
}

function sourceOffsets(source: string, value: string) {
  const startOffset = source.indexOf(value)
  if (startOffset < 0) return { startOffset: 0, endOffset: 0 }
  return { startOffset, endOffset: startOffset + value.length }
}

function range(filePath: string, startOffset: number, endOffset: number): SourceRange {
  return {
    filePath,
    start: { path: filePath, offset: startOffset, line: 0, column: startOffset },
    end: { path: filePath, offset: endOffset, line: 0, column: endOffset }
  }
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

function comparison(before: string | null, after: string) {
  return {
    path: 'main.typ',
    before: before === null ? null : { text: before, size: before.length },
    after: { text: after, size: after.length }
  }
}
