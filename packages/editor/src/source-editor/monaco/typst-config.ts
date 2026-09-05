import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import 'monaco-editor/esm/vs/editor/editor.all.js'
import JsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import '../../editor/source-repository/monaco-builtin-languages'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import typstTextMateGrammar from '../../tinymist-assets/out/typst.tmLanguage.json?raw'
import {
  createTinymistTextMateTokensProvider,
  loadTinymistOnigurumaWasm
} from './textmate-tokenizer'
import tinymistOnigurumaWasmUrl from 'vscode-oniguruma/release/onig.wasm?url'

export const TYLINA_TYPST_MONACO_LIGHT_THEME = 'tylina-typst-light'
export const TYLINA_TYPST_MONACO_DARK_THEME = 'tylina-typst-dark'
export const TYLINA_TYPST_LANGUAGE_ID = 'typst'
export const TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID = 'tylina-source-lens-typst'
export const TYLINA_MONACO_SCROLLBAR_SIZE_PX = 6
export const TYLINA_MONACO_CARET_ANIMATION_OPTIONS = {
  cursorBlinking: 'smooth',
  cursorSmoothCaretAnimation: 'on'
} satisfies Pick<
  monaco.editor.IStandaloneEditorConstructionOptions,
  'cursorBlinking' | 'cursorSmoothCaretAnimation'
>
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
export const TINYMIST_TYPST_LANGUAGE_CONFIGURATION: monaco.languages.LanguageConfiguration = {
  comments: {
    lineComment: '//',
    blockComment: ['/*', '*/']
  },
  brackets: [
    ['[', ']'],
    ['{', '}'],
    ['(', ')']
  ],
  autoClosingPairs: [
    { open: '[', close: ']' },
    { open: '{', close: '}' },
    { open: '(', close: ')' },
    { open: '"', close: '"', notIn: ['string'] },
    { open: '$', close: '$', notIn: ['string'] }
  ],
  autoCloseBefore: ';:.,=}])>$ \n\t',
  surroundingPairs: [
    { open: '[', close: ']' },
    { open: '{', close: '}' },
    { open: '(', close: ')' },
    { open: '"', close: '"' },
    { open: '*', close: '*' },
    { open: '_', close: '_' },
    { open: '`', close: '`' },
    { open: '$', close: '$' }
  ]
}

declare global {
  interface Window {
    MonacoEnvironment?: {
      getWorker?(moduleId: string, label: string): Worker
    }
  }
}

let monacoConfigured = false

export function getTylinaMonacoTheme(): string {
  return document.documentElement.dataset.theme === 'dark'
    ? TYLINA_TYPST_MONACO_DARK_THEME
    : TYLINA_TYPST_MONACO_LIGHT_THEME
}

