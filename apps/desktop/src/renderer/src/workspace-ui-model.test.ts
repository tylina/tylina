import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createWorkspaceSidebarModel, setWorkspaceMainFile } from './workspace-ui-model'

describe('workspace UI model', () => {
  test('creates a Typora-like workspace list model for untitled and project workspaces', () => {
    const untitled = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Untitled\n',
        '/untitled/notes.typ': '= Notes\n'
      },
      resources: {
        '/untitled/asset.svg': {
          path: '/untitled/asset.svg',
          kind: 'image',
          contentsBase64: 'PHN2ZyAvPg=='
        }
      }
    })
    const project = createWorkspaceState({
      rootPath: '/Users/orangex4/workspace/paper',
      mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
      files: {
        '/Users/orangex4/workspace/paper/main.typ': '= Paper\n',
        '/Users/orangex4/workspace/paper/chapters/intro.typ': '= Intro\n'
      },
      resources: {
        '/Users/orangex4/workspace/paper/images/cover.svg': {
          path: '/Users/orangex4/workspace/paper/images/cover.svg',
          kind: 'image',
          contentsBase64: 'PHN2ZyAvPg=='
        }
      }
    })

    expect(
      createWorkspaceSidebarModel({
        workspaces: [untitled, project],
        activeWorkspaceRootPath: project.rootPath,
        activeFilePath: '/Users/orangex4/workspace/paper/chapters/intro.typ'
      })
    ).toEqual({
      workspaces: [
        {
          id: '/untitled',
          kind: 'untitled',
          label: 'Untitled',
          rootPath: '/untitled',
          isActive: false,
          mainFilePath: '/untitled/main.typ',
          files: [
            {
              path: '/untitled/main.typ',
              name: 'main.typ',
              relativePath: 'main.typ',
              depth: 0,
              isMain: true,
              isActive: true
            },
            {
              path: '/untitled/notes.typ',
              name: 'notes.typ',
              relativePath: 'notes.typ',
              depth: 0,
              isMain: false,
              isActive: false
            }
          ],
          resources: [
            {
              path: '/untitled/asset.svg',
              name: 'asset.svg',
              relativePath: 'asset.svg',
              kind: 'image'
            }
          ]
        },
        {
          id: '/Users/orangex4/workspace/paper',
          kind: 'project',
          label: 'paper',
          rootPath: '/Users/orangex4/workspace/paper',
          isActive: true,
          mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
          files: [
            {
              path: '/Users/orangex4/workspace/paper/chapters/intro.typ',
              name: 'intro.typ',
              relativePath: 'chapters/intro.typ',
              depth: 1,
              isMain: false,
              isActive: true
            },
            {
              path: '/Users/orangex4/workspace/paper/main.typ',
              name: 'main.typ',
              relativePath: 'main.typ',
              depth: 0,
              isMain: true,
              isActive: false
            }
          ],
          resources: [
            {
              path: '/Users/orangex4/workspace/paper/images/cover.svg',
              name: 'cover.svg',
              relativePath: 'images/cover.svg',
              kind: 'image'
            }
          ]
        }
      ]
    })
  })

  test('switches a workspace main file without inventing a source revision', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/orangex4/workspace/book',
      mainFilePath: '/Users/orangex4/workspace/book/main.typ',
      files: {
        '/Users/orangex4/workspace/book/main.typ': '= Main\n',
        '/Users/orangex4/workspace/book/chapter.typ': '= Chapter\n'
      }
    })

    const switched = setWorkspaceMainFile(
      workspace,
      '/Users/orangex4/workspace/book/chapter.typ'
    )

    expect(switched).toEqual({
      ...workspace,
      mainFilePath: '/Users/orangex4/workspace/book/chapter.typ'
    })
    expect(switched.sourceRevision).toBe(workspace.sourceRevision)
    expect(switched.renderGeneration).toBe(workspace.renderGeneration)
  })
})
