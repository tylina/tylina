import { describe, expect, test } from 'vitest'

import {
  createPersistedDraftWorkspaceRootPath,
  createVirtualWorkspaceRelativePath,
  createVirtualWorkspacePath,
  isPersistedDraftWorkspaceRootPath,
  isVirtualWorkspaceRootPath,
  readPersistedDraftWorkspaceId
} from '@tylina/editor-host/virtual-workspace-path'

describe('virtual workspace path protocol', () => {
  test('classifies only canonical virtual workspace roots', () => {
    expect(isVirtualWorkspaceRootPath('/untitled')).toBe(true)
    expect(isVirtualWorkspaceRootPath('/drafts/20260726-120000')).toBe(true)
    expect(isVirtualWorkspaceRootPath('/drafts/20260726-120000/chapter')).toBe(false)
    expect(isVirtualWorkspaceRootPath('\\drafts\\20260726-120000')).toBe(false)
    expect(isVirtualWorkspaceRootPath('C:\\drafts\\20260726-120000')).toBe(false)
  })

  test('reads a persisted Draft identity without interpreting child paths as roots', () => {
    expect(createPersistedDraftWorkspaceRootPath('example')).toBe('/drafts/example')
    expect(() => createPersistedDraftWorkspaceRootPath('../example')).toThrow()
    expect(() => createPersistedDraftWorkspaceRootPath('..')).toThrow()
    expect(isPersistedDraftWorkspaceRootPath('/drafts/example')).toBe(true)
    expect(isPersistedDraftWorkspaceRootPath('/drafts/example\\nested')).toBe(false)
    expect(readPersistedDraftWorkspaceId('/drafts/example')).toBe('example')
    expect(readPersistedDraftWorkspaceId('/untitled')).toBeNull()
    expect(readPersistedDraftWorkspaceId('/drafts/example/main.typ')).toBeNull()
  })

  test('creates relative paths only for members of the same virtual workspace', () => {
    expect(createVirtualWorkspaceRelativePath({
      rootPath: '/drafts/example',
      path: '/drafts/example/chapters/one.typ'
    })).toBe('chapters/one.typ')
    expect(createVirtualWorkspaceRelativePath({
      rootPath: '/drafts/example',
      path: '/drafts/example'
    })).toBe('')
    expect(createVirtualWorkspaceRelativePath({
      rootPath: '/drafts/example',
      path: '/drafts/other/main.typ'
    })).toBeNull()
    expect(createVirtualWorkspaceRelativePath({
      rootPath: '/drafts/example',
      path: '/drafts/example/../other/main.typ'
    })).toBeNull()
    expect(createVirtualWorkspacePath({
      rootPath: '/drafts/example',
      relativePath: 'chapters/one.typ'
    })).toBe('/drafts/example/chapters/one.typ')
    expect(() => createVirtualWorkspacePath({
      rootPath: '/drafts/example',
      relativePath: '../other/main.typ'
    })).toThrow()
  })
})
