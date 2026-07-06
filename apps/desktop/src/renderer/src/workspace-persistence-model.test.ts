import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  createInitialEditorStateFromWorkspace,
  createInitialLoadingEditorStateFromWorkspace,
  switchEditorWorkspaceMainFile
} from './editor-state'
import {
  createEditorStateFromPersistedWorkspaceSession,
  createPersistedWorkspaceSessionFromEditorState
} from './workspace-persistence-model'

describe('workspace persistence model', () => {
  test('serializes the active workspace, main file, active file, mode, and sidebar state', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Main\n',
        '/untitled/notes.typ': '= Notes\n'
      }
    })
    const state = {
      ...createInitialEditorStateFromWorkspace(workspace),
      mode: 'split' as const,
      activeSourceFilePath: '/untitled/notes.typ'
    }

    expect(
      createPersistedWorkspaceSessionFromEditorState({
        state,
        sidebarCollapsed: false,
        now: 456
      })
    ).toEqual({
      version: 1,
      updatedAt: 456,
      sidebarCollapsed: false,
      currentWorkspaceRootPath: '/untitled',
      activeSourceFilePath: '/untitled/notes.typ',
      mode: 'split',
      workspaces: [
        {
          rootPath: '/untitled',
          mainFilePath: '/untitled/main.typ',
          activeSourceFilePath: '/untitled/notes.typ',
          files: {
            '/untitled/main.typ': { path: '/untitled/main.typ', contents: '= Main\n' },
            '/untitled/notes.typ': { path: '/untitled/notes.typ', contents: '= Notes\n' }
          },
          resources: {}
        }
      ],
      recentEntries: [
        {
          kind: 'untitled',
          rootPath: '/untitled',
          mainFilePath: '/untitled/main.typ',
          label: 'Untitled',
          contentSummary: 'Main',
          updatedAt: 456
        }
      ]
    })
  })

  test('keeps existing recent entries while refreshing the current entry timestamp', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/orangex4/Desktop',
      mainFilePath: '/Users/orangex4/Desktop/scratch.typ',
      files: {
        '/Users/orangex4/Desktop/scratch.typ': '= Scratch\n'
      }
    })
    const state = createInitialEditorStateFromWorkspace(workspace)

    const session = createPersistedWorkspaceSessionFromEditorState({
      state,
      sidebarCollapsed: true,
      now: 50,
      recentEntries: [
        {
          kind: 'file',
          rootPath: '/Users/orangex4/Desktop/scratch.typ',
          mainFilePath: '/Users/orangex4/Desktop/scratch.typ',
          label: 'scratch.typ',
          updatedAt: 10
        },
        {
          kind: 'workspace',
          rootPath: '/Users/orangex4/workspace/paper',
          mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
          label: 'paper',
          updatedAt: 20
        }
      ]
    })

    expect(session.recentEntries).toEqual([
      {
        kind: 'file',
        rootPath: '/Users/orangex4/Desktop/scratch.typ',
        mainFilePath: '/Users/orangex4/Desktop/scratch.typ',
        label: 'scratch.typ',
        contentSummary: 'Scratch',
        updatedAt: 50
      },
      {
        kind: 'workspace',
        rootPath: '/Users/orangex4/workspace/paper',
        mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
        label: 'paper',
        updatedAt: 20
      }
    ])
  })

  test('restores an untitled draft into loading state without persisting rendered output', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Main\n',
        '/untitled/notes.typ': '= Notes\n'
      }
    })
    const original = {
      ...switchEditorWorkspaceMainFile(
        createInitialLoadingEditorStateFromWorkspace(workspace),
        '/untitled/notes.typ'
      ),
      activeSourceFilePath: '/untitled/main.typ',
      mode: 'split' as const
    }
    const session = createPersistedWorkspaceSessionFromEditorState({
      state: original,
      sidebarCollapsed: true,
      now: 789
    })

    const restored = createEditorStateFromPersistedWorkspaceSession(session, {
      hasDocumentIntelligence: true
    })

    expect(restored.workspace.rootPath).toBe('/untitled')
    expect(restored.workspace.mainFilePath).toBe('/untitled/notes.typ')
    expect(restored.activeSourceFilePath).toBe('/untitled/main.typ')
    expect(restored.source).toBe('= Notes\n')
    expect(restored.mode).toBe('split')
    expect(restored.compileStatus).toBe('first-render-pending')
    expect(restored.preview.kind).toBe('loading')
    expect(restored.preview.svgPages).toEqual([])
    expect(restored.workspace.sourceRevision).toBe(0)
    expect(restored.workspace.renderGeneration).toBe(0)
  })

  test('drops invalid persisted workspaces and falls back to the default initial state', () => {
    const restored = createEditorStateFromPersistedWorkspaceSession(
      {
        version: 1,
        updatedAt: 1,
        sidebarCollapsed: true,
        currentWorkspaceRootPath: '/broken',
        activeSourceFilePath: '/broken/main.typ',
        mode: 'split',
        workspaces: [
          {
            rootPath: '/broken',
            mainFilePath: '/broken/main.typ',
            activeSourceFilePath: '/broken/main.typ',
            files: {},
            resources: {}
          }
        ],
        recentEntries: []
      },
      { hasDocumentIntelligence: false }
    )

    expect(restored.workspace.rootPath).toBe('/untitled')
    expect(restored.compileStatus).toBe('scaffold')
    expect(restored.preview.kind).toBe('scaffold')
  })
})
