import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import {
  INITIAL,
  Registry,
  parseRawGrammar,
  type IGrammar,
  type IRawGrammar,
  type StateStack
} from 'vscode-textmate'
import {
  createOnigScanner,
  createOnigString,
  loadWASM,
  type OnigScanner,
  type OnigString
} from 'vscode-oniguruma'

const TINYMIST_TYPST_SCOPE_NAME = 'source.typst'
const TINYMIST_TYPST_LANGUAGE_ID = 1

export interface TinymistTextMateTokensProviderOptions {
  typstGrammar: string
  loadWasm: () => ArrayBuffer | Response | Promise<ArrayBuffer | Response>
}

export interface TinymistOnigurumaWasmLoaderOptions {
  fetchWasm?: (url: string) => Promise<Response>
  importModule?: (url: string) => Promise<{ default?: unknown }>
}

class TinymistTextMateState implements monaco.languages.IState {
  constructor(readonly ruleStack: StateStack | null) {}

  clone(): monaco.languages.IState {
    return new TinymistTextMateState(this.ruleStack)
  }

  equals(other: monaco.languages.IState): boolean {
    if (!(other instanceof TinymistTextMateState)) {
      return false
    }

    if (!this.ruleStack || !other.ruleStack) {
      return this.ruleStack === other.ruleStack
    }

    return this.ruleStack === other.ruleStack || this.ruleStack.equals(other.ruleStack)
  }
}

export async function createTinymistTextMateTokensProvider({
  typstGrammar,
  loadWasm
}: TinymistTextMateTokensProviderOptions): Promise<monaco.languages.TokensProvider> {
  const grammar = await createTinymistTextMateGrammar({ typstGrammar, loadWasm })

  return {
    getInitialState() {
      return new TinymistTextMateState(INITIAL)
    },
    tokenize(line, state) {
      const previousState =
        state instanceof TinymistTextMateState ? state.ruleStack : INITIAL
      const result = grammar.tokenizeLine(line, previousState)

      return {
        tokens: result.tokens.map((token) => ({
          startIndex: token.startIndex,
          scopes: mapTinymistTextMateScopesToMonacoToken(token.scopes)
        })),
        endState: new TinymistTextMateState(result.ruleStack)
      }
    }
  }
}

export function mapTinymistTextMateScopesToMonacoToken(scopes: readonly string[]): string {
  const normalizedScopes = normalizeTextMateScopes(scopes)
  const hasScope = (scope: string): boolean => normalizedScopes.includes(scope)
  const hasScopeStartingWith = (prefix: string): boolean =>
    normalizedScopes.some((scope) => scope.startsWith(prefix))

  if (hasScopeStartingWith('invalid.')) {
    return 'error'
  }

  if (hasScopeStartingWith('comment.')) {
    return 'comment'
  }

  if (hasScope('markup.heading.typst')) {
    return hasScope('punctuation.definition.heading.typst') ? 'marker' : 'heading'
  }

  if (hasScope('markup.bold.typst') && hasScope('markup.italic.typst')) {
    return 'text.strong.emph'
  }

  if (hasScope('markup.bold.typst')) {
    return hasScope('punctuation.definition.bold.typst') ? 'marker' : 'text.strong'
  }

  if (hasScope('markup.italic.typst')) {
    return hasScope('punctuation.definition.italic.typst') ? 'marker' : 'text.emph'
  }

  if (hasScope('markup.math.typst')) {
    if (
      hasScope('punctuation.definition.string.begin.math.typst') ||
      hasScope('punctuation.definition.string.end.math.typst') ||
      hasScope('punctuation.definition.math.typst')
    ) {
      return 'delim.math'
    }

    if (hasScope('keyword.operator.math.typst')) {
      return 'operator.math'
    }

    return 'text.math'
  }

  if (hasScope('markup.list.term.typst') || hasScope('markup.bold.term.typst')) {
    return 'term'
  }

  if (
    hasScope('punctuation.definition.list.begin.typst') ||
    hasScope('punctuation.definition.reference.typst')
  ) {
    return 'marker'
  }

  if (hasScope('string.other.label.typst') || hasScope('entity.name.label.typst')) {
    return 'label'
  }

  if (hasScope('string.other.reference.typst') || hasScope('markup.other.reference.typst')) {
    return 'ref'
  }

  if (hasScope('markup.underline.link.typst')) {
    return 'link'
  }

  if (hasScopeStartingWith('markup.raw.')) {
    return 'raw'
  }

  if (hasScopeStartingWith('constant.character.escape')) {
    return 'escape'
  }

  if (hasScope('constant.language.boolean.typst')) {
    return 'bool'
  }

  if (hasScopeStartingWith('constant.numeric.')) {
    return 'number'
  }

  if (hasScopeStartingWith('string.')) {
    return 'string'
  }

  if (hasScopeStartingWith('keyword.operator.')) {
    return 'operator'
  }

  if (hasScopeStartingWith('keyword.')) {
    return 'keyword'
  }

  if (hasScopeStartingWith('entity.name.function.')) {
    return 'function'
  }

  if (hasScopeStartingWith('entity.name.type.')) {
    return 'type'
  }

  if (hasScopeStartingWith('punctuation.')) {
    return 'punct'
  }

  if (hasScopeStartingWith('variable.')) {
    return 'pol'
  }

  return 'text'
}

