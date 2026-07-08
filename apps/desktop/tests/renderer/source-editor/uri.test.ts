import { describe, expect, test } from 'vitest'

import { createMonacoSourceEditorUriKey } from '../../../src/renderer/src/source-editor/uri'

describe('source editor URI helpers', () => {
  test('matches Monaco normalized untitled URIs with source editor document URIs', () => {
    expect(createMonacoSourceEditorUriKey('untitled:///main.typ')).toBe(
      'untitled:/main.typ'
    )
    expect(createMonacoSourceEditorUriKey('untitled:/main.typ')).toBe(
      'untitled:/main.typ'
    )
  })

  test('keeps file URIs stable for Monaco source editor model identity checks', () => {
    expect(createMonacoSourceEditorUriKey('file:///Users/orangex4/workspace/main.typ')).toBe(
      'file:///Users/orangex4/workspace/main.typ'
    )
  })
})
