import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createSourceEditorDocument } from '../../../../../packages/editor/src/source-editor/model'
import { createSourceLensLanguageContext } from '../../../../../packages/editor/src/source-lens/language-context'
import {
  createSourceLensRenameCommitWorkspaceEdit,
  localizeSourceLensPrepareRenameResponse
} from '../../../../../packages/editor/src/source-lens/language-navigation'

describe('source lens language rename context', () => {
  test('localizes prepare rename ranges into the lens model only', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n#alpha + #alpha\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const originalValue = '#alpha + #alpha'
    const value = '#alpha + #alpha + 1'
    const replaceStart = document.text.indexOf(originalValue)
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + originalValue.length },
      value,
      selection: { start: 1, end: 6 },
      version: 7
    })

    expect(
      localizeSourceLensPrepareRenameResponse({
        context,
        response: {
          range: {
            start: { line: 1, character: 1 },
            end: { line: 1, character: 6 }
          },
          placeholder: 'alpha'
        }
      })
    ).toEqual({
      range: {
        start: { line: 0, character: 1 },
        end: { line: 0, character: 6 }
      },
      placeholder: 'alpha'
    })

    expect(
      localizeSourceLensPrepareRenameResponse({
        context,
        response: {
          start: { line: 0, character: 5 },
          end: { line: 0, character: 10 }
        }
      })
    ).toBeNull()
  })

  test('commits the renamed draft and external references as one canonical workspace edit', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n#alpha + #alpha\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const originalValue = '#alpha + #alpha'
    const value = '#alpha + #alpha + 1'
    const replaceStart = document.text.indexOf(originalValue)
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + originalValue.length },
      value,
      selection: { start: 1, end: 6 },
      version: 7
    })
    expect(
      createSourceLensRenameCommitWorkspaceEdit({
        context,
        edit: {
          changes: {
            [context.document.uri]: [
              {
                range: {
                  start: { line: 1, character: 1 },
                  end: { line: 1, character: 6 }
                },
                newText: 'beta'
              },
              {
                range: {
                  start: { line: 0, character: 5 },
                  end: { line: 0, character: 10 }
                },
                newText: 'beta'
              }
            ],
            'untitled:///other.typ': [
              {
                range: {
                  start: { line: 0, character: 0 },
                  end: { line: 0, character: 4 }
                },
                newText: 'beta'
              }
            ]
          },
          documentChanges: [
            {
              textDocument: {
                uri: context.document.uri,
                version: null
              },
              edits: [
                {
                  range: {
                    start: { line: 1, character: 10 },
                    end: { line: 1, character: 15 }
                  },
                  newText: 'beta'
                }
              ]
            }
          ]
        }
      })
    ).toEqual({
      changes: {
        [context.document.uri]: [
          {
            range: {
              start: { line: 0, character: 0 },
              end: { line: 2, character: 0 }
            },
            newText: '#let beta = 1\n#beta + #beta + 1\n'
          }
        ],
        'untitled:///other.typ': [{
          range: {
            start: { line: 0, character: 0 },
            end: { line: 0, character: 4 }
          },
          newText: 'beta'
        }]
      }
    })
  })

  test('matches Tinymist and Monaco spellings of an untitled resource', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n#alpha\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const originalValue = '#alpha'
    const replaceStart = document.text.indexOf(originalValue, document.text.indexOf('\n'))
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + originalValue.length },
      value: originalValue,
      selection: { start: 1, end: 6 },
      version: 1
    })
    const tinymistUri = context.document.uri.replace(/^untitled:\/+/, 'untitled:')

    expect(createSourceLensRenameCommitWorkspaceEdit({
      context,
      edit: {
        changes: {
          [tinymistUri]: [{
            range: {
              start: { line: 0, character: 5 },
              end: { line: 0, character: 10 }
            },
            newText: 'beta'
          }, {
            range: {
              start: { line: 1, character: 1 },
              end: { line: 1, character: 6 }
            },
            newText: 'beta'
          }]
        }
      }
    })).toEqual({
      changes: {
        [context.document.uri]: [{
          range: {
            start: { line: 0, character: 0 },
            end: { line: 2, character: 0 }
          },
          newText: '#let beta = 1\n#beta\n'
        }]
      }
    })
  })

  test('rejects overlapping or resource-changing rename edits', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: { '/untitled/main.typ': '#let alpha = 1\n' }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: 0, end: document.text.length },
      value: document.text,
      selection: { start: 5, end: 10 },
      version: 1
    })

    expect(createSourceLensRenameCommitWorkspaceEdit({
      context,
      edit: {
        changes: {
          [document.uri]: [{
            range: { start: { line: 0, character: 5 }, end: { line: 0, character: 10 } },
            newText: 'beta'
          }, {
            range: { start: { line: 0, character: 7 }, end: { line: 0, character: 10 } },
            newText: 'eta'
          }]
        }
      }
    })).toBeNull()
    expect(createSourceLensRenameCommitWorkspaceEdit({
      context,
      edit: {
        documentChanges: [{ kind: 'rename', oldUri: document.uri, newUri: 'untitled:///x.typ' }]
      }
    })).toBeNull()
  })
})
