import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import { describe, expect, test } from 'vitest'

import typstGrammar from '../../../../../../packages/editor/src/tinymist-assets/out/typst.tmLanguage.json?raw'
import {
  createTinymistTextMateTokensProvider,
  loadTinymistOnigurumaWasm,
  mapTinymistTextMateScopesToMonacoToken
} from '../../../../../../packages/editor/src/source-editor/monaco/textmate-tokenizer'

const require = createRequire(import.meta.url)

function readOnigurumaWasm(): ArrayBuffer {
  const wasmPath = require.resolve('vscode-oniguruma/release/onig.wasm')
  const wasmBuffer = readFileSync(wasmPath)
  return wasmBuffer.buffer.slice(
    wasmBuffer.byteOffset,
    wasmBuffer.byteOffset + wasmBuffer.byteLength
  )
}

function tokenAtText(
  result: ReturnType<Awaited<ReturnType<typeof createTinymistTextMateTokensProvider>>['tokenize']>,
  source: string,
  text: string
): string | undefined {
  const offset = source.indexOf(text)
  if (offset < 0) {
    throw new Error(`Text not found in test source: ${text}`)
  }

  return result.tokens.find((token, index) => {
    const nextToken = result.tokens[index + 1]
    const endIndex = nextToken?.startIndex ?? source.length
    return token.startIndex <= offset && offset < endIndex
  })?.scopes
}

describe('Tinymist TextMate tokenizer', () => {
  test('loads real oniguruma wasm behind Vite asset URL proxy modules', async () => {
    const wasmBytes = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
    const requestedUrls: string[] = []

    const wasm = await loadTinymistOnigurumaWasm('http://localhost/onig.wasm?import&url', {
      async fetchWasm(url) {
        requestedUrls.push(url)
        if (url === 'http://localhost/assets/onig.wasm') {
          return new Response(wasmBytes, {
            headers: { 'content-type': 'application/wasm' }
          })
        }

        return new Response('export default "/assets/onig.wasm"', {
          headers: { 'content-type': 'text/javascript' }
        })
      },
      async importModule() {
        return { default: '/assets/onig.wasm' }
      }
    })

    expect(Array.from(new Uint8Array(wasm))).toEqual(Array.from(wasmBytes))
    expect(requestedUrls).toEqual([
      'http://localhost/onig.wasm?import&url',
      'http://localhost/assets/onig.wasm'
    ])
  })

  test('uses Tinymist TextMate scopes as the source of Monaco theme tokens', () => {
    expect(
      mapTinymistTextMateScopesToMonacoToken([
        'source.typst',
        'markup.heading.typst',
        'punctuation.definition.heading.typst'
      ])
    ).toBe('marker')
    expect(mapTinymistTextMateScopesToMonacoToken(['source.typst', 'markup.heading.typst'])).toBe(
      'heading'
    )
    expect(mapTinymistTextMateScopesToMonacoToken(['source.typst', 'markup.math.typst'])).toBe(
      'text.math'
    )
    expect(
      mapTinymistTextMateScopesToMonacoToken([
        'source.typst',
        'meta.expr.typst',
        'entity.name.function.typst'
      ])
    ).toBe('function')
  })

  test('tokenizes Typst source through the mapped Tinymist TextMate provider', async () => {
    const provider = await createTinymistTextMateTokensProvider({
      typstGrammar,
      loadWasm: readOnigurumaWasm
    })
    const result = provider.tokenize('#set text(red)', provider.getInitialState())
    const scopes = result.tokens.map((token) => token.scopes)

    expect(scopes).toContain('keyword')
    expect(scopes).toContain('function')
  })

  test('maps Tinymist TextMate scopes to Monaco theme tokens', async () => {
    const provider = await createTinymistTextMateTokensProvider({
      typstGrammar,
      loadWasm: readOnigurumaWasm
    })

    const headingSource = '== 标题'
    const heading = provider.tokenize(headingSource, provider.getInitialState())
    expect(heading.tokens.map((token) => token.scopes)).toContain('marker')
    expect(heading.tokens.map((token) => token.scopes)).toContain('heading')
    expect(tokenAtText(heading, headingSource, '标题')).toBe('heading')

    const math = provider.tokenize('$alpha + beta$', provider.getInitialState())
    expect(math.tokens.map((token) => token.scopes)).toContain('delim.math')
    expect(math.tokens.map((token) => token.scopes)).toContain('text.math')

    const code = provider.tokenize('#set text(red)', provider.getInitialState())
    expect(code.tokens.map((token) => token.scopes)).toContain('keyword')
    expect(code.tokens.map((token) => token.scopes)).toContain('function')
  })
})
