import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createSourceEditorDocument } from './source-editor-model'
import {
  closeSourceEditorLanguageServiceDocument,
  createSourceEditorLanguageServiceWorkspace,
  createSourceEditorTextDocumentChange,
  syncSourceEditorLanguageServiceDocument,
  type SourceEditorLanguageServiceState
} from './source-editor-language-service-bridge'

describe('source editor language service bridge', () => {
  test('creates an untitled workspace model for Monaco and Tinymist language service sync', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= 标题\n#import "dep.typ": value\n#value\n',
        '/untitled/dep.typ': '#let value = [中文 dependency]\n'
      },
      resources: {
        '/untitled/images/logo.svg': {
          path: '/untitled/images/logo.svg',
          kind: 'image',
          contentsBase64: 'PHN2ZyAvPg=='
        }
      }
    })

    expect(createSourceEditorLanguageServiceWorkspace(workspace)).toEqual({
      rootPath: '/untitled',
      rootUri: 'untitled:///',
      mainFilePath: '/untitled/main.typ',
      mainFileUri: 'untitled:///main.typ',
      sourceRevision: 0,
      workspaceFolders: [
        {
          uri: 'untitled:///',
          name: 'Untitled'
        }
      ],
      memoryFiles: [
        {
          path: '/untitled/dep.typ',
          uri: 'untitled:///dep.typ',
          text: '#let value = [中文 dependency]\n'
        },
        {
          path: '/untitled/main.typ',
          uri: 'untitled:///main.typ',
          text: '= 标题\n#import "dep.typ": value\n#value\n'
        }
      ],
      resources: [
        {
          path: '/untitled/images/logo.svg',
          uri: 'untitled:///images/logo.svg',
          kind: 'image',
          contentsBase64: 'PHN2ZyAvPg=='
        }
      ]
    })
  })

  test('creates project file URIs without losing spaces or CJK path segments', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/orangex4/workspace/论文 项目',
      mainFilePath: '/Users/orangex4/workspace/论文 项目/main.typ',
      files: {
        '/Users/orangex4/workspace/论文 项目/main.typ': '= Main\n',
        '/Users/orangex4/workspace/论文 项目/chapters/第一章.typ': '= 第一章\n'
      }
    })

    const model = createSourceEditorLanguageServiceWorkspace(workspace)

    expect(model.rootUri).toBe('file:///Users/orangex4/workspace/%E8%AE%BA%E6%96%87%20%E9%A1%B9%E7%9B%AE')
    expect(model.workspaceFolders).toEqual([
      {
        uri: 'file:///Users/orangex4/workspace/%E8%AE%BA%E6%96%87%20%E9%A1%B9%E7%9B%AE',
        name: '论文 项目'
      }
    ])
    expect(model.memoryFiles.map((file) => file.uri)).toEqual([
      'file:///Users/orangex4/workspace/%E8%AE%BA%E6%96%87%20%E9%A1%B9%E7%9B%AE/chapters/%E7%AC%AC%E4%B8%80%E7%AB%A0.typ',
      'file:///Users/orangex4/workspace/%E8%AE%BA%E6%96%87%20%E9%A1%B9%E7%9B%AE/main.typ'
    ])
  })

  test('emits open, change and close notifications for a SourceEditorDocument lifecycle', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'A中😀B\n'
      }
    })
    const opened = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const changed = {
      ...opened,
      version: opened.version + 1,
      text: 'AXB\n'
    }
    let state: SourceEditorLanguageServiceState = { openDocuments: {} }

    const openResult = syncSourceEditorLanguageServiceDocument({ state, document: opened })
    state = openResult.state

    expect(openResult.notifications).toEqual([
      {
        method: 'textDocument/didOpen',
        params: {
          textDocument: {
            uri: 'untitled:///main.typ',
            languageId: 'typst',
            version: 1,
            text: 'A中😀B\n'
          }
        }
      }
    ])

    const changeResult = syncSourceEditorLanguageServiceDocument({
      state,
      document: changed,
      contentChanges: [
        createSourceEditorTextDocumentChange({
          textBefore: opened.text,
          range: {
            start: 'A'.length,
            end: 'A中😀'.length
          },
          text: 'X'
        })
      ]
    })
    state = changeResult.state

    expect(changeResult.notifications).toEqual([
      {
        method: 'textDocument/didChange',
        params: {
          textDocument: {
            uri: 'untitled:///main.typ',
            version: 2
          },
          contentChanges: [
            {
              range: {
                start: { line: 0, character: 1 },
                end: { line: 0, character: 4 }
              },
              rangeLength: '中😀'.length,
              text: 'X'
            }
          ]
        }
      }
    ])

    const closeResult = closeSourceEditorLanguageServiceDocument({ state, document: changed })

    expect(closeResult.notifications).toEqual([
      {
        method: 'textDocument/didClose',
        params: {
          textDocument: {
            uri: 'untitled:///main.typ'
          }
        }
      }
    ])
    expect(closeResult.state).toEqual({ openDocuments: {} })
  })

  test('does not emit stale or duplicate didChange notifications', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Stable\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const opened = syncSourceEditorLanguageServiceDocument({
      state: { openDocuments: {} },
      document
    })

    expect(
      syncSourceEditorLanguageServiceDocument({
        state: opened.state,
        document
      }).notifications
    ).toEqual([])

    expect(
      syncSourceEditorLanguageServiceDocument({
        state: opened.state,
        document: {
          ...document,
          version: document.version,
          text: '= stale edit\n'
        }
      }).notifications
    ).toEqual([])
  })
})
