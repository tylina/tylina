import { describe, expect, test } from 'vitest'

import {
  canMoveWorkspaceEntryToParent,
  createWorkspaceInternalDragData,
  createWorkspacePathParent,
  parseWorkspaceInternalDragData,
  resolveWorkspaceTreeCreateEditorIndex,
  resolveWorkspaceTreeCommitName,
  resolveWorkspaceTreeEditName
} from '../../../../../packages/editor/src/workspace/file-tree-model'

describe('workspace file tree model', () => {
  test('uses the exact filename entered instead of forcing a Typst extension', () => {
    expect(resolveWorkspaceTreeEditName({ kind: 'create-file', value: 'untitled.typ' }))
      .toBe('untitled.typ')
    expect(resolveWorkspaceTreeEditName({ kind: 'create-file', value: 'README' })).toBe('README')
    expect(resolveWorkspaceTreeEditName({ kind: 'create-file', value: '.gitignore' }))
      .toBe('.gitignore')
    expect(resolveWorkspaceTreeEditName({ kind: 'create-file', value: 'notes.md' }))
      .toBe('notes.md')
    expect(resolveWorkspaceTreeEditName({ kind: 'create-file', value: '' })).toBeNull()
    expect(resolveWorkspaceTreeEditName({ kind: 'create-file', value: ' notes.md ' }))
      .toBeNull()
  })

  test('commits only changed names that do not collide with a sibling', () => {
    const entries = [
      { path: '/workspace/main.typ', name: 'main.typ' },
      { path: '/workspace/chapters', name: 'chapters' }
    ]
    expect(resolveWorkspaceTreeCommitName({
      request: { kind: 'create-file', parentPath: '/workspace', depth: 0 },
      value: 'README',
      entries
    })).toBe('README')
    expect(resolveWorkspaceTreeCommitName({
      request: { kind: 'create-file', parentPath: '/workspace', depth: 0 },
      value: 'main.typ',
      entries
    })).toBeNull()
    expect(resolveWorkspaceTreeCommitName({
      request: {
        kind: 'rename',
        path: '/workspace/main.typ',
        parentPath: '/workspace',
        depth: 0,
        initialName: 'main.typ'
      },
      value: 'main.typ',
      entries
    })).toBeNull()
    expect(resolveWorkspaceTreeCommitName({
      request: {
        kind: 'rename',
        path: '/workspace/main.typ',
        parentPath: '/workspace',
        depth: 0,
        initialName: 'main.typ'
      },
      value: 'notes.md',
      entries
    })).toBe('notes.md')
  })

  test('rejects case-only sibling collisions on Windows host paths', () => {
    expect(resolveWorkspaceTreeCommitName({
      request: {
        kind: 'create-file',
        parentPath: 'C:\\Users\\Orange X\\文档',
        depth: 0
      },
      value: 'MAIN.TYP',
      entries: [{
        path: 'c:\\users\\orange x\\文档\\main.typ',
        name: 'main.typ'
      }]
    })).toBeNull()
  })

  test('places create editors at their natural sorted tree position', () => {
    const entries = [
      { kind: 'folder' as const, path: '/workspace/chapters' },
      { kind: 'file' as const, path: '/workspace/chapters/intro.typ' },
      { kind: 'folder' as const, path: '/workspace/images' },
      { kind: 'file' as const, path: '/workspace/images/logo.svg' },
      { kind: 'file' as const, path: '/workspace/main.typ' }
    ]

    expect(resolveWorkspaceTreeCreateEditorIndex({
      request: { kind: 'create-folder', parentPath: '/workspace', depth: 0 },
      entries
    })).toBe(4)
    expect(resolveWorkspaceTreeCreateEditorIndex({
      request: { kind: 'create-file', parentPath: '/workspace', depth: 0 },
      entries
    })).toBe(5)
    expect(resolveWorkspaceTreeCreateEditorIndex({
      request: { kind: 'create-folder', parentPath: '/workspace/chapters', depth: 1 },
      entries
    })).toBe(1)
    expect(resolveWorkspaceTreeCreateEditorIndex({
      request: { kind: 'create-file', parentPath: '/workspace/chapters', depth: 1 },
      entries
    })).toBe(2)
  })

  test('rejects names that could escape the selected parent folder', () => {
    expect(resolveWorkspaceTreeEditName({ kind: 'create-file', value: '../notes.md' })).toBeNull()
    expect(resolveWorkspaceTreeEditName({ kind: 'create-folder', value: 'chapters/one' }))
      .toBeNull()
    expect(resolveWorkspaceTreeEditName({ kind: 'rename', value: '..' })).toBeNull()
  })

  test('round-trips internal drag data and rejects invalid payloads', () => {
    const payload = {
      rootPath: '/workspace',
      path: '/workspace/chapters/one.typ',
      relativePath: 'chapters/one.typ',
      name: 'one.typ',
      kind: 'file' as const
    }
    expect(parseWorkspaceInternalDragData(createWorkspaceInternalDragData(payload)))
      .toEqual(payload)
    expect(parseWorkspaceInternalDragData('{')).toBeNull()
    expect(parseWorkspaceInternalDragData(JSON.stringify({ path: payload.path }))).toBeNull()
  })

  test('only offers moves that change parent and cannot create a descendant cycle', () => {
    expect(canMoveWorkspaceEntryToParent({
      sourcePath: '/workspace/one.typ',
      targetParentPath: '/workspace/chapters'
    })).toBe(true)
    expect(canMoveWorkspaceEntryToParent({
      sourcePath: '/workspace/one.typ',
      targetParentPath: '/workspace'
    })).toBe(false)
    expect(canMoveWorkspaceEntryToParent({
      sourcePath: '/workspace/chapters',
      targetParentPath: '/workspace/chapters/nested'
    })).toBe(false)
    expect(createWorkspacePathParent('/workspace/one.typ')).toBe('/workspace')
    expect(createWorkspacePathParent('README')).toBe('')
  })
})
