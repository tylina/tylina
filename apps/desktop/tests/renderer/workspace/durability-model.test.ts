import { describe, expect, test } from 'vitest'

import type { PersistedWorkspaceRecord } from '../../../src/shared/workspace-persistence'
import {
  findConcurrentWorkspaceChanges,
  isWorkspaceContentDirty
} from '../../../src/renderer/src/workspace/durability-model'

describe('workspace durability model', () => {
  test('distinguishes an ordinary disk refresh from a concurrent edit conflict', () => {
    const previousDisk = createWorkspace('before')
    expect(findConcurrentWorkspaceChanges({
      current: createWorkspace('before'),
      previousDisk,
      nextDisk: createWorkspace('outside')
    })).toEqual([])
    expect(findConcurrentWorkspaceChanges({
      current: createWorkspace('inside'),
      previousDisk,
      nextDisk: createWorkspace('outside')
    })).toEqual(['/workspace/main.typ'])
  })

  test('reports clean content after the saved baseline catches up', () => {
    expect(isWorkspaceContentDirty({
      current: createWorkspace('after'),
      baseline: createWorkspace('before')
    })).toBe(true)
    expect(isWorkspaceContentDirty({
      current: createWorkspace('after'),
      baseline: createWorkspace('after')
    })).toBe(false)
  })
})

function createWorkspace(contents: string): PersistedWorkspaceRecord {
  return {
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    activeSourceFilePath: '/workspace/main.typ',
    files: {
      '/workspace/main.typ': { path: '/workspace/main.typ', contents }
    },
    resources: {}
  }
}
