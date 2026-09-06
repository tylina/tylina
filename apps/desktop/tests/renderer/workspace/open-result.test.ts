import { describe, expect, test } from 'vitest'

import {
  createDraftWorkspaceOpenResult,
  createPathBasename,
  createWorkspaceMainFileOpenResult,
  isBrowsingWorkspaceOpenResult
} from '../../../../../packages/editor/src/workspace/open-result'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

describe('workspace open result', () => {
  test('two drafts created at the same time have independent identities', () => {
    const options = { source: 'A document.', now: 1788610000000 }
    expect(createDraftWorkspaceOpenResult(options).workspace.rootPath)
      .not.toBe(createDraftWorkspaceOpenResult(options).workspace.rootPath)
  })
  test('creates draft workspaces under a timestamped draft root', () => {
    const now = new Date('2026-07-08T12:34:56').getTime()

    const result = createDraftWorkspaceOpenResult({
      source: '= Untitled\n',
      now
    })

    expect(result.workspace.rootPath).toMatch(/^\/drafts\/20260708-123456-/u)
    expect(result.workspace.mainFilePath).toBe(`${result.workspace.rootPath}/main.typ`)
    expect(result.workspace.activeSourceFilePath).toBe(
      result.workspace.mainFilePath
    )
    expect(result.workspace.files[result.workspace.mainFilePath ?? '']?.contents).toBe(
      '= Untitled\n'
    )
    expect(result.recentEntry).toMatchObject({
      kind: 'untitled',
      label: 'Untitled',
      contentSummary: null,
      updatedAt: now
    })
  })

  test('opens a workspace main file without changing workspace files', () => {
    const workspace: PersistedWorkspaceRecord = {
      rootPath: '/Users/example/project',
      mainFilePath: null,
      activeSourceFilePath: null,
      files: {
        '/Users/example/project/main.typ': {
          path: '/Users/example/project/main.typ',
          contents: '= Title\n'
        }
      },
      resources: {}
    }

    const result = createWorkspaceMainFileOpenResult({
      workspace,
      filePath: '/Users/example/project/main.typ',
      now: 7
    })

    expect(result.workspace.files).toBe(workspace.files)
    expect(result.workspace.mainFilePath).toBe('/Users/example/project/main.typ')
    expect(result.workspace.activeSourceFilePath).toBe('/Users/example/project/main.typ')
    expect(result.recentEntry).toMatchObject({
      kind: 'workspace',
      rootPath: '/Users/example/project',
      mainFilePath: '/Users/example/project/main.typ',
      label: 'project',
      updatedAt: 7
    })

    const named = createWorkspaceMainFileOpenResult({ workspace, filePath: result.workspace.mainFilePath!, now: 8,
      recentEntries: [{ ...result.recentEntry, mainFilePath: null, label: '研究项目' }] })
    expect(named.recentEntry).toMatchObject({ label: '研究项目', mainFilePath: result.workspace.mainFilePath, updatedAt: 8 })
  })

  test('identifies a browsing workspace only when no main file is pinned', () => {
    const workspace: PersistedWorkspaceRecord = {
      rootPath: '/workspace',
      mainFilePath: null,
      activeSourceFilePath: null,
      files: {},
      resources: {}
    }
    const result = {
      workspace,
      recentEntry: {
        kind: 'workspace' as const,
        rootPath: '/workspace',
        mainFilePath: null,
        label: 'workspace',
        updatedAt: 1
      }
    }

    expect(isBrowsingWorkspaceOpenResult(result)).toBe(true)
    expect(
      isBrowsingWorkspaceOpenResult({
        ...result,
        workspace: { ...workspace, mainFilePath: '/workspace/main.typ' }
      })
    ).toBe(false)
  })

  test('normalizes path titles', () => {
    expect(createPathBasename('/Users/example/project/')).toBe('project')
    expect(createPathBasename('C:\\Users\\example\\project')).toBe('project')
  })
})
