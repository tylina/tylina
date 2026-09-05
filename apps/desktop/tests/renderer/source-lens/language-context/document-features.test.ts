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

describe('source lens language context document features', () => {
  test('localizes document highlights from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let x = 1\n#x + #x\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('#x + #x')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '#x + #x'.length },
      value: '#x + #x',
      selection: { start: 1, end: 2 },
      version: 3
    })

    expect(
      localizeSourceLensDocumentHighlightsResponse({
        context,
        response: [
          {
            range: {
              start: { line: 1, character: 1 },
              end: { line: 1, character: 2 }
            },
            kind: 2
          },
          {
            range: {
              start: { line: 1, character: 6 },
              end: { line: 1, character: 7 }
            },
            kind: 2
          },
          {
            range: {
              start: { line: 0, character: 5 },
              end: { line: 0, character: 6 }
            },
            kind: 3
          }
        ]
      })
    ).toEqual([
      {
        range: {
          start: { line: 0, character: 1 },
          end: { line: 0, character: 2 }
        },
        kind: 2
      },
      {
        range: {
          start: { line: 0, character: 6 },
          end: { line: 0, character: 7 }
        },
        kind: 2
      }
    ])
  })

  test('localizes document links from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#import "dep.typ": alpha\n#read("data.txt")\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('#read')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: {
        start: replaceStart,
        end: replaceStart + '#read("data.txt")'.length
      },
      value: '#read("data.txt")',
      selection: { start: '#read("'.length, end: '#read("'.length },
      version: 3
    })

    expect(
      localizeSourceLensDocumentLinksResponse({
        context,
        response: [
          {
            range: {
              start: { line: 1, character: '#read("'.length },
              end: { line: 1, character: '#read("data.txt'.length }
            },
            target: 'file:///untitled/data.txt',
            tooltip: 'Open data.txt'
          },
          {
            range: {
              start: { line: 0, character: '#import "'.length },
              end: { line: 0, character: '#import "dep.typ'.length }
            },
            target: 'file:///untitled/dep.typ'
          }
        ]
      })
    ).toEqual([
      {
        range: {
          start: { line: 0, character: '#read("'.length },
          end: { line: 0, character: '#read("data.txt'.length }
        },
        target: 'file:///untitled/data.txt',
        tooltip: 'Open data.txt'
      }
    ])
  })

  test('localizes document colors from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#set text(red)\n#rect(fill: rgb("#dbeafe"))\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const value = '#rect(fill: rgb("#dbeafe"))'
    const replaceStart = document.text.indexOf(value)
    const colorStart = '#rect(fill: rgb("'.length
    const colorEnd = '#rect(fill: rgb("#dbeafe'.length
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: {
        start: replaceStart,
        end: replaceStart + value.length
      },
      value,
      selection: { start: colorStart, end: colorEnd },
      version: 3
    })

    expect(
      localizeSourceLensDocumentColorsResponse({
        context,
        response: [
          {
            range: {
              start: { line: 1, character: colorStart },
              end: { line: 1, character: colorEnd }
            },
            color: { red: 0.86, green: 0.92, blue: 0.99, alpha: 1 }
          },
          {
            range: {
              start: { line: 0, character: '#set text('.length },
              end: { line: 0, character: '#set text(red'.length }
            },
            color: { red: 1, green: 0, blue: 0, alpha: 1 }
          }
        ]
      })
    ).toEqual([
      {
        range: {
          start: { line: 0, character: colorStart },
          end: { line: 0, character: colorEnd }
        },
        color: { red: 0.86, green: 0.92, blue: 0.99, alpha: 1 }
      }
    ])
  })

  test('localizes color presentation edits into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#set text(red)\n#rect(fill: rgb("#dbeafe"))\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const value = '#rect(fill: rgb("#dbeafe"))'
    const replaceStart = document.text.indexOf(value)
    const colorStart = '#rect(fill: '.length
    const colorEnd = '#rect(fill: rgb("#dbeafe")'.length
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: {
        start: replaceStart,
        end: replaceStart + value.length
      },
      value,
      selection: { start: colorStart, end: colorEnd },
      version: 3
    })

    expect(
      localizeSourceLensColorPresentationsResponse({
        context,
        response: [
          {
            label: 'rgb("#000000")',
            textEdit: {
              range: {
                start: { line: 1, character: colorStart },
                end: { line: 1, character: colorEnd }
              },
              newText: 'rgb("#000000")'
            },
            additionalTextEdits: [
              {
                range: {
                  start: { line: 0, character: 0 },
                  end: { line: 0, character: 0 }
                },
                newText: '#let palette = (:)\n'
              }
            ]
          }
        ]
      })
    ).toEqual([
      {
        label: 'rgb("#000000")',
        textEdit: {
          range: {
            start: { line: 0, character: colorStart },
            end: { line: 0, character: colorEnd }
          },
          newText: 'rgb("#000000")'
        }
      }
    ])
  })
})
