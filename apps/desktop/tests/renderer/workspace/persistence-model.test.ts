import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  applyRenderedSvgPages,
  createInitialEditorStateFromWorkspace,
  createInitialLoadingEditorStateFromWorkspace,
  switchEditorWorkspaceMainFile,
  toggleDocumentFileFocus,
  toggleDocumentFileInvisible
} from '../../../../../packages/editor/src/editor/state'
import {
  createEditorStateFromPersistedWorkspaceSession,
  createPersistedWorkspaceRecord,
  createPersistedWorkspaceSessionFromEditorState,
  createWorkspaceSessionSaveRequest,
  createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord,
  createBrowsingWorkspaceRecordFromPersistedWorkspaceSession,
  applyPersistedWorkspaceOpenResultToState,
  reconcileWorkspaceFolderSnapshot,
  removeDeletedWorkspacePathFromRecord,
  createPersistedRecentEntryId,
  filterPersistedRecentEntriesByRemovedIds,
  removePersistedRecentEntry,
  selectNextPersistedRecentEntryAfterRemoval
} from '../../../../../packages/editor/src/workspace/persistence-model'
import { readWorkspaceMainSource } from '../../../../../packages/editor/src/editor/workspace-source'

const draftId = '20260706-154530'
const draftRootPath = `/drafts/${draftId}`
const draftMainFilePath = `${draftRootPath}/main.typ`
const draftNotesFilePath = `${draftRootPath}/notes.typ`