export async function loadTinymistOnigurumaWasm(
  wasmUrl: string,
  options: TinymistOnigurumaWasmLoaderOptions = {}
): Promise<ArrayBuffer> {
  const fetchWasm = options.fetchWasm ?? ((url: string) => fetch(url))
  const importModule =
    options.importModule ??
    ((url: string) => import(/* @vite-ignore */ url) as Promise<{ default?: unknown }>)

  const firstResponse = await fetchWasm(wasmUrl)
  const firstBytes = await readSuccessfulResponseBytes(firstResponse, wasmUrl)
  if (hasWasmMagic(firstBytes)) {
    return firstBytes
  }

  const module = await importModule(wasmUrl)
  if (typeof module.default !== 'string' || module.default.length === 0) {
    throw new Error('Tinymist oniguruma wasm URL proxy did not export a wasm URL.')
  }

  const resolvedWasmUrl = new URL(module.default, wasmUrl).toString()
  const wasmResponse = await fetchWasm(resolvedWasmUrl)
  const wasmBytes = await readSuccessfulResponseBytes(wasmResponse, resolvedWasmUrl)
  if (!hasWasmMagic(wasmBytes)) {
    throw new Error('Tinymist oniguruma wasm loader did not receive valid wasm bytes.')
  }

  return wasmBytes
}

async function readSuccessfulResponseBytes(response: Response, url: string): Promise<ArrayBuffer> {
  if (!response.ok) {
    throw new Error(`Tinymist oniguruma wasm request failed: ${url} (${response.status})`)
  }

  return response.arrayBuffer()
}

function hasWasmMagic(bytes: ArrayBuffer): boolean {
  const view = new Uint8Array(bytes)
  return view[0] === 0x00 && view[1] === 0x61 && view[2] === 0x73 && view[3] === 0x6d
}

function normalizeTextMateScopes(scopes: readonly string[]): string[] {
  return scopes.flatMap((scope) => scope.split(/\s+/).filter(Boolean))
}

async function createTinymistTextMateGrammar({
  typstGrammar,
  loadWasm
}: TinymistTextMateTokensProviderOptions): Promise<IGrammar> {
  await loadWASM(await loadWasm())
  const rawGrammar = parseRawGrammar(typstGrammar, 'typst.tmLanguage.json')
  const registry = new Registry({
    onigLib: Promise.resolve({
      createOnigScanner(patterns: string[]): OnigScanner {
        return createOnigScanner(patterns)
      },
      createOnigString(text: string): OnigString {
        return createOnigString(text)
      }
    }),
    async loadGrammar(scopeName) {
      return scopeName === TINYMIST_TYPST_SCOPE_NAME ? rawGrammar : null
    }
  })
  const grammar = await registry.loadGrammarWithConfiguration(
    TINYMIST_TYPST_SCOPE_NAME,
    TINYMIST_TYPST_LANGUAGE_ID,
    createTinymistGrammarConfiguration(rawGrammar)
  )

  if (!grammar) {
    throw new Error('Tinymist Typst TextMate grammar could not be loaded.')
  }

  return grammar
}

function createTinymistGrammarConfiguration(
  _grammar: IRawGrammar
): Parameters<Registry['loadGrammarWithConfiguration']>[2] {
  return {
    tokenTypes: {
      'punctuation.definition.string.begin.math.typst': 0,
      'punctuation.definition.string.end.math.typst': 0
    },
    balancedBracketSelectors: ['meta.expr', 'meta.brace', 'markup.math.typst'],
    unbalancedBracketSelectors: [
      'markup.content.brace.typst',
      'markup.raw.block.typst',
      'markup.raw.inline.typst',
      'string.other.label.typst',
      'string.quoted.double.typst',
      'constant.other.symbol.typst',
      'constant.character.escape',
      'comment.block.typst',
      'comment.line.double-slash.typst'
    ],
    embeddedLanguages: {}
  }
}
