// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

vi.mock(
  '../../../../src/renderer/src/source-editor/monaco/textmate-tokenizer',
  () => ({
    createTinymistTextMateTokensProvider: vi.fn(async () => {
      const state = {
        clone() {
          return this
        },
        equals() {
          return true
        }
      }
      return {
        getInitialState: () => state,
        tokenize: () => ({ tokens: [], endState: state })
      }
    }),
    loadTinymistOnigurumaWasm: vi.fn()
  })
)

import { MonacoWorkspaceTextModelFactory } from '../../../../src/renderer/src/editor/source-repository/monaco-text-model'
import { initializeTylinaMonacoServices } from '../../../../src/renderer/src/editor/source-repository/monaco-workspace-edit-bridge'
import {
  configureMonaco,
  TYLINA_TYPST_LANGUAGE_ID
} from '../../../../src/renderer/src/source-editor/monaco/typst-config'

afterEach(() => {
  for (const model of monaco.editor.getModels()) {
    model.dispose()
  }
})

describe('Typst Monaco bootstrap', () => {
  test('registers Typst after the workspace edit service is initialized', () => {
    initializeTylinaMonacoServices()
    configureMonaco()

    const model = new MonacoWorkspaceTextModelFactory(TYLINA_TYPST_LANGUAGE_ID)
      .createModel({
        filePath: '/workspace/main.typ',
        uri: 'file:///workspace/main.typ',
        contents: '#let answer = 42\n'
      })
      .model

    expect(
      monaco.languages.getLanguages().some(({ id }) => id === TYLINA_TYPST_LANGUAGE_ID)
    ).toBe(true)
    expect(model.getLanguageId()).toBe(TYLINA_TYPST_LANGUAGE_ID)
  })

  test('registers built-in highlighting modes for canonical text files', () => {
    configureMonaco()

    expect(monaco.languages.getLanguages()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'markdown' }),
      expect.objectContaining({ id: 'json' }),
      expect.objectContaining({ id: 'yaml' })
    ]))
  })
})
