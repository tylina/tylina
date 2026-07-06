import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import 'monaco-editor/esm/vs/editor/editor.all.js'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import typstTextMateGrammar from './tinymist-assets/out/typst.tmLanguage.json?raw'
import {
  createTinymistTextMateTokensProvider,
  loadTinymistOnigurumaWasm
} from './tinymist-textmate-tokenizer'
import tinymistOnigurumaWasmUrl from 'vscode-oniguruma/release/onig.wasm?url'

export const TYLINA_TYPST_MONACO_THEME = 'tylina-typst'
export const TYLINA_TYPST_LANGUAGE_ID = 'typst'
export const TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID = 'tylina-source-lens-typst'
export const TINYMIST_COMPLETION_TRIGGER_CHARACTERS = [
  '#',
  '(',
  '<',
  ',',
  '.',
  ':',
  '/',
  '"',
  '@'
]
export const TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS = ['(', ',', ':']

declare global {
  interface Window {
    MonacoEnvironment?: {
      getWorker?(moduleId: string, label: string): Worker
    }
  }
}

let monacoConfigured = false

export function configureMonaco(): void {
  if (!window.MonacoEnvironment) {
    window.MonacoEnvironment = {
      getWorker() {
        return new EditorWorker()
      }
    }
  }

  if (monacoConfigured) {
    return
  }

  for (const language of [
    {
      id: TYLINA_TYPST_LANGUAGE_ID,
      extensions: ['.typ'],
      aliases: ['Typst', 'typst']
    },
    {
      id: TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID,
      aliases: ['Typst Lens', 'typst-lens']
    }
  ]) {
    if (!monaco.languages.getLanguages().some((registered) => registered.id === language.id)) {
      monaco.languages.register(language)
    }
    monaco.languages.setTokensProvider(
      language.id,
      createTinymistTextMateTokensProvider({
        typstGrammar: typstTextMateGrammar,
        async loadWasm() {
          return loadTinymistOnigurumaWasm(tinymistOnigurumaWasmUrl)
        }
      })
    )
  }

  monaco.editor.defineTheme(TYLINA_TYPST_MONACO_THEME, {
    base: 'vs',
    inherit: true,
    colors: {
      'editorLineNumber.foreground': '#9ca3af',
      'editorLineNumber.activeForeground': '#374151',
      'editorSuggestWidget.selectedBackground': '#e8f0fe'
    },
    // Tinymist supplies the semantic token stream; these rules only make its tokens visible.
    rules: [
      { token: 'comment', foreground: '6B7280', fontStyle: 'italic' },
      { token: 'string', foreground: '1F7A4D' },
      { token: 'keyword', foreground: '7C3AED' },
      { token: 'operator', foreground: '475569' },
      { token: 'number', foreground: 'B45309' },
      { token: 'function', foreground: '0F5F99' },
      { token: 'decorator', foreground: '7C3AED' },
      { token: 'type', foreground: '0F766E' },
      { token: 'namespace', foreground: '0369A1' },
      { token: 'bool', foreground: 'B45309' },
      { token: 'punct', foreground: '475569' },
      { token: 'escape', foreground: 'BE123C' },
      { token: 'link', foreground: '2563EB', fontStyle: 'underline' },
      { token: 'raw', foreground: '334155' },
      { token: 'label', foreground: 'C2410C' },
      { token: 'ref', foreground: '2563EB' },
      { token: 'heading', foreground: '0F5F99', fontStyle: 'bold' },
      { token: 'marker', foreground: '6B7280' },
      { token: 'term', foreground: '0F766E', fontStyle: 'bold' },
      { token: 'delim', foreground: '475569' },
      { token: 'pol', foreground: '7C3AED' },
      { token: 'error', foreground: 'DC2626' },
      { token: 'strong', foreground: '111827', fontStyle: 'bold' },
      { token: 'emph', foreground: '111827', fontStyle: 'italic' },
      { token: 'math', foreground: '7C2D12' },
      { token: 'text.strong.emph', foreground: '111827', fontStyle: 'bold italic' },
      { token: 'text.strong', foreground: '111827', fontStyle: 'bold' },
      { token: 'text.emph', foreground: '111827', fontStyle: 'italic' },
      { token: 'text.math', foreground: '7C2D12' }
    ]
  })
  monaco.editor.setTheme(TYLINA_TYPST_MONACO_THEME)

  monacoConfigured = true
}
