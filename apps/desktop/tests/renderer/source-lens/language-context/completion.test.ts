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

describe('source lens language context completion', () => {
  test('localizes completion text edits from the full draft document into the lens value', () => {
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

    const localized = localizeSourceLensCompletionResponse({
      context,
      response: {
        isIncomplete: false,
        items: [
          {
            label: 'alpha',
            textEdit: {
              newText: 'alpha',
              range: {
                start: { line: 1, character: 2 },
                end: { line: 1, character: 4 }
              }
            }
          }
        ]
      }
    })

    expect(localized).toEqual({
      isIncomplete: false,
      items: [
        {
          label: 'alpha',
          textEdit: {
            newText: 'alpha',
            range: {
              start: { line: 0, character: 2 },
              end: { line: 0, character: 4 }
            }
          }
        }
      ]
    })
  })

  test('keeps completion additional text edits that stay inside the lens range', () => {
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

    const localized = localizeSourceLensCompletionResponse({
      context,
      response: [
        {
          label: 'alpha',
          textEdit: {
            newText: 'alpha',
            range: {
              start: { line: 1, character: 2 },
              end: { line: 1, character: 4 }
            }
          },
          additionalTextEdits: [
            {
              newText: 'vec.',
              range: {
                start: { line: 1, character: 2 },
                end: { line: 1, character: 2 }
              }
            }
          ]
        }
      ]
    })

    expect(localized).toEqual([
      {
        label: 'alpha',
        textEdit: {
          newText: 'alpha',
          range: {
            start: { line: 0, character: 2 },
            end: { line: 0, character: 4 }
          }
        },
        additionalTextEdits: [
          {
            newText: 'vec.',
            range: {
              start: { line: 0, character: 2 },
              end: { line: 0, character: 2 }
            }
          }
        ]
      }
    ])
  })

  test('drops completion edits outside the lens range instead of applying them to the local model', () => {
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

    const localized = localizeSourceLensCompletionResponse({
      context,
      response: [
        {
          label: 'alpha',
          textEdit: {
            newText: '#let alpha = 2',
            range: {
              start: { line: 0, character: 0 },
              end: { line: 0, character: '#let alpha = 1'.length }
            }
          },
          additionalTextEdits: [
            {
              newText: '#let beta = 1\n',
              range: {
                start: { line: 0, character: 0 },
                end: { line: 0, character: 0 }
              }
            }
          ]
        }
      ]
    })

    expect(localized).toEqual([
      {
        label: 'alpha'
      }
    ])
  })
})