describe('workspace persistence model', () => {
  test('refresh preserves local file removal until its save while retaining unloaded files', () => {
    const mainFilePath = '/workspace/main.typ'
    const removed = '/workspace/template.typ'
    const unloaded = '/workspace/unloaded.typ'
    const previousDisk = { rootPath: '/workspace', mainFilePath, activeSourceFilePath: mainFilePath,
      filePaths: [mainFilePath, removed, unloaded], resources: {}, files: {
        [mainFilePath]: { path: mainFilePath, contents: 'Main' },
        [removed]: { path: removed, contents: 'Template' },
        [unloaded]: { path: unloaded, contents: 'Unloaded' }
      } }
    const current = { ...previousDisk, filePaths: [mainFilePath, unloaded],
      files: { [mainFilePath]: previousDisk.files[mainFilePath] } }
    const reconciled = reconcileWorkspaceFolderSnapshot({ current, previousDisk, nextDisk: previousDisk })
    expect(reconciled.files[removed]).toBeUndefined()
    expect(reconciled.filePaths).toEqual([mainFilePath, unloaded])
    expect(reconciled.files[unloaded].contents).toBe('Unloaded')
  })
  test('opens an empty draft with its first Document caret ready', () => {
    const state = createInitialLoadingEditorStateFromWorkspace(
      createWorkspaceState({
        rootPath: draftRootPath,
        mainFilePath: draftMainFilePath,
        files: { [draftMainFilePath]: '' }
      }),
      'entry'
    )

    expect(state.workspace.files[draftMainFilePath]?.contents).toBe('')
    expect(state.selectedSourceRange).toMatchObject({
      filePath: draftMainFilePath,
      start: { path: draftMainFilePath, offset: 0 },
      end: { path: draftMainFilePath, offset: 0 }
    })
    expect(state.documentAnchor?.anchorSource).toBe('\u00A0')
  })

  test('compacts external workspace sessions before they cross the persistence IPC boundary', () => {
    const mainFilePath = '/project/main.typ'
    const state = createInitialEditorStateFromWorkspace(createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      files: { [mainFilePath]: '= Large external document\nSECRET_EXTERNAL_BODY\n' },
      resources: {
        '/project/image.bin': {
          path: '/project/image.bin',
          kind: 'other',
          contentsBase64: Buffer.alloc(1024, 9).toString('base64')
        }
      }
    }))
    const session = createPersistedWorkspaceSessionFromEditorState({
      state,
      sidebarCollapsed: true,
      now: 456
    })

    const request = createWorkspaceSessionSaveRequest(session)

    expect(request.draftWorkspace).toBeUndefined()
    expect(JSON.stringify(request)).not.toContain('SECRET_EXTERNAL_BODY')
    expect(JSON.stringify(request)).not.toContain(Buffer.alloc(1024, 9).toString('base64'))
    expect(request.currentWorkspace).toMatchObject({
      workspaceRootPath: '/project',
      activeSourceFilePath: mainFilePath,
      entry: { kind: 'workspace', mainFilePath }
    })
  })

  test('sends only the accepted baseline for the draft being persisted', () => {
    const state = createInitialEditorStateFromWorkspace(createWorkspaceState({
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      files: { [draftMainFilePath]: '= Locally edited\n' }
    }))
    const session = createPersistedWorkspaceSessionFromEditorState({
      state,
      sidebarCollapsed: true,
      now: 456
    })
    const acceptedBaseline = {
      ...session.workspaces[0]!,
      files: {
        [draftMainFilePath]: {
          path: draftMainFilePath,
          contents: '= Accepted disk contents\n'
        }
      }
    }

    expect(
      createWorkspaceSessionSaveRequest(session, acceptedBaseline)
    ).toMatchObject({
      draftWorkspace: session.workspaces[0],
      draftBaseline: acceptedBaseline
    })
    expect(
      createWorkspaceSessionSaveRequest(session, {
        ...acceptedBaseline,
        rootPath: '/drafts/another'
      }).draftBaseline
    ).toBeUndefined()
    expect(
      createWorkspaceSessionSaveRequest(session, acceptedBaseline, {
        includeDraftContents: false
      })
    ).not.toHaveProperty('draftWorkspace')
  })

  test('projects immutable workspace indexes without copying them on every source revision', () => {
    const mainFilePath = '/project/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      rootAccess: 'filesystem',
      filePaths: [mainFilePath, '/project/assets/cover.png'],
      files: { [mainFilePath]: '= Main\n' },
      resources: {
        '/project/assets/cover.png': {
          path: '/project/assets/cover.png',
          kind: 'image'
        }
      }
    })
    const folders = ['/project/assets']
    const record = createPersistedWorkspaceRecord({
      workspace,
      activeSourceFilePath: mainFilePath,
      folders
    })

    expect(record.filePaths).toBe(workspace.filePaths)
    expect(record.files).toBe(workspace.files)
    expect(record.resources).toBe(workspace.resources)
    expect(record.folders).toBe(folders)
  })

  test('does not traverse the immutable workspace path index during text-only persistence', () => {
    const mainFilePath = '/project/main.typ'
    let pathIndexIterations = 0
    const filePaths = new Proxy(
      [
        mainFilePath,
        ...Array.from(
          { length: 6_000 },
          (_, index) => `/project/assets/image-${index}.png`
        )
      ],
      {
        get(target, property, receiver) {
          if (property === Symbol.iterator) pathIndexIterations += 1
          return Reflect.get(target, property, receiver)
        }
      }
    )
    const workspace = {
      ...createWorkspaceState({
        rootPath: '/project',
        mainFilePath,
        rootAccess: 'filesystem',
        files: { [mainFilePath]: '= Main\n' }
      }),
      filePaths
    }
    const policy = {
      focusFilePath: mainFilePath,
      visibilityOverrides: {}
    }

    const record = createPersistedWorkspaceRecord({
      workspace,
      activeSourceFilePath: mainFilePath,
      documentFileNavigationPolicy: policy
    })

    expect(pathIndexIterations).toBe(0)
    expect(record.filePaths).toBe(filePaths)
    expect(record.documentFileNavigationPolicy).toBe(policy)
  })

  test('merges disk tree changes without overwriting locally edited Typst source', () => {
    const rootPath = '/project'
    const mainFilePath = `${rootPath}/main.typ`
    const previousDisk = {
      rootPath,
      mainFilePath,
      activeSourceFilePath: mainFilePath,
      files: {
        [mainFilePath]: { path: mainFilePath, contents: '= Main\n' }
      },
      resources: {}
    }
    const current = {
      ...previousDisk,
      files: {
        [mainFilePath]: { path: mainFilePath, contents: '= Locally edited\n' }
      }
    }
    const pdfPath = `${rootPath}/main.pdf`
    const nextDisk = {
      ...previousDisk,
      files: {
        [mainFilePath]: { path: mainFilePath, contents: '= Externally edited\n' }
      },
      resources: {
        [pdfPath]: { path: pdfPath, kind: 'other' as const, contentsBase64: 'JVBERg==' }
      }
    }

    expect(
      reconcileWorkspaceFolderSnapshot({ current, previousDisk, nextDisk })
    ).toEqual({
      ...current,
      resources: nextDisk.resources
    })
  })

  test('accepts external Typst edits when the in-memory file still matches the prior disk snapshot', () => {
    const rootPath = '/project'
    const mainFilePath = `${rootPath}/main.typ`
    const previousDisk = {
      rootPath,
      mainFilePath,
      activeSourceFilePath: mainFilePath,
      files: {
        [mainFilePath]: { path: mainFilePath, contents: '= Main\n' }
      },
      resources: {}
    }
    const nextDisk = {
      ...previousDisk,
      files: {
        [mainFilePath]: { path: mainFilePath, contents: '= External\n' }
      }
    }

    expect(
      reconcileWorkspaceFolderSnapshot({
        current: previousDisk,
        previousDisk,
        nextDisk
      }).files[mainFilePath]?.contents
    ).toBe('= External\n')
  })

  test('honors an explicit tree deletion even when the deleted file had unsaved contents', () => {
    const rootPath = '/project'
    const mainFilePath = `${rootPath}/main.typ`
    const deletedPath = `${rootPath}/drafts/notes.typ`
    const current = {
      rootPath,
      mainFilePath,
      activeSourceFilePath: deletedPath,
      files: {
        [mainFilePath]: { path: mainFilePath, contents: '= Main\n' },
        [deletedPath]: { path: deletedPath, contents: '= Unsaved notes\n' }
      },
      resources: {}
    }
    const nextDisk = {
      ...current,
      activeSourceFilePath: mainFilePath,
      files: {
        [mainFilePath]: current.files[mainFilePath]
      }
    }

    expect(removeDeletedWorkspacePathFromRecord({ current, nextDisk, deletedPath }))
      .toEqual({
        ...current,
        activeSourceFilePath: mainFilePath,
        files: nextDisk.files
      })
  })
  test('serializes the active workspace, main file, active file, mode, and sidebar state', () => {
    const workspace = createWorkspaceState({
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      files: {
        [draftMainFilePath]: '= Main\n',
        [draftNotesFilePath]: '= Notes\n'
      }
    })
    const state = {
      ...createInitialEditorStateFromWorkspace(workspace),
      mode: 'split' as const,
      activeSourceFilePath: draftNotesFilePath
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
      currentWorkspaceRootPath: draftRootPath,
      currentRecentEntryKind: 'untitled',
      activeSourceFilePath: draftNotesFilePath,
      mode: 'split',
      workspaces: [
        {
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          activeSourceFilePath: draftNotesFilePath,
          files: {
            [draftMainFilePath]: { path: draftMainFilePath, contents: '= Main\n' },
            [draftNotesFilePath]: { path: draftNotesFilePath, contents: '= Notes\n' }
          },
          resources: {}
        }
      ],
      recentEntries: [
        {
          kind: 'untitled',
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          label: 'Untitled',
          contentSummary: 'Main',
          updatedAt: 456
        }
      ]
    })
  })

  test('persists the active workspace main-document summary for recent search', () => {
    const mainFilePath = '/Users/example/workspace/paper/main.typ'
    const state = createInitialEditorStateFromWorkspace(createWorkspaceState({
      rootPath: '/Users/example/workspace/paper',
      mainFilePath,
      files: { [mainFilePath]: '= Semantic Editing\n' }
    }))

    expect(createPersistedWorkspaceSessionFromEditorState({
      state,
      sidebarCollapsed: false,
      now: 456
    }).recentEntries).toEqual([{
      kind: 'workspace',
      rootPath: '/Users/example/workspace/paper',
      mainFilePath,
      label: 'paper',
      contentSummary: 'Semantic Editing',
      updatedAt: 456
    }])
  })

  test('round-trips explicit Document file navigation preferences', () => {
    const rootPath = '/project'
    const mainFilePath = `${rootPath}/main.typ`
    const templateFilePath = `${rootPath}/template.typ`
    const chapterFilePath = `${rootPath}/chapter.typ`
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath,
      files: {
        [mainFilePath]: '= Main',
        [templateFilePath]: 'Template',
        [chapterFilePath]: 'Chapter'
      }
    })
    const state = toggleDocumentFileFocus(
      toggleDocumentFileInvisible(
        createInitialEditorStateFromWorkspace(workspace),
        templateFilePath
      ),
      chapterFilePath
    )
    const session = createPersistedWorkspaceSessionFromEditorState({
      state,
      sidebarCollapsed: false,
      now: 456
    })

    expect(session.workspaces[0]?.documentFileNavigationPolicy).toEqual({
      focusFilePath: chapterFilePath,
      visibilityOverrides: { [templateFilePath]: 'visible' }
    })
    expect(createEditorStateFromPersistedWorkspaceSession(session, {
      hasDocumentIntelligence: false
    }).documentFileNavigationPolicy).toEqual({
      focusFilePath: chapterFilePath,
      visibilityOverrides: { [templateFilePath]: 'visible' }
    })
  })

  test('keeps existing recent entries while refreshing the current entry timestamp', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/example/Desktop',
      mainFilePath: '/Users/example/Desktop/scratch.typ',
      files: {
        '/Users/example/Desktop/scratch.typ': '= Scratch\n'
      }
    })
    const state = createInitialEditorStateFromWorkspace(workspace, 'entry')

    const session = createPersistedWorkspaceSessionFromEditorState({
      state,
      sidebarCollapsed: true,
      now: 50,
      recentEntries: [
        {
          kind: 'file',
          rootPath: '/Users/example/Desktop/scratch.typ',
          mainFilePath: '/Users/example/Desktop/scratch.typ',
          label: 'scratch.typ',
          updatedAt: 10
        },
        {
          kind: 'workspace',
          rootPath: '/Users/example/workspace/paper',
          mainFilePath: '/Users/example/workspace/paper/main.typ',
          label: 'paper',
          updatedAt: 20
        }
      ]
    })

    expect(session.recentEntries).toEqual([
      {
        kind: 'file',
        rootPath: '/Users/example/Desktop/scratch.typ',
        mainFilePath: '/Users/example/Desktop/scratch.typ',
        label: 'scratch.typ',
        contentSummary: 'Scratch',
        updatedAt: 50
      },
      {
        kind: 'workspace',
        rootPath: '/Users/example/workspace/paper',
        mainFilePath: '/Users/example/workspace/paper/main.typ',
        label: 'paper',
        updatedAt: 20
      }
    ])
  })

  test('preserves standalone-file identity beside a newer recent for its parent folder', () => {
    const rootPath = '/Users/example/Desktop'
    const mainFilePath = `${rootPath}/scratch.typ`
    const state = createInitialEditorStateFromWorkspace(
      createWorkspaceState({
        rootPath,
        mainFilePath,
        files: {
          [mainFilePath]: '= Scratch\n'
        }
      }),
      'entry'
    )
    const session = createPersistedWorkspaceSessionFromEditorState({
      state,
      sidebarCollapsed: false,
      now: 50,
      recentEntries: [
        {
          kind: 'workspace',
          rootPath,
          mainFilePath: null,
          label: 'Desktop',
          updatedAt: 100
        },
        {
          kind: 'file',
          rootPath: mainFilePath,
          mainFilePath,
          label: 'scratch.typ',
          updatedAt: 40
        }
      ]
    })

    expect(session.currentRecentEntryKind).toBe('file')
    expect(session.recentEntries.find((entry) => entry.kind === 'file')?.updatedAt).toBe(50)
    expect(createWorkspaceSessionSaveRequest(session).currentWorkspace.entry.kind).toBe('file')
    expect(
      createEditorStateFromPersistedWorkspaceSession(session, {
        hasDocumentIntelligence: false
      }).documentInteractionScope
    ).toBe('entry')
  })

  test('uses Untitled as the visible draft title instead of the stable draft id', () => {
    const workspace = createWorkspaceState({
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      files: {
        [draftMainFilePath]: '= Draft\n'
      }
    })

    const session = createPersistedWorkspaceSessionFromEditorState({
      state: createInitialEditorStateFromWorkspace(workspace),
      sidebarCollapsed: true,
      now: 60
    })

    expect(session.recentEntries[0]).toEqual({
      kind: 'untitled',
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      label: 'Untitled',
      contentSummary: 'Draft',
      updatedAt: 60
    })
  })

  test('restores an untitled draft into loading state without persisting rendered output', () => {
    const workspace = createWorkspaceState({
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      files: {
        [draftMainFilePath]: '= Main\n',
        [draftNotesFilePath]: '= Notes\n'
      }
    })
    const original = {
      ...switchEditorWorkspaceMainFile(
        createInitialLoadingEditorStateFromWorkspace(workspace),
        draftNotesFilePath
      ),
      activeSourceFilePath: draftMainFilePath,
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

    expect(restored.workspace.rootPath).toBe(draftRootPath)
    expect(restored.workspace.mainFilePath).toBe(draftNotesFilePath)
    expect(restored.activeSourceFilePath).toBe(draftMainFilePath)
    expect(readWorkspaceMainSource(restored.workspace)).toBe('= Notes\n')
    expect(restored.mode).toBe('split')
    expect(restored.compileStatus).toBe('first-render-pending')
    expect(restored.preview.kind).toBe('loading')
    expect(restored.preview.svgPages).toEqual([])
    expect(restored.workspace.sourceRevision).toBe(0)
    expect(restored.workspace.renderGeneration).toBe(0)
  })

  test('applies opened draft, standalone file, and workspace results without changing their kind', () => {
    const currentState = {
      ...createInitialEditorStateFromWorkspace(
        createWorkspaceState({
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          files: {
            [draftMainFilePath]: '= Draft\n'
          }
        })
      ),
      mode: 'split' as const,
      activeEditingSurface: 'source' as const
    }

    const fileMainPath = '/Users/example/Desktop/scratch.typ'
    const fileResult = applyPersistedWorkspaceOpenResultToState({
      currentState,
      sidebarCollapsed: true,
      hasDocumentIntelligence: false,
      recentEntries: [],
      result: {
        workspace: {
          rootPath: '/Users/example/Desktop',
          mainFilePath: fileMainPath,
          activeSourceFilePath: fileMainPath,
          files: {
            [fileMainPath]: { path: fileMainPath, contents: '= Scratch\n' }
          },
          resources: {}
        },
        recentEntry: {
          kind: 'file',
          rootPath: fileMainPath,
          mainFilePath: fileMainPath,
          label: 'scratch.typ',
          updatedAt: 10
        }
      }
    })
    expect(fileResult.state.workspace.rootPath).toBe('/Users/example/Desktop')
    expect(fileResult.state.mode).toBe('document')
    expect(fileResult.state.activeEditingSurface).toBe('document')
    expect(fileResult.session.mode).toBe('document')
    expect(fileResult.state.documentInteractionScope).toBe('entry')
    expect(fileResult.recentEntries[0]?.kind).toBe('file')

    const workspaceMainPath = '/Users/example/workspace/book/main.typ'
    const workspaceResult = applyPersistedWorkspaceOpenResultToState({
      currentState: {
        ...fileResult.state,
        mode: 'split',
        activeEditingSurface: 'source'
      },
      sidebarCollapsed: true,
      hasDocumentIntelligence: false,
      recentEntries: fileResult.recentEntries,
      result: {
        workspace: {
          rootPath: '/Users/example/workspace/book',
          mainFilePath: workspaceMainPath,
          activeSourceFilePath: workspaceMainPath,
          files: {
            [workspaceMainPath]: { path: workspaceMainPath, contents: '= Book\n' }
          },
          resources: {}
        },
        recentEntry: {
          kind: 'workspace',
          rootPath: '/Users/example/workspace/book',
          mainFilePath: workspaceMainPath,
          label: 'book',
          updatedAt: 20
        }
      }
    })
    expect(workspaceResult.state.workspace.rootPath).toBe('/Users/example/workspace/book')
    expect(workspaceResult.state.mode).toBe('document')
    expect(workspaceResult.state.activeEditingSurface).toBe('document')
    expect(workspaceResult.state.documentInteractionScope).toBe('workspace')
    expect(workspaceResult.recentEntries[0]?.kind).toBe('workspace')

    const draftResult = applyPersistedWorkspaceOpenResultToState({
      currentState: {
        ...workspaceResult.state,
        mode: 'split',
        activeEditingSurface: 'source'
      },
      sidebarCollapsed: true,
      hasDocumentIntelligence: false,
      recentEntries: workspaceResult.recentEntries,
      result: {
        workspace: {
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          activeSourceFilePath: draftMainFilePath,
          files: {
            [draftMainFilePath]: { path: draftMainFilePath, contents: '= Draft\n' }
          },
          resources: {}
        },
        recentEntry: {
          kind: 'untitled',
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          label: 'Untitled',
          updatedAt: 30
        }
      }
    })
    expect(draftResult.state.workspace.rootPath).toBe(draftRootPath)
    expect(draftResult.state.mode).toBe('document')
    expect(draftResult.state.activeEditingSurface).toBe('document')
    expect(draftResult.state.documentInteractionScope).toBe('entry')
    expect(draftResult.recentEntries.map((entry) => entry.kind)).toEqual([
      'untitled',
      'workspace',
      'file'
    ])
  })

  test('reopening the already active workspace keeps the current rendered editor state', () => {
    const currentState = applyRenderedSvgPages(
      {
        ...createInitialEditorStateFromWorkspace(
          createWorkspaceState({
            rootPath: '/Users/example/workspace/book',
            mainFilePath: '/Users/example/workspace/book/main.typ',
            files: {
              '/Users/example/workspace/book/main.typ': '= Book\n'
            }
          })
        ),
        mode: 'split' as const,
        activeEditingSurface: 'document' as const
      },
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
        }
      ]
    )

    const result = applyPersistedWorkspaceOpenResultToState({
      currentState,
      sidebarCollapsed: false,
      hasDocumentIntelligence: true,
      recentEntries: [],
      result: {
        workspace: {
          rootPath: currentState.workspace.rootPath,
          mainFilePath: currentState.workspace.mainFilePath,
          activeSourceFilePath: currentState.activeSourceFilePath,
          files: {
            [currentState.workspace.mainFilePath]: {
              path: currentState.workspace.mainFilePath,
              contents: '= Book\n'
            }
          },
          resources: {}
        },
        recentEntry: {
          kind: 'workspace',
          rootPath: currentState.workspace.rootPath,
          mainFilePath: currentState.workspace.mainFilePath,
          label: 'book',
          updatedAt: 40
        }
      }
    })

    expect(result.state).toBe(currentState)
    expect(result.state.preview.kind).toBe('typst')
    expect(result.state.compileStatus).toBe('success')
    expect(result.session.mode).toBe('split')
    expect(result.session.currentWorkspaceRootPath).toBe(currentState.workspace.rootPath)
  })

  test('creates a persisted session for a no-main browsing workspace without inventing a main file', () => {
    const workspaceRecord = {
      rootPath: '/Users/example/workspace/book',
      mainFilePath: null,
      activeSourceFilePath: null,
      files: {
        '/Users/example/workspace/book/main.typ': {
          path: '/Users/example/workspace/book/main.typ',
          contents: '= Book\n'
        },
        '/Users/example/workspace/book/chapter.typ': {
          path: '/Users/example/workspace/book/chapter.typ',
          contents: '= Chapter\n'
        }
      },
      resources: {}
    }

    const session = createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord({
      record: workspaceRecord,
      sidebarCollapsed: false,
      mode: 'document',
      now: 80,
      recentEntries: [
        {
          kind: 'workspace',
          rootPath: workspaceRecord.rootPath,
          mainFilePath: null,
          label: 'book',
          updatedAt: 20
        }
      ]
    })

    expect(session).toEqual({
      version: 1,
      updatedAt: 80,
      sidebarCollapsed: false,
      currentWorkspaceRootPath: workspaceRecord.rootPath,
      currentRecentEntryKind: 'workspace',
      activeSourceFilePath: null,
      mode: 'document',
      workspaces: [workspaceRecord],
      recentEntries: [
        {
          kind: 'workspace',
          rootPath: workspaceRecord.rootPath,
          mainFilePath: null,
          label: 'book',
          contentSummary: null,
          updatedAt: 80
        }
      ]
    })
  })

  test('restores a persisted no-main workspace as a browsing workspace record', () => {
    const workspaceRecord = {
      rootPath: '/Users/example/workspace/book',
      mainFilePath: null,
      activeSourceFilePath: null,
      files: {
        '/Users/example/workspace/book/main.typ': {
          path: '/Users/example/workspace/book/main.typ',
          contents: '= Book\n'
        }
      },
      resources: {}
    }
    const session = {
      version: 1 as const,
      updatedAt: 90,
      sidebarCollapsed: false,
      currentWorkspaceRootPath: workspaceRecord.rootPath,
      activeSourceFilePath: null,
      mode: 'document' as const,
      workspaces: [workspaceRecord],
      recentEntries: [
        {
          kind: 'workspace' as const,
          rootPath: workspaceRecord.rootPath,
          mainFilePath: null,
          label: 'book',
          updatedAt: 90
        }
      ]
    }

    expect(createBrowsingWorkspaceRecordFromPersistedWorkspaceSession(session)).toBe(
      workspaceRecord
    )
    expect(
      createEditorStateFromPersistedWorkspaceSession(session, {
        hasDocumentIntelligence: true
      }).workspace.rootPath
    ).not.toBe(workspaceRecord.rootPath)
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

  test('removes a matching recent entry by stable workspace identity', () => {
    const entries = [
      {
        kind: 'untitled' as const,
        rootPath: draftRootPath,
        mainFilePath: draftMainFilePath,
        label: 'Untitled',
        updatedAt: 30
      },
      {
        kind: 'file' as const,
        rootPath: '/Users/example/Desktop/scratch.typ',
        mainFilePath: '/Users/example/Desktop/scratch.typ',
        label: 'scratch.typ',
        updatedAt: 20
      }
    ]

    expect(
      removePersistedRecentEntry(entries, {
        kind: entries[0].kind,
        rootPath: entries[0].rootPath,
        mainFilePath: entries[0].mainFilePath
      })
    ).toEqual([entries[1]])
  })

  test('selects the next recent entry after removing the current one', () => {
    const currentEntry = {
      kind: 'workspace' as const,
      rootPath: '/Users/example/workspace/paper',
      mainFilePath: null,
      label: 'paper',
      updatedAt: 30
    }
    const nextEntry = {
      kind: 'untitled' as const,
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      label: 'Untitled',
      updatedAt: 20
    }

    expect(
      selectNextPersistedRecentEntryAfterRemoval([currentEntry, nextEntry], currentEntry)
    ).toBe(nextEntry)
    expect(selectNextPersistedRecentEntryAfterRemoval([currentEntry], currentEntry)).toBeNull()
  })

  test('keeps explicitly removed recent entries out of the next persisted session', () => {
    const currentEntry = {
      kind: 'untitled' as const,
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      label: 'Untitled',
      contentSummary: 'Draft',
      updatedAt: 50
    }
    const remainingEntry = {
      kind: 'workspace' as const,
      rootPath: '/Users/example/workspace/paper',
      mainFilePath: '/Users/example/workspace/paper/main.typ',
      label: 'paper',
      updatedAt: 20
    }
    const removedIds = new Set([createPersistedRecentEntryId(currentEntry)])

    expect(
      filterPersistedRecentEntriesByRemovedIds([currentEntry, remainingEntry], removedIds)
    ).toEqual([remainingEntry])
  })
})
