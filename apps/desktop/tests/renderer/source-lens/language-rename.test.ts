import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createSourceEditorDocument } from '../../../src/renderer/src/source-editor/model'
import { createSourceLensLanguageContext } from '../../../src/renderer/src/source-lens/language-context'
import {
  localizeSourceLensPrepareRenameResponse,
  localizeSourceLensRenameWorkspaceEdit
} from '../../../src/renderer/src/source-lens/language-navigation'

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
    const value = '#alpha + #alpha'
    const replaceStart = document.text.indexOf(value)
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + value.length },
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

  test('localizes rename workspace edits into the lens model only', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n#alpha + #alpha\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const value = '#alpha + #alpha'
    const replaceStart = document.text.indexOf(value)
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + value.length },
      value,
      selection: { start: 1, end: 6 },
      version: 7
    })
    const lensUri = 'inmemory://tylina/source-lens/7.typ'

    expect(
      localizeSourceLensRenameWorkspaceEdit({
        context,
        lensUri,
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
        [lensUri]: [
          {
            range: {
              start: { line: 0, character: 1 },
              end: { line: 0, character: 6 }
            },
            newText: 'beta'
          }
        ]
      },
      documentChanges: [
        {
          textDocument: {
            uri: lensUri,
            version: null
          },
          edits: [
            {
              range: {
                start: { line: 0, character: 10 },
                end: { line: 0, character: 15 }
              },
              newText: 'beta'
            }
          ]
        }
      ]
    })
  })
})
