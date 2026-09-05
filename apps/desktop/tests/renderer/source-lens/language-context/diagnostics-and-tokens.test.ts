import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createSourceEditorDocument } from '../../../../../../packages/editor/src/source-editor/model'
import {
  createSourceLensLanguageContext,
  localizeSourceLensCodeActionsResponse,
  localizeSourceLensColorPresentationsResponse,
  localizeSourceLensCompletionResponse,
  localizeSourceLensDiagnosticMarkers,
  localizeSourceLensDocumentColorsResponse,
  localizeSourceLensDocumentHighlightsResponse,
  localizeSourceLensDocumentLinksResponse,
  localizeSourceLensInlayHintsResponse,
  localizeSourceLensSemanticTokensResponse,
  localizeSourceLensSelectionRangesResponse,
  localizeSourceLensTextEditsResponse
} from '../../../../../../packages/editor/src/source-lens/language-context'

describe('source lens language context diagnostics and tokens', () => {
  test('localizes diagnostics from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n$ al $\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('$ al $')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '$ al $'.length },
      value: '$ al $',
      selection: { start: '$ al'.length, end: '$ al'.length },
      version: 3
    })

    expect(
      localizeSourceLensDiagnosticMarkers({
        context,
        lensUri: 'inmemory://tylina/source-lens/1.typ',
        markers: [
          {
            uri: 'untitled:/main.typ',
            sourceSelection: {
              start: replaceStart + 2,
              end: replaceStart + 4
            },
            severity: 'error',
            message: 'Unknown variable',
            source: 'tinymist',
            code: 'E001'
          },
          {
            uri: context.document.uri,
            sourceSelection: {
              start: 0,
              end: 4
            },
            severity: 'warning',
            message: 'Outside lens'
          },
          {
            uri: 'untitled:///other.typ',
            sourceSelection: {
              start: replaceStart + 2,
              end: replaceStart + 4
            },
            severity: 'hint',
            message: 'Wrong file'
          }
        ]
      })
    ).toEqual([
      {
        uri: 'inmemory://tylina/source-lens/1.typ',
        sourceSelection: { start: 2, end: 4 },
        severity: 'error',
        message: 'Unknown variable',
        source: 'tinymist',
        code: 'E001'
      }
    ])
  })

  test('localizes semantic tokens from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n$ al $\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('$ al $')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '$ al $'.length },
      value: '$ al $',
      selection: { start: '$ al'.length, end: '$ al'.length },
      version: 3
    })

    expect(
      localizeSourceLensSemanticTokensResponse({
        context,
        response: {
          resultId: 'full-draft-result',
          data: [
            0, 0, 4, 2, 0,
            1, 2, 2, 5, 0
          ]
        }
      })
    ).toEqual({
      resultId: 'full-draft-result',
      data: [0, 2, 2, 5, 0]
    })
  })

  test('localizes inlay hints from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let f(x) = x\n#f(1)\nAfter\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('#f(1)')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '#f(1)'.length },
      value: '#f(1)',
      selection: { start: '#f('.length, end: '#f('.length },
      version: 3
    })

    expect(
      localizeSourceLensInlayHintsResponse({
        context,
        response: [
          {
            position: { line: 1, character: 3 },
            label: [
              {
                value: 'x:',
                tooltip: 'parameter',
                location: {
                  uri: context.document.uri,
                  range: {
                    start: { line: 1, character: 0 },
                    end: { line: 1, character: 2 }
                  }
                }
              },
              {
                value: 'outer',
                location: {
                  uri: context.document.uri,
                  range: {
                    start: { line: 0, character: 5 },
                    end: { line: 0, character: 6 }
                  }
                }
              }
            ],
            kind: 2,
            tooltip: 'parameter x',
            textEdits: [
              {
                range: {
                  start: { line: 1, character: 3 },
                  end: { line: 1, character: 3 }
                },
                newText: 'x: '
              },
              {
                range: {
                  start: { line: 0, character: 0 },
                  end: { line: 0, character: 0 }
                },
                newText: '#let y = 1\n'
              }
            ],
            paddingRight: true
          },
          {
            position: { line: 0, character: 5 },
            label: 'outside'
          }
        ]
      })
    ).toEqual([
      {
        position: { line: 0, character: 3 },
        label: [
          {
            value: 'x:',
            tooltip: 'parameter',
            location: {
              uri: context.document.uri,
              range: {
                start: { line: 0, character: 0 },
                end: { line: 0, character: 2 }
              }
            }
          },
          {
            value: 'outer'
          }
        ],
        kind: 2,
        tooltip: 'parameter x',
        textEdits: [
          {
            range: {
              start: { line: 0, character: 3 },
              end: { line: 0, character: 3 }
            },
            newText: 'x: '
          }
        ],
        paddingRight: true
      }
    ])
  })
})
