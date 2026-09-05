import { describe, expect, test } from 'vitest'

import {
  resolveWorkspaceAgentLinkTarget,
  type WorkspaceAgentLinkNavigationEntry
} from '../../../../../packages/editor/src/workspace-agent/link-navigation'

const entries: WorkspaceAgentLinkNavigationEntry[] = [
  {
    path: '/drafts/20260729-112812/main.typ',
    relativePath: 'main.typ',
    entryKind: 'file',
    canOpenAsSource: true,
    canOpenAsMain: true
  },
  {
    path: '/drafts/20260729-112812/notes/review.md',
    relativePath: 'notes/review.md',
    entryKind: 'file',
    canOpenAsSource: true,
    canOpenAsMain: false
  }
]

describe('workspace Agent link navigation', () => {
  test('resolves relative and physical Draft links to canonical entries', () => {
    const common = {
      workspaceRootPath: '/drafts/20260729-112812',
      runtimeRootPath:
        '/Users/example/Library/Application Support/Tylina/v1/drafts/20260729-112812',
      entries
    }
    expect(resolveWorkspaceAgentLinkTarget({
      ...common,
      href: 'notes/review.md'
    })).toEqual({
      kind: 'workspace-entry',
      entry: entries[1]
    })
    expect(resolveWorkspaceAgentLinkTarget({
      ...common,
      href:
        '/Users/example/Library/Application%20Support/Tylina/v1/drafts/' +
        '20260729-112812/main.typ'
    })).toEqual({
      kind: 'workspace-entry',
      entry: entries[0]
    })
  })

  test('accepts safe external schemes and rejects unknown or outside paths', () => {
    const common = {
      workspaceRootPath: '/drafts/20260729-112812',
      runtimeRootPath: '/tmp/draft',
      entries
    }
    expect(resolveWorkspaceAgentLinkTarget({
      ...common,
      href: 'https://typst.app/docs/'
    })).toEqual({
      kind: 'external',
      href: 'https://typst.app/docs/'
    })
    expect(resolveWorkspaceAgentLinkTarget({
      ...common,
      href: 'javascript:alert(1)'
    })).toBeNull()
    expect(resolveWorkspaceAgentLinkTarget({
      ...common,
      href: '/tmp/other/main.typ'
    })).toBeNull()
    expect(resolveWorkspaceAgentLinkTarget({
      ...common,
      href: '#heading'
    })).toBeNull()
  })
})
