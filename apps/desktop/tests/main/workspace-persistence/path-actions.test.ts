import { join, resolve } from 'node:path'

import { describe, expect, test } from 'vitest'

import { resolveWorkspacePathActionTarget } from
  '../../../src/main/workspace-persistence/path-actions'

describe('workspace host path actions', () => {
  test('maps a persisted Draft root and child through its virtual path boundary', () => {
    const draftsDirPath = '/application/v1/drafts'
    const rootPath = '/drafts/20260802-120000'

    expect(resolveWorkspacePathActionTarget({
      request: { rootPath, path: rootPath },
      draftsDirPath
    })).toBe(join(draftsDirPath, '20260802-120000'))
    expect(resolveWorkspacePathActionTarget({
      request: { rootPath, path: `${rootPath}/chapters/intro.typ` },
      draftsDirPath
    })).toBe(join(draftsDirPath, '20260802-120000', 'chapters', 'intro.typ'))
  })

  test('preserves a native path inside its declared workspace', () => {
    const rootPath = '/Users/example/paper'
    const path = '/Users/example/paper/chapters/intro.typ'

    expect(resolveWorkspacePathActionTarget({
      request: { rootPath, path },
      draftsDirPath: '/application/v1/drafts'
    })).toBe(resolve(path))
  })

  test('rejects paths outside their native or virtual workspace', () => {
    expect(resolveWorkspacePathActionTarget({
      request: {
        rootPath: '/Users/example/paper',
        path: '/Users/example/other/main.typ'
      },
      draftsDirPath: '/application/v1/drafts'
    })).toBeNull()
    expect(resolveWorkspacePathActionTarget({
      request: {
        rootPath: '/drafts/20260802-120000',
        path: '/drafts/other/main.typ'
      },
      draftsDirPath: '/application/v1/drafts'
    })).toBeNull()
  })
})
