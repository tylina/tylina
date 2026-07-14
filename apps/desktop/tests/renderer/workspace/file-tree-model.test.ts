import { describe, expect, test } from 'vitest'

import {
  canMoveWorkspaceEntryToParent,
  createWorkspaceInternalDragData,
  createWorkspacePathParent,
  parseWorkspaceInternalDragData,
  resolveWorkspaceTreeEditName
} from '../../../src/renderer/src/workspace/file-tree-model'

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
      name: 'one.typ'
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
