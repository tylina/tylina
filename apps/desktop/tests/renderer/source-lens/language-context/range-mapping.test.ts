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

describe('source lens language context range mapping', () => {
  test('maps lens-local selection into a full draft Typst document for Tinymist', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Title\nBefore $ x $ after\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('$ x $')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '$ x $'.length },
      value: '$ al $',
      selection: { start: '$ al'.length, end: '$ al'.length },
      version: 9
    })

    expect(context.document).toEqual({
      ...document,
      version: 9,
      text: '= Title\nBefore $ al $ after\n'
    })
    expect(context.sourceSelection).toEqual({
      start: replaceStart + '$ al'.length,
      end: replaceStart + '$ al'.length
    })
    expect(context.toSourceSelection({ start: 2, end: 4 })).toEqual({
      start: replaceStart + 2,
      end: replaceStart + 4
    })
  })

  test('keeps preserved lens affixes out of local Tinymist range mapping', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let x = 0\n== 标题\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: 0, end: '#let x = 0\n'.length },
      value: '#let x = 1',
      replacementSuffix: '\n',
      selection: { start: '#let x = 1'.length, end: '#let x = 1'.length },
      version: 2
    })

    expect(context.document.text).toBe('#let x = 1\n== 标题\n')
    expect(context.sourceSelection).toEqual({
      start: '#let x = 1'.length,
      end: '#let x = 1'.length
    })
    expect(
      context.toLocalSelection({
        start: '#let x = 1'.length,
        end: '#let x = 1\n'.length
      })
    ).toBeNull()
    expect(context.toSourceSelection({ start: 0, end: '#let'.length })).toEqual({
      start: 0,
      end: '#let'.length
    })
  })

  test('maps Tinymist source ranges back into lens-local ranges only inside the draft span', () => {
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
      value: '$ alpha $',
      selection: { start: '$ alpha'.length, end: '$ alpha'.length },
      version: 2
    })

    expect(
      context.toLocalSelection({
        start: replaceStart + '$ '.length,
        end: replaceStart + '$ alpha'.length
      })
    ).toEqual({ start: '$ '.length, end: '$ alpha'.length })
    expect(context.toLocalSelection({ start: 0, end: 4 })).toBeNull()
    expect(
      context.toLocalSelection({
        start: replaceStart + '$ alpha $'.length - 1,
        end: replaceStart + '$ alpha $'.length + 1
      })
    ).toBeNull()
  })

  test('keeps offsets stable across CJK and emoji inside the lens value', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '前缀 #strong[旧] 后缀\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('#strong')
    const value = '#strong[中文😀text]'
    const localStart = value.indexOf('😀')
    const localEnd = localStart + '😀'.length
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: {
        start: replaceStart,
        end: replaceStart + '#strong[旧]'.length
      },
      value,
      selection: { start: localStart, end: localEnd },
      version: 4
    })

    expect(context.sourceSelection).toEqual({
      start: replaceStart + localStart,
      end: replaceStart + localEnd
    })
    expect(
      context.toLocalSelection({
        start: replaceStart + localStart,
        end: replaceStart + localEnd
      })
    ).toEqual({ start: localStart, end: localEnd })
  })
})