export function configureMonaco(): void {
  if (!window.MonacoEnvironment) {
    window.MonacoEnvironment = {
      getWorker(_moduleId, label) {
        if (label === 'json') return new JsonWorker()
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
    monaco.languages.setLanguageConfiguration(
      language.id,
      TINYMIST_TYPST_LANGUAGE_CONFIGURATION
    )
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

  const tokenRules: monaco.editor.ITokenThemeRule[] = [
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

  monaco.editor.defineTheme(TYLINA_TYPST_MONACO_LIGHT_THEME, {
    base: 'vs',
    inherit: true,
    colors: {
      focusBorder: '#00000000',
      contrastActiveBorder: '#00000000',
      contrastBorder: '#00000000',
      'editor.background': '#FFFFFF',
      'editor.foreground': '#191919',
      'editorLineNumber.foreground': '#9ca3af',
      'editorLineNumber.activeForeground': '#374151',
      'editorSuggestWidget.background': '#FFFFFF',
      'editorSuggestWidget.border': '#D8DEE8',
      'editorSuggestWidget.foreground': '#20242A',
      'editorSuggestWidget.highlightForeground': '#2563EB',
      'editorSuggestWidget.selectedBackground': '#EAF0FA',
      'editorSuggestWidget.selectedForeground': '#20242A',
      'editorHoverWidget.background': '#FFFFFF',
      'editorHoverWidget.border': '#D8DEE8',
      'editorHoverWidget.foreground': '#20242A',
      'editorHoverWidget.statusBarBackground': '#F8FAFC',
      'editorWidget.background': '#FFFFFF',
      'editorWidget.border': '#D8DEE8',
      'editorWidget.foreground': '#20242A',
      'editorWidget.resizeBorder': '#9AA8BC',
      'editorWidget.shadow': '#14234126',
      'list.hoverBackground': '#F4F6F9',
      'list.focusBackground': '#EAF0FA',
      'list.focusForeground': '#20242A',
      'list.focusOutline': '#00000000',
      'scrollbarSlider.background': '#0F172A29',
      'scrollbarSlider.hoverBackground': '#0F172A38',
      'scrollbarSlider.activeBackground': '#0F172A47'
    },
    // Tinymist supplies the semantic token stream; these rules only make its tokens visible.
    rules: tokenRules
  })
  monaco.editor.defineTheme(TYLINA_TYPST_MONACO_DARK_THEME, {
    base: 'vs-dark',
    inherit: true,
    colors: {
      focusBorder: '#00000000',
      contrastActiveBorder: '#00000000',
      contrastBorder: '#00000000',
      'editor.background': '#17191D',
      'editor.foreground': '#E5E7EB',
      'editorLineNumber.foreground': '#707783',
      'editorLineNumber.activeForeground': '#D1D5DB',
      'editorSuggestWidget.background': '#23262C',
      'editorSuggestWidget.border': '#3A3F48',
      'editorSuggestWidget.foreground': '#E5E7EB',
      'editorSuggestWidget.highlightForeground': '#7EB2FF',
      'editorSuggestWidget.selectedBackground': '#35435B',
      'editorSuggestWidget.selectedForeground': '#F3F4F6',
      'editorHoverWidget.background': '#23262C',
      'editorHoverWidget.border': '#3A3F48',
      'editorHoverWidget.foreground': '#E5E7EB',
      'editorHoverWidget.statusBarBackground': '#1D2025',
      'editorWidget.background': '#23262C',
      'editorWidget.border': '#3A3F48',
      'editorWidget.foreground': '#E5E7EB',
      'editorWidget.resizeBorder': '#657083',
      'editorWidget.shadow': '#00000066',
      'list.hoverBackground': '#2C3037',
      'list.focusBackground': '#35435B',
      'list.focusForeground': '#F3F4F6',
      'list.focusOutline': '#00000000',
      'scrollbarSlider.background': '#FFFFFF24',
      'scrollbarSlider.hoverBackground': '#FFFFFF33',
      'scrollbarSlider.activeBackground': '#FFFFFF42'
    },
    rules: tokenRules.map((rule) => ({
      ...rule,
      foreground: darkTokenColor(rule.foreground)
    }))
  })
  monaco.editor.setTheme(getTylinaMonacoTheme())
  window.addEventListener('tylina:color-theme-changed', () => {
    monaco.editor.setTheme(getTylinaMonacoTheme())
  })

  monacoConfigured = true
}

function darkTokenColor(color: string | undefined): string | undefined {
  const colors: Record<string, string> = {
    '6B7280': '9CA3AF',
    '1F7A4D': '7DD3A7',
    '7C3AED': 'C4A7FF',
    '475569': 'AAB4C3',
    B45309: 'F2B66D',
    '0F5F99': '7DC4F5',
    '0F766E': '6ED3C7',
    '0369A1': '73C7F2',
    BE123C: 'FF8FA3',
    '2563EB': '7EB2FF',
    '334155': 'B8C1CE',
    C2410C: 'F5A273',
    DC2626: 'FF7B7B',
    '111827': 'F3F4F6',
    '7C2D12': 'F3A27D'
  }
  return color ? (colors[color] ?? color) : undefined
}
