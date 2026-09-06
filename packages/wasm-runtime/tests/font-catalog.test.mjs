import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import init, { inspect_font, WasmCompiler } from '../generated/tylina_tinymist.js'

await init({ module_or_path: await readFile(new URL('../generated/tylina_tinymist_bg.wasm', import.meta.url)) })
const manifest = JSON.parse(await readFile(new URL('../generated/runtime.json', import.meta.url), 'utf8'))
const families = new Map()
for (const asset of manifest.fontAssets) {
  for (const face of asset.faces) {
    const entries = families.get(face.family) ?? []
    entries.push({ asset, face })
    families.set(face.family, entries)
  }
}

test('catalog includes the complete requested regional Noto and IBM Plex families', () => {
  for (const region of ['JP', 'KR', 'SC', 'TC', 'HK']) {
    for (const [family, weights] of [
      ['Noto Sans CJK', [100, 300, 350, 400, 500, 700, 900]],
      ['Noto Serif CJK', [200, 300, 400, 500, 600, 700, 900]],
      ['Noto Sans Mono CJK', [400, 700]]
    ]) {
      const name = `${family} ${region}`
      assert.deepEqual(families.get(name)?.map(({ face }) => face.variant.weight).sort((a, b) => a - b), weights, name)
    }
  }
  for (const name of ['Math', 'Mono', 'Sans', 'Sans Arabic', 'Sans Devanagari',
    'Sans Hebrew', 'Sans KR', 'Sans Thai', 'Sans Thai Looped', 'Serif']) {
    assert.ok(families.has(`IBM Plex ${name}`), `Missing IBM Plex ${name}`)
  }
  assert.ok(families.get('IBM Plex Sans').some(({ face }) => face.variant.stretch < 1000), 'Plex condensed variants')
  for (const name of ['DejaVu Sans Mono', 'Libertinus Serif', 'New Computer Modern', 'New Computer Modern Math']) {
    assert.ok(families.has(name), `Missing Typst asset ${name}`)
  }
  assert.ok(manifest.licenses.includes('typst-assets-NOTICE'))
  for (const name of ['NotoSansCJK-LICENSE', 'NotoSerifCJK-LICENSE', 'IBMPlex-LICENSE.txt']) {
    assert.ok(manifest.licenses.includes(`fonts/${name}`))
  }
})

test('every catalog face agrees with the actual pinned font bytes', async () => {
  for (const asset of manifest.fontAssets) {
    const bytes = await readFile(new URL(`../generated/${asset.file}`, import.meta.url))
    assert.deepEqual(inspect_font(bytes), asset.faces, asset.file)
  }
})

test('regional Sans and Mono selection shares one collection without fetching other weights', async (t) => {
  const compiler = new WasmCompiler()
  t.after(() => compiler.free())
  compiler.register_font_catalog(manifest.fontAssets.map(({ id, faces }) => ({ id, faces })))
  const main = '/workspace/main.typ'
  const source = ['JP', 'KR', 'SC', 'TC', 'HK'].flatMap((region) => ['Sans CJK', 'Sans Mono CJK'].map((name) =>
    `#text(font: "Noto ${name} ${region}", fallback: false)[中文 日本語 한국어]\n`)).join('')
  const query = () => JSON.parse(compiler.request(JSON.stringify({ id: 1,
    workspace: { rootPath: '/workspace', mainFilePath: main, files: [{ path: main, contents: source }], resources: [] },
    query: { kind: 'compileToSvgPages' } })))
  query()
  const missing = compiler.take_missing_fonts()
  const requested = missing.map((id) => manifest.fontAssets.find((asset) => asset.id === id))
  assert.deepEqual(requested.filter((asset) => asset.file.includes('CJK')).map((asset) => asset.file),
    ['fonts/NotoSansCJK-Regular.ttc'])
  for (const asset of requested) {
    compiler.install_font(asset.id, await readFile(new URL(`../generated/${asset.file}`, import.meta.url)))
  }
  const result = query()
  assert.equal(result.error, undefined)
  assert.ok(result.result.pages.length > 0)
  assert.deepEqual(compiler.take_missing_fonts(), [])
})
