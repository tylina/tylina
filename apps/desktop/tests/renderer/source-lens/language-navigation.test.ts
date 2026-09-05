import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createSourceEditorDocument } from '../../../../../packages/editor/src/source-editor/model'
import { createSourceLensLanguageContext } from '../../../../../packages/editor/src/source-lens/language-context'
import {
  localizeSourceLensDefinitionResponse,
  localizeSourceLensDocumentSymbolsResponse,
  localizeSourceLensReferenceLocationsResponse
} from '../../../../../packages/editor/src/source-lens/language-navigation'

describe('source lens language navigation context', () => {
  test('localizes definition targets into the lens model only', () => {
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
      localizeSourceLensDefinitionResponse({
        context,
        lensUri: 'inmemory://tylina/source-lens/7.typ',
        response: [
          {
            targetUri: 'untitled:/main.typ',
            targetRange: {
              start: { line: 1, character: 0 },
              end: { line: 1, character: 6 }
            },
            targetSelectionRange: {
              start: { line: 1, character: 1 },
              end: { line: 1, character: 6 }
            },
            originSelectionRange: {
              start: { line: 1, character: 10 },
              end: { line: 1, character: 15 }
            }
          },
          {
            uri: context.document.uri,
            range: {
              start: { line: 1, character: 9 },
              end: { line: 1, character: value.length }
            }
          },
          {
            uri: context.document.uri,
            range: {
              start: { line: 0, character: 5 },
              end: { line: 0, character: 10 }
            }
          },
          {
            uri: 'untitled:///other.typ',
            range: {
              start: { line: 0, character: 0 },
              end: { line: 0, character: 4 }
            }
          }
        ]
      })
    ).toEqual([
      {
        targetUri: 'inmemory://tylina/source-lens/7.typ',
        targetRange: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: 6 }
        },
        targetSelectionRange: {
          start: { line: 0, character: 1 },
          end: { line: 0, character: 6 }
        },
        originSelectionRange: {
          start: { line: 0, character: 10 },
          end: { line: 0, character: 15 }
        }
      },
      {
        uri: 'inmemory://tylina/source-lens/7.typ',
        range: {
          start: { line: 0, character: 9 },
          end: { line: 0, character: value.length }
        }
      }
    ])
  })

  test('localizes reference locations into the lens model only', () => {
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
      localizeSourceLensReferenceLocationsResponse({
        context,
        lensUri: 'inmemory://tylina/source-lens/7.typ',
        response: [
          {
            uri: context.document.uri,
            range: {
              start: { line: 1, character: 1 },
              end: { line: 1, character: 6 }
            }
          },
          {
            uri: context.document.uri,
            range: {
              start: { line: 0, character: 5 },
              end: { line: 0, character: 10 }
            }
          }
        ]
      })
    ).toEqual([
      {
        uri: 'inmemory://tylina/source-lens/7.typ',
        range: {
          start: { line: 0, character: 1 },
          end: { line: 0, character: 6 }
        }
      }
    ])
  })

  test('localizes document symbols inside the lens and promotes localized children', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n#alpha + #alpha\n#let beta = 2\n'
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
      localizeSourceLensDocumentSymbolsResponse({
        context,
        response: [
          {
            name: 'Document',
            kind: 2,
            range: {
              start: { line: 0, character: 0 },
              end: { line: 2, character: 13 }
            },
            selectionRange: {
              start: { line: 0, character: 0 },
              end: { line: 0, character: 4 }
            },
            children: [
              {
                name: 'alpha usage',
                kind: 13,
                range: {
                  start: { line: 1, character: 0 },
                  end: { line: 1, character: value.length }
                },
                selectionRange: {
                  start: { line: 1, character: 1 },
                  end: { line: 1, character: 6 }
                }
              },
              {
                name: 'beta',
                kind: 13,
                range: {
                  start: { line: 2, character: 5 },
                  end: { line: 2, character: 9 }
                },
                selectionRange: {
                  start: { line: 2, character: 5 },
                  end: { line: 2, character: 9 }
                }
              }
            ]
          }
        ]
      })
    ).toEqual([
      {
        name: 'alpha usage',
        kind: 13,
        range: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: value.length }
        },
        selectionRange: {
          start: { line: 0, character: 1 },
          end: { line: 0, character: 6 }
        }
      }
    ])
  })
})
