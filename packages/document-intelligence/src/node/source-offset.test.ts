import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { sourceContentsForPath, workspaceFilePathForPath } from '../protocol/source-offset'

describe('sidecar source path identity', () => {
  test('requires the provider to preserve the exact workspace protocol path', () => {
    const filePath = 'C:\\Users\\Orange X\\文档\\main.typ'
    const workspace = createWorkspaceState({
      rootPath: 'C:\\Users\\Orange X\\文档',
      mainFilePath: filePath,
      files: { [filePath]: '= Main\n' }
    })

    expect(workspaceFilePathForPath(workspace, filePath)).toBe(filePath)
    expect(sourceContentsForPath(workspace, filePath)).toBe('= Main\n')
    expect(() => workspaceFilePathForPath(
      workspace,
      'C:/Users/Orange X/文档/main.typ'
    )).toThrow('Workspace file is missing')
  })
})
