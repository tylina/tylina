import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createSourceEditorDocument } from '../../../../../../packages/editor/src/source-editor/model'
import {
  closeSourceEditorLanguageServiceDocument,
  createSourceEditorDiagnosticMarkers,
  createSourceEditorLanguageServiceWorkspace,
  createTinymistSourcePath,
  createSourceEditorTextDocumentCompletionParams,
  createSourceEditorTextDocumentFormattingParams,
  createSourceEditorTextDocumentPositionParams,
  createSourceEditorTextDocumentRangeFormattingParams,
  createSourceEditorTextDocumentRenameParams,
  createSourceEditorTextDocumentSelectionRangeParams,
  createSourceEditorTextDocumentChange,
  publishSourceEditorLanguageServiceDiagnostics,
  type SourceEditorLanguageServiceDiagnostic,
  syncSourceEditorLanguageServiceDocument,
  type SourceEditorLanguageServiceState
} from '../../../../../../packages/editor/src/source-editor/language-service/bridge'

describe('source editor language service bridge', () => {
  test('maps a Draft file to the cross-platform Tinymist untitled path', () => {
    const workspace = createWorkspaceState({
      rootPath: '/drafts/20260725-212813',
      mainFilePath: '/drafts/20260725-212813/main.typ',
      files: {
        '/drafts/20260725-212813/main.typ': '= Draft\n'
      }
    })

    expect(createTinymistSourcePath({
      workspace,
      filePath: workspace.mainFilePath
    })).toBe('/untitled/drafts/20260725-212813/main.typ')
  })

  test('creates a timestamped draft workspace model for Monaco and Tinymist sync', () => {
    const workspace = createWorkspaceState({
      rootPath: '/drafts/20260706-154530',
      mainFilePath: '/drafts/20260706-154530/main.typ',
      files: {
        '/drafts/20260706-154530/main.typ': '= Draft\n'
      }
    })

    expect(createSourceEditorLanguageServiceWorkspace(workspace)).toEqual({
      rootPath: '/drafts/20260706-154530',
      rootUri: 'untitled:///drafts/20260706-154530',
      mainFilePath: '/drafts/20260706-154530/main.typ',
      mainFileUri: 'untitled:///drafts/20260706-154530/main.typ',
      sourceRevision: 0,
      workspaceFolders: [
        {
          uri: 'untitled:///drafts/20260706-154530',
          name: '20260706-154530'
        }
      ],
      memoryFiles: [
        {
          path: '/drafts/20260706-154530/main.typ',
          uri: 'untitled:///drafts/20260706-154530/main.typ',
          text: '= Draft\n'
        }
      ],
      resources: []
    })
  })

  test('creates an untitled workspace model for Monaco and Tinymist language service sync', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= 标题\n#import "dep.typ": value\n#value\n',
        '/untitled/dep.typ': '#let value = [中文 dependency]\n',
        '/untitled/notes.md': '# Notes 中文\n'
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
        },
        {
          path: '/untitled/notes.md',
          uri: 'untitled:///notes.md',
          kind: 'other',
          contentsBase64: 'IyBOb3RlcyDkuK3mlocK'
        }
      ]
    })
  })

  test('creates project file URIs without losing spaces or CJK path segments', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/论文 项目',
      mainFilePath: '/Users/example/workspace/论文 项目/main.typ',
      files: {
        '/Users/example/workspace/论文 项目/main.typ': '= Main\n',
        '/Users/example/workspace/论文 项目/chapters/第一章.typ': '= 第一章\n'
      }
    })

    const model = createSourceEditorLanguageServiceWorkspace(workspace)

    expect(model.rootUri).toBe('file:///Users/example/workspace/%E8%AE%BA%E6%96%87%20%E9%A1%B9%E7%9B%AE')
    expect(model.workspaceFolders).toEqual([
      {
        uri: 'file:///Users/example/workspace/%E8%AE%BA%E6%96%87%20%E9%A1%B9%E7%9B%AE',
        name: '论文 项目'
      }
    ])
    expect(model.memoryFiles.map((file) => file.uri)).toEqual([
      'file:///Users/example/workspace/%E8%AE%BA%E6%96%87%20%E9%A1%B9%E7%9B%AE/chapters/%E7%AC%AC%E4%B8%80%E7%AB%A0.typ',
      'file:///Users/example/workspace/%E8%AE%BA%E6%96%87%20%E9%A1%B9%E7%9B%AE/main.typ'
    ])
  })

  test('creates canonical file URIs for Windows workspace paths', () => {
    const workspace = createWorkspaceState({
      rootPath: 'C:\\Users\\example\\Typst project',
      mainFilePath: 'C:\\Users\\example\\Typst project\\main.typ',
      files: {
        'C:\\Users\\example\\Typst project\\main.typ': '= Main\n',
        'C:\\Users\\example\\Typst project\\chapters\\one.typ': '= One\n'
      }
    })

    const model = createSourceEditorLanguageServiceWorkspace(workspace)

    expect(model.rootUri).toBe('file:///c%3A/Users/example/Typst%20project')
    expect(model.mainFileUri).toBe('file:///c%3A/Users/example/Typst%20project/main.typ')
    expect(model.memoryFiles.map((file) => file.uri)).toEqual([
      'file:///c%3A/Users/example/Typst%20project/chapters/one.typ',
      'file:///c%3A/Users/example/Typst%20project/main.typ'
    ])
  })

  test('leaves filesystem resources to Tinymist disk access', () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      rootAccess: 'filesystem',
      files: {
        '/workspace/main.typ': '= Main\n',
        '/workspace/generated/data.json': '{"value":1}\n'
      },
      resources: {
        '/workspace/images/from-disk.png': {
          path: '/workspace/images/from-disk.png',
          kind: 'image'
        },
        '/workspace/images/in-memory.svg': {
          path: '/workspace/images/in-memory.svg',
          kind: 'image',
          contentsBase64: 'PHN2ZyAvPg=='
        }
      }
    })

    expect(createSourceEditorLanguageServiceWorkspace(workspace).resources).toEqual([
      {
        path: '/workspace/generated/data.json',
        uri: 'file:///workspace/generated/data.json',
        kind: 'other',
        contentsBase64: 'eyJ2YWx1ZSI6MX0K'
      },
      {
        path: '/workspace/images/in-memory.svg',
        uri: 'file:///workspace/images/in-memory.svg',
        kind: 'image',
        contentsBase64: 'PHN2ZyAvPg=='
      }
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

  test('creates textDocument position params for completion and hover requests', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'A中😀B\n#let value = 1\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })

    expect(
      createSourceEditorTextDocumentPositionParams({
        document,
        offset: 'A中😀'.length
      })
    ).toEqual({
      textDocument: {
        uri: 'untitled:///main.typ'
      },
      position: {
        line: 0,
        character: 4
      }
    })
  })

  test('creates completion params with LSP trigger context for Tinymist suggestions', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#import "dep.typ": alpha\n#al\n',
        '/untitled/dep.typ': '#let alpha = 1\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })

    expect(
      createSourceEditorTextDocumentCompletionParams({
        document,
        offset: document.text.lastIndexOf('#al') + '#al'.length,
        context: {
          triggerKind: 2,
          triggerCharacter: '#'
        }
      })
    ).toEqual({
      textDocument: {
        uri: 'untitled:///main.typ'
      },
      position: {
        line: 1,
        character: 3
      },
      context: {
        triggerKind: 2,
        triggerCharacter: '#'
      }
    })
  })

  test('creates textDocument selectionRange params for multiple UTF-16 source offsets', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'A中😀B\n#let value = 1\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })

    expect(
      createSourceEditorTextDocumentSelectionRangeParams({
        document,
        offsets: ['A中😀'.length, document.text.indexOf('value')]
      })
    ).toEqual({
      textDocument: {
        uri: 'untitled:///main.typ'
      },
      positions: [
        {
          line: 0,
          character: 4
        },
        {
          line: 1,
          character: 5
        }
      ]
    })
  })

  test('creates textDocument rename params from UTF-16 source offsets', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'A中😀B\n#let alpha = 1\n#alpha\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })

    expect(
      createSourceEditorTextDocumentRenameParams({
        document,
        offset: document.text.lastIndexOf('alpha'),
        newName: 'beta'
      })
    ).toEqual({
      textDocument: {
        uri: 'untitled:///main.typ'
      },
      position: {
        line: 2,
        character: 1
      },
      newName: 'beta'
    })
  })

  test('creates textDocument formatting params for whole document and UTF-16 ranges', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'A中😀B\n#let alpha=1\n#alpha\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const options = {
      tabSize: 2,
      insertSpaces: true
    }

    expect(createSourceEditorTextDocumentFormattingParams({ document, options })).toEqual({
      textDocument: {
        uri: 'untitled:///main.typ'
      },
      options
    })

    expect(
      createSourceEditorTextDocumentRangeFormattingParams({
        document,
        range: {
          start: document.text.indexOf('alpha'),
          end: document.text.indexOf('#alpha') + '#alpha'.length
        },
        options
      })
    ).toEqual({
      textDocument: {
        uri: 'untitled:///main.typ'
      },
      range: {
        start: {
          line: 1,
          character: 5
        },
        end: {
          line: 2,
          character: '#alpha'.length
        }
      },
      options
    })
  })

  test('maps published LSP diagnostics back to source selections and clears them on close', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'A中😀B\n#let value = 1\n',
        '/untitled/dep.typ': '#let dep = 1\n'
      }
    })
    const mainDocument = createSourceEditorDocument({
      workspace,
      filePath: workspace.mainFilePath
    })
    const depDocument = createSourceEditorDocument({
      workspace,
      filePath: '/untitled/dep.typ'
    })
    let state: SourceEditorLanguageServiceState = { openDocuments: {} }
    state = syncSourceEditorLanguageServiceDocument({
      state,
      document: mainDocument
    }).state
    state = syncSourceEditorLanguageServiceDocument({
      state,
      document: depDocument
    }).state

    const diagnostics: SourceEditorLanguageServiceDiagnostic[] = [
      {
        range: {
          start: { line: 0, character: 1 },
          end: { line: 0, character: 4 }
        },
        severity: 1,
        message: 'CJK emoji diagnostic',
        source: 'tinymist'
      },
      {
        range: {
          start: { line: 1, character: 5 },
          end: { line: 1, character: 10 }
        },
        severity: 2,
        message: 'warning diagnostic'
      }
    ]

    state = publishSourceEditorLanguageServiceDiagnostics({
      state,
      uri: mainDocument.uri,
      diagnostics
    })

    expect(createSourceEditorDiagnosticMarkers({ document: mainDocument, diagnostics })).toEqual([
      {
        uri: 'untitled:///main.typ',
        sourceSelection: {
          start: 'A'.length,
          end: 'A中😀'.length
        },
        severity: 'error',
        message: 'CJK emoji diagnostic',
        source: 'tinymist'
      },
      {
        uri: 'untitled:///main.typ',
        sourceSelection: {
          start: mainDocument.text.indexOf('value'),
          end: mainDocument.text.indexOf('value') + 'value'.length
        },
        severity: 'warning',
        message: 'warning diagnostic'
      }
    ])
    expect(state.diagnostics?.[mainDocument.uri]).toEqual(diagnostics)

    const closed = closeSourceEditorLanguageServiceDocument({ state, document: mainDocument })

    expect(closed.state.openDocuments[depDocument.uri]).toEqual({
      version: depDocument.version,
      text: depDocument.text
    })
    expect(closed.state.openDocuments[mainDocument.uri]).toBeUndefined()
    expect(closed.state.diagnostics?.[mainDocument.uri]).toBeUndefined()
  })
})
