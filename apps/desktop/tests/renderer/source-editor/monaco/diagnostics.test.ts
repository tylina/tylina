import { describe, expect, test } from 'vitest'

import type { SourceEditorDiagnosticMarker } from '../../../../../../packages/editor/src/source-editor/language-service/bridge'
import {
  createMonacoDiagnosticHoverContents,
  createMonacoDiagnosticMarkerData
} from '../../../../../../packages/editor/src/source-editor/monaco/diagnostics'

describe('Monaco source editor diagnostics', () => {
  test('maps source diagnostic markers to Monaco marker data with UTF-16 offsets and severity', () => {
    const source = 'A中😀B\n#let value = 1\n'
    const markers: SourceEditorDiagnosticMarker[] = [
      {
        uri: 'untitled:///main.typ',
        sourceSelection: {
          start: 'A'.length,
          end: 'A中😀'.length
        },
        severity: 'error',
        message: '中文 diagnostic',
        source: 'tinymist'
      },
      {
        uri: 'untitled:///main.typ',
        sourceSelection: {
          start: source.indexOf('value'),
          end: source.indexOf('value') + 'value'.length
        },
        severity: 'warning',
        message: 'warning diagnostic',
        code: 'unused'
      }
    ]

    expect(
      createMonacoDiagnosticMarkerData({
        model: createTextModel(source),
        markers,
        severity: {
          error: 8,
          warning: 4,
          information: 2,
          hint: 1
        }
      })
    ).toEqual([
      {
        startLineNumber: 1,
        startColumn: 2,
        endLineNumber: 1,
        endColumn: 5,
        severity: 8,
        message: '中文 diagnostic',
        source: 'tinymist'
      },
      {
        startLineNumber: 2,
        startColumn: 6,
        endLineNumber: 2,
        endColumn: 11,
        severity: 4,
        message: 'warning diagnostic',
        code: 'unused'
      }
    ])
  })

  test('ignores diagnostics for other source editor models', () => {
    expect(
      createMonacoDiagnosticMarkerData({
        model: createTextModel('= Tylina\n'),
        markers: [
          {
            uri: 'file:///other.typ',
            sourceSelection: { start: 0, end: 3 },
            severity: 'error',
            message: 'wrong file'
          }
        ],
        severity: {
          error: 8,
          warning: 4,
          information: 2,
          hint: 1
        },
        uri: 'untitled:///main.typ'
      })
    ).toEqual([])
  })

  test('matches equivalent Windows file URI spellings', () => {
    expect(
      createMonacoDiagnosticMarkerData({
        model: createTextModel('Main'),
        markers: [{
          uri: 'file:///C:/Projects/Tylina/main.typ',
          sourceSelection: { start: 0, end: 4 },
          severity: 'error',
          message: 'Windows diagnostic'
        }],
        severity: {
          error: 8,
          warning: 4,
          information: 2,
          hint: 1
        },
        uri: 'file:///c%3A/Projects/Tylina/main.typ'
      })
    ).toHaveLength(1)
  })

  test('creates hover contents only for diagnostics covering the current source offset', () => {
    const markers: SourceEditorDiagnosticMarker[] = [
      {
        uri: 'untitled:///main.typ',
        sourceSelection: { start: 4, end: 10 },
        severity: 'error',
        message: 'expected expression',
        source: 'tinymist',
        code: 'syntax'
      },
      {
        uri: 'untitled:///main.typ',
        sourceSelection: { start: 12, end: 12 },
        severity: 'warning',
        message: 'zero-width warning'
      },
      {
        uri: 'file:///other.typ',
        sourceSelection: { start: 4, end: 10 },
        severity: 'error',
        message: 'wrong file'
      }
    ]

    expect(
      createMonacoDiagnosticHoverContents({
        markers,
        offset: 5,
        uri: 'untitled:///main.typ'
      })
    ).toEqual([{ value: '**Tinymist error syntax**: expected expression' }])

    expect(
      createMonacoDiagnosticHoverContents({
        markers,
        offset: 12,
        uri: 'untitled:///main.typ'
      })
    ).toEqual([{ value: '**Warning**: zero-width warning' }])

    expect(
      createMonacoDiagnosticHoverContents({
        markers,
        offset: 10,
        uri: 'untitled:///main.typ'
      })
    ).toEqual([])
  })
})

function createTextModel(text: string): {
  getValueLength(): number
  getPositionAt(offset: number): { lineNumber: number; column: number }
} {
  return {
    getValueLength() {
      return text.length
    },
    getPositionAt(offset) {
      const clamped = Math.max(0, Math.min(offset, text.length))
      let lineNumber = 1
      let lineStart = 0

      for (let index = 0; index < clamped; index += 1) {
        if (text[index] === '\n') {
          lineNumber += 1
          lineStart = index + 1
        }
      }

      return {
        lineNumber,
        column: clamped - lineStart + 1
      }
    }
  }
}
