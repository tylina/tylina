import { describe, expect, test } from 'vitest'

import {
  appendWorkspaceAgentPromptAttachment,
  filterWorkspaceAgentAttachmentCandidates,
  resolveWorkspaceAgentAttachmentDrop
} from '../../../../../packages/editor/src/workspace-agent/attachments'
import {
  createWorkspaceInternalDragData
} from '../../../../../packages/editor/src/workspace/file-tree-model'

describe('workspace agent attachments', () => {
  test('resolves a current-workspace file drag to a relative attachment', () => {
    const data = createWorkspaceInternalDragData({
      rootPath: '/workspace',
      path: '/workspace/chapters/one.typ',
      relativePath: 'chapters/one.typ',
      name: 'one.typ',
      kind: 'file'
    })

    expect(resolveWorkspaceAgentAttachmentDrop({
      data,
      workspaceRootPath: '/workspace'
    })).toEqual({
      status: 'resolved',
      attachment: {
        kind: 'workspace-entry',
        path: 'chapters/one.typ',
        entryKind: 'file'
      }
    })
  })

  test('rejects malformed and foreign-workspace drags', () => {
    expect(resolveWorkspaceAgentAttachmentDrop({
      data: '{',
      workspaceRootPath: '/workspace'
    })).toEqual({ status: 'invalid' })

    expect(resolveWorkspaceAgentAttachmentDrop({
      data: createWorkspaceInternalDragData({
        rootPath: '/other',
        path: '/other/main.typ',
        relativePath: 'main.typ',
        name: 'main.typ',
        kind: 'file'
      }),
      workspaceRootPath: '/workspace'
    })).toEqual({ status: 'wrong-workspace' })
  })

  test('deduplicates files and refreshes a repeated selection snapshot', () => {
    const file = {
      kind: 'workspace-entry' as const,
      path: 'main.typ',
      entryKind: 'file' as const
    }
    expect(appendWorkspaceAgentPromptAttachment([file], file)).toEqual([file])

    const previous = {
      kind: 'selection' as const,
      filePath: 'main.typ',
      startLine: 2,
      endLine: 2,
      source: 'Before'
    }
    const current = { ...previous, source: 'After' }
    expect(appendWorkspaceAgentPromptAttachment([previous], current)).toEqual([current])

    const previousInsertion = {
      kind: 'insertion-point' as const,
      filePath: 'main.typ',
      line: 4,
      column: 3,
      sourceBefore: '= Before\n',
      sourceAfter: 'After'
    }
    const currentInsertion = {
      ...previousInsertion,
      sourceAfter: 'After the insertion point'
    }
    expect(appendWorkspaceAgentPromptAttachment(
      [previousInsertion],
      currentInsertion
    )).toEqual([currentInsertion])
  })

  test('filters attachment candidates by name or relative path', () => {
    const candidates = [{
      name: 'main.typ',
      path: 'main.typ',
      entryKind: 'file' as const
    }, {
      name: 'figures',
      path: 'assets/figures',
      entryKind: 'folder' as const
    }, {
      name: 'chart.svg',
      path: 'assets/figures/chart.svg',
      entryKind: 'file' as const
    }]

    expect(filterWorkspaceAgentAttachmentCandidates(candidates, 'FIG')).toEqual([
      candidates[1],
      candidates[2]
    ])
    expect(filterWorkspaceAgentAttachmentCandidates(candidates, 'main.typ')).toEqual([
      candidates[0]
    ])
    expect(filterWorkspaceAgentAttachmentCandidates(candidates, '  ')).toBe(candidates)
    expect(filterWorkspaceAgentAttachmentCandidates(candidates, '', 2)).toEqual([
      candidates[0],
      candidates[1]
    ])
  })
})
