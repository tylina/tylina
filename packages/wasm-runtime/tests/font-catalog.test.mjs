import { manifestUrl } from '../generated/asset-urls.js'
import { wasmUrl } from '../generated/asset-urls.js'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import init, { inspect_font, WasmCompiler } from '../generated/asset-urls.js'

await init({ module_or_path: await readFile(new URL(wasmUrl)) })
const manifest = JSON.parse(await readFile(new URL(manifestUrl), 'utf8'))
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
    const bytes = await readFile(new URL(asset.file, manifestUrl))
    assert.deepEqual(inspect_font(bytes), asset.faces, asset.file)
  }
})

test('common Playground text and math families keep their own licenses', () => {
  for (const [family, license] of [
    ['Inter', 'Inter-LICENSE'], ['Fira Code', 'FiraCode-LICENSE'],
    ['STIX Two Text', 'STIXTwoText-LICENSE'], ['STIX Two Math', 'STIXTwoMath-LICENSE']
  ]) {
    assert.ok(families.has(family), `Missing ${family}`)
    assert.ok(manifest.licenses.includes(`fonts/${license}`), `Missing ${license}`)
  }
  for (const family of ['Inter', 'STIX Two Text']) {
    assert.ok(families.get(family).some(({ face }) => face.variant.style === 'italic'), `${family} italic`)
  }
  const axis = families.get('Fira Code')[0].face.axes.find(axis => axis.tag === 'wght')
  assert.deepEqual(axis, { tag: 'wght', min: 300, max: 700, default: 300 })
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
    compiler.install_font(asset.id, await readFile(new URL(asset.file, manifestUrl)))
  }
  const result = query()
  assert.equal(result.error, undefined)
  assert.ok(result.result.pages.length > 0)
  assert.deepEqual(compiler.take_missing_fonts(), [])
})

test('Plex and common Playground families typeset with real lazy font slots', async () => {
  const samples = [
    ['Math', '$integral_0^1 x^2 dif x = 1/3$'], ['Mono', 'Monospaced 0123456789'],
    ['Sans', 'Typography 0123456789'], ['Serif', 'Typography 0123456789'],
    ['Sans Arabic', 'مرحبا بالعالم'], ['Sans Devanagari', 'नमस्ते'], ['Sans Hebrew', 'שלום'],
    ['Sans KR', '안녕하세요'], ['Sans Thai', 'สวัสดี'], ['Sans Thai Looped', 'สวัสดี']
  ]
  const fixtures = samples.map(([name, sample]) => [`IBM Plex ${name}`, sample, name === 'Math'])
  fixtures.push(['Inter', 'Typography _italic_ 0123456789', false],
    ['Fira Code', '#text(weight: 400)[let value = 42;] #text(weight: 700)[let value = 42;]', false],
    ['STIX Two Text', 'Typography _italic_ 0123456789', false],
    ['STIX Two Math', '$integral_0^1 x^2 dif x = 1/3$', true])
  for (const [family, sample, math] of fixtures) {
    const compiler = new WasmCompiler(), loaded = new Set()
    try {
      compiler.register_font_catalog(manifest.fontAssets.map(({ id, faces }) => ({ id, faces })))
      const path = '/workspace/main.typ'
      const setting = math ? '#show math.equation: set text' : '#set text'
      let result
      for (let attempt = 0; attempt < 16; attempt++) {
        result = JSON.parse(compiler.request(JSON.stringify({ id: attempt + 1,
          workspace: { rootPath: '/workspace', mainFilePath: path,
            files: [{ path, contents: `${setting}(font: "${family}", fallback: false)\n${sample}` }], resources: [] },
          query: { kind: 'compileToSvgPages' } })))
        const missing = compiler.take_missing_fonts()
        if (!missing.length) break
        for (const id of missing) {
          assert.ok(!loaded.has(id), `${family} re-requested an installed font`)
          const asset = manifest.fontAssets.find((asset) => asset.id === id)
          compiler.install_font(id, await readFile(new URL(asset.file, manifestUrl)))
          loaded.add(id)
        }
      }
      assert.equal(result.error, undefined, family)
      assert.ok(result.result.pages.length > 0, family)
      assert.ok(manifest.fontAssets.some((asset) => loaded.has(asset.id) &&
        asset.faces.some((face) => face.family === family)), `${family} must be used by real Typst font selection`)
    } finally { compiler.free() }
  }
})
