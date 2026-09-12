import { describe, expect, test } from 'vitest'

import {
  compareWorkspacePaths,
  createWorkspacePathBasename,
  createWorkspacePathChild,
  createWorkspacePathParent,
  createWorkspacePathRelative,
  isWorkspacePathAtOrInside,
  isWorkspacePathDescendant,
  resolveWorkspacePathReference
} from '@tylina/editor-host/workspace-path'

describe('workspace path identity', () => {
  test('reads names and parents without changing host path style', () => {
    expect(createWorkspacePathBasename('C:\\文档 工作区\\主 文件.typ')).toBe('主 文件.typ')
    expect(createWorkspacePathParent('C:\\文档 工作区\\主 文件.typ'))
      .toBe('C:\\文档 工作区')
    expect(createWorkspacePathParent('\\\\BUILD-SERVER\\团队\\main.typ'))
      .toBe('\\\\BUILD-SERVER\\团队')
    expect(createWorkspacePathParent('/home/example/main.typ')).toBe('/home/example')
    expect(createWorkspacePathParent('README')).toBe('')
  })

  test('creates child paths in the root protocol representation', () => {
    expect(createWorkspacePathChild({
      rootPath: 'C:\\文档 工作区',
      relativePath: 'chapters/第一章.typ'
    })).toBe('C:\\文档 工作区\\chapters\\第一章.typ')
    expect(createWorkspacePathChild({
      rootPath: '\\\\BUILD-SERVER\\团队',
      relativePath: 'chapters/one.typ'
    })).toBe('\\\\BUILD-SERVER\\团队\\chapters\\one.typ')
    expect(createWorkspacePathChild({
      rootPath: '//BUILD-SERVER/团队',
      relativePath: 'chapters/one.typ'
    })).toBe('//BUILD-SERVER/团队/chapters/one.typ')
    expect(createWorkspacePathChild({
      rootPath: '/home/example',
      relativePath: 'chapters/one.typ'
    })).toBe('/home/example/chapters/one.typ')
    expect(createWorkspacePathChild({
      rootPath: '/drafts/example',
      relativePath: 'chapters/one.typ'
    })).toBe('/drafts/example/chapters/one.typ')
  })

  test('compares containment through canonical file URI identities', () => {
    expect(createWorkspacePathRelative({
      rootPath: 'C:\\Projects\\Tylina',
      path: 'c:\\projects\\tylina\\chapters\\one.typ'
    })).toBe('chapters/one.typ')
    expect(createWorkspacePathRelative({
      rootPath: '\\\\BUILD-SERVER\\Team\\Tylina',
      path: '\\\\build-server\\team\\tylina\\Main.typ'
    })).toBe('Main.typ')
    expect(createWorkspacePathRelative({
      rootPath: 'C:\\Projects\\Tylina',
      path: 'D:\\Projects\\Tylina\\main.typ'
    })).toBeNull()
    expect(isWorkspacePathAtOrInside(
      'C:\\Projects\\Tylina',
      'c:\\Projects\\Tylina'
    )).toBe(true)
    expect(isWorkspacePathDescendant(
      'C:\\Projects\\Tylina\\main.typ',
      'c:\\Projects\\Tylina'
    )).toBe(true)
    expect(compareWorkspacePaths(
      'C:\\Projects\\Tylina',
      'c:\\projects\\tylina'
    )).toBe(0)
    expect(compareWorkspacePaths(
      '\\\\BUILD-SERVER\\Team\\Tylina',
      '\\\\build-server\\team\\tylina'
    )).toBe(0)
    expect(compareWorkspacePaths('/Projects/Tylina', '/projects/tylina')).not.toBe(0)
  })

  test('resolves encoded, relative, and platform-native references inside a root', () => {
    expect(resolveWorkspacePathReference({
      rootPath: '/Users/example/My Draft',
      reference: './chapters/first%20draft.typ'
    })).toBe('/Users/example/My Draft/chapters/first draft.typ')
    expect(resolveWorkspacePathReference({
      rootPath: '/Users/example/My Draft',
      reference: 'file:///Users/example/My%20Draft/main.typ'
    })).toBe('/Users/example/My Draft/main.typ')
    expect(resolveWorkspacePathReference({
      rootPath: 'C:\\Projects\\Tylina',
      reference: 'c:\\projects\\tylina\\chapters\\one.typ'
    })).toBe('C:\\projects\\tylina\\chapters\\one.typ')
    expect(resolveWorkspacePathReference({
      rootPath: 'C:\\Projects\\Tylina',
      reference: 'file:///C:/Projects/Tylina/chapters/one.typ'
    })).toBe('C:\\Projects\\Tylina\\chapters\\one.typ')
    expect(resolveWorkspacePathReference({
      rootPath: '/Users/example/My Draft',
      reference: '../outside.typ'
    })).toBeNull()
    expect(resolveWorkspacePathReference({
      rootPath: '/Users/example/My Draft',
      reference: 'https://example.com/main.typ'
    })).toBeNull()
  })
})
