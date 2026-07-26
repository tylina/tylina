import { describe, expect, test } from 'vitest'

import type { PersistedWorkspaceRecord } from '../../../src/shared/workspace-persistence'
import {
  createWorkspaceSaveRecord,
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

  test('does not treat the disk-only file tree resource index as editable content', () => {
    const current = createWorkspace('same')
    current.resources = Object.fromEntries(
      Array.from({ length: 6_000 }, (_, index) => {
        const path = `/workspace/assets/image-${index}.png`
        return [path, { path, kind: 'image' as const }]
      })
    )

    expect(isWorkspaceContentDirty({
      current,
      baseline: createWorkspace('same')
    })).toBe(false)
  })

  test('sends only materialized content and memory resource overlays to save', () => {
    const workspace = createWorkspace('edited')
    workspace.rootAccess = 'filesystem'
    workspace.filePaths = [
      '/workspace/main.typ',
      '/workspace/chapters/one.typ',
      '/workspace/assets/cover.png',
      '/workspace/assets/new.png'
    ]
    workspace.folders = ['/workspace/chapters', '/workspace/assets']
    workspace.resources = {
      '/workspace/assets/cover.png': {
        path: '/workspace/assets/cover.png',
        kind: 'image'
      },
      '/workspace/assets/new.png': {
        path: '/workspace/assets/new.png',
        kind: 'image',
        contentsBase64: 'aW1hZ2U='
      }
    }

    expect(createWorkspaceSaveRecord(workspace)).toEqual({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      rootAccess: 'filesystem',
      activeSourceFilePath: '/workspace/main.typ',
      files: workspace.files,
      resources: {
        '/workspace/assets/new.png': {
          path: '/workspace/assets/new.png',
          kind: 'image',
          contentsBase64: 'aW1hZ2U='
        }
      }
    })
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
