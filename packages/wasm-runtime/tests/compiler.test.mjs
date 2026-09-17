import { manifestUrl } from '../generated/asset-urls.js'
import { wasmUrl } from '../generated/asset-urls.js'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import init, { WasmCompiler } from '../generated/asset-urls.js'

await init({ module_or_path: await readFile(new URL(wasmUrl)) })
const regularFont = await readFile(new URL('./fonts/LibertinusSerif-Regular.otf', manifestUrl))

function createCompiler(t) {
  const compiler = new WasmCompiler()
  compiler.add_font(regularFont)
  t.after(() => compiler.free())
  return compiler
}

function query(compiler, source, query, revision = 1, extra = {}) {
  const response = JSON.parse(compiler.request(JSON.stringify({
    id: revision,
    workspace: {
      rootPath: '/project', mainFilePath: '/project/main.typ', sourceRevision: revision,
      files: [{ path: '/project/main.typ', contents: source }], ...extra,
    },
    query,
  })))
  assert.equal(response.id, revision)
  if (response.error) throw new Error(response.error)
  return response.result
}

test('real WASM preserves rendered heading endpoints when selecting across structures', (t) => {
  for (const direction of ['left', 'right']) {
    const compiler = createCompiler(t)
    const source = 'Before\n\n== Heading text\n\n#quote[Quote text]\n'
    const offset = source.indexOf('Heading text') + (direction === 'right' ? 'Heading text'.length : 0)
    const anchor = direction === 'left' ? source.indexOf('Quote text') + 5 : 2
    const { target } = query(compiler, source, {
      kind: 'documentTargetForSourceOffset', filePath: '/project/main.typ', offset,
      context: { selectedStartOffset: anchor, selectedEndOffset: anchor,
        originStartOffset: anchor, originEndOffset: anchor, direction, intent: 'select' }
    })
    assert.equal(target.kind, 'text')
    assert.equal(target.range.start.offset, offset)
    assert.equal(target.range.end.offset, offset)
  }
})

test('real WASM maps show-transformed inline raw output to its body node', (t) => {
  const compiler = createCompiler(t)
  const source = `#show raw.where(block: false): it => { it.text }

= Other symbols
#align(
  center,
  table(
    columns: 2,
    [\`angle\`],
    [\`dot\`],
  ),
)
`
  const rawStart = source.indexOf('`angle`')
  const rawEnd = rawStart + '`angle`'.length
  const { boxes } = query(compiler, source, {
    kind: 'sourceRangeToRenderedSelectionBoxes',
    filePath: '/project/main.typ',
    startOffset: rawStart,
    endOffset: rawEnd,
  })
  const box = boxes.toSorted((left, right) =>
    right.width * right.height - left.width * left.height)[0]
  assert.ok(box)

  const { documentHitTarget } = query(compiler, source, {
    kind: 'documentTargetForHit',
    hit: {
      pageIndex: box.pageIndex,
      pagePoint: { x: box.x + box.width / 2, y: box.y - box.height / 2 },
    },
    mode: 'exact',
    allowedFilePaths: ['/project/main.typ'],
  })
  assert.ok(documentHitTarget)
  assert.equal(documentHitTarget.hitRange.filePath, '/project/main.typ')
  assert.equal(documentHitTarget.hitRange.start.offset, rawStart)
  assert.equal(documentHitTarget.hitRange.end.offset, rawEnd)
  assert.equal(documentHitTarget.target.kind, 'visibleStructure')
  assert.equal(documentHitTarget.target.range.start.offset, rawStart)
  assert.equal(documentHitTarget.target.range.end.offset, rawEnd)
})

test('real WASM compiles, maps a caret, updates incremental frames, and recovers from invalid source', (t) => {
  const compiler = createCompiler(t)
  const source = '= A document\n\nHello *world*.'
  const first = query(compiler, source, { kind: 'compileToIncrementalSvgFrame', full: true })
  assert.equal(first.incrementalSvgFrame.pageCount, 1)
  assert.equal(first.incrementalSvgFrame.frameKind, 'new')
  const target = query(compiler, source, {
    kind: 'documentTargetForSourceOffset', filePath: '/project/main.typ', offset: source.indexOf('Hello') + 2,
  })
  assert.equal(target.target.kind, 'text')
  assert.equal(target.target.range.filePath, '/project/main.typ')
  const edit = query(compiler, source, {
    kind: 'prepareSourceEdit', filePath: '/project/main.typ',
    startOffset: source.indexOf('world'), endOffset: source.indexOf('world') + 5,
    replacement: 'reader',
  })
  assert.deepEqual(edit.sourceEditPlan, { replacement: 'reader' })
  const changed = query(compiler, source + ' More.', { kind: 'compileToIncrementalSvgFrame', full: false }, 2)
  assert.equal(changed.incrementalSvgFrame.frameKind, 'diff-v1')
  assert.equal(changed.incrementalSvgFrame.sourceRevision, 2)
  const invalid = query(compiler, '#let x =', { kind: 'validateWorkspace' }, 3)
  assert.equal(invalid.workspaceValidation.valid, false)
  assert.ok(invalid.workspaceValidation.diagnostics.length > 0)
  const recovered = query(compiler, 'Recovered', { kind: 'compileToSvgPages' }, 4)
  assert.equal(recovered.pages.length, 1)
  assert.match(recovered.pages[0].svg, /<svg/u)
})

test('real WASM exposes the current editable presentation model contract', (t) => {
  const compiler = createCompiler(t)
  const source = [
    '#set page(width: 160mm, height: 90mm, fill: rgb("#f4f1e8"))',
    '#set text(font: "Libertinus Serif")',
    '= Editable slide',
    '',
    'Compiler-owned text and $x^2$.'
  ].join('\n')
  const { presentationExportModel: model } = query(compiler, source, {
    kind: 'compilePresentationModel'
  })

  assert.equal(model.pages.length, 1)
  assert.deepEqual(model.pages[0].background, {
    kind: 'solid',
    color: '#f4f1e8'
  })
  assert.ok(Array.isArray(model.pages[0].fallbackLayers))
  assert.ok(Array.isArray(model.pages[0].vectorGroups))
  assert.ok(model.pages[0].elements.some((element) =>
    element.kind === 'text' &&
    typeof element.rtl === 'boolean' &&
    (element.textBox === null || typeof element.textBox.reflow === 'boolean')
  ))
})

test('real WASM keeps a complex equation in one vector object', async (t) => {
  const compiler = createCompiler(t)
  for (const file of ['NewCM10-Regular.otf', 'NewCMMath-Regular.otf']) {
    compiler.add_font(await readFile(new URL(`./fonts/${file}`, manifestUrl)))
  }
  const source = [
    '#set page(width: 240pt, height: 135pt, margin: 12pt)',
    'Complexity: $O(log n)$ time.'
  ].join('\n')
  const { presentationExportModel: model } = query(compiler, source, {
    kind: 'compilePresentationModel'
  })
  const page = model.pages[0]
  const equationText = page.elements.filter((element) =>
    element.kind === 'text' && element.textBox?.paragraphId.startsWith('equation-'))

  assert.equal(equationText.length, 0)
  assert.equal(page.vectorGroups.length, 1)
  assert.ok(page.fallbackLayers.length > 0)
})

test('real WASM reads included source, data bytes, and image resources', (t) => {
  const compiler = createCompiler(t)
  const source = '#include "chapter.typ"\n#read("data.txt")\n#image("mark.svg")'
  const result = query(compiler, source, { kind: 'compileToSvgPages' }, 1, {
    files: [
      { path: '/project/main.typ', contents: source },
      { path: '/project/chapter.typ', contents: '= Chapter\n\nIncluded text' },
    ],
    resources: [
      { path: '/project/data.txt', contentsBase64: Buffer.from('Data file').toString('base64') },
      { path: '/project/mark.svg', contentsBase64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle cx="6" cy="6" r="5"/></svg>').toString('base64') },
    ],
  })
  assert.equal(result.pages.length, 1)
})

test('real WASM evaluates Typst against the compiled document and workspace', (t) => {
  const compiler = createCompiler(t)
  const source = '= First\n\n#pagebreak()\n\n= Second\n'
  const result = query(compiler, source, {
    kind: 'evaluateExpression',
    expression: '(headings: query(heading).map(it => it.body), data: read("data.txt"))'
  }, 1, {
    resources: [{
      path: '/project/data.txt',
      contentsBase64: Buffer.from('workspace data').toString('base64')
    }]
  })
  assert.deepEqual(result.documentEvaluation, {
    value: {
      headings: [
        { func: 'text', text: 'First' },
        { func: 'text', text: 'Second' }
      ],
      data: 'workspace data'
    }
  })
})

test('WASM discovers a computed package import and compiles after the host supplies its bytes', (t) => {
  const compiler = createCompiler(t)
  const source = '#let dep = "@preview/tylina-fixture:1.0.0"\n#import dep: message\n#message'
  assert.equal(query(compiler, source, { kind: 'validateWorkspace' }).workspaceValidation.valid, false)
  const missing = compiler.take_missing_packages()
  assert.deepEqual(missing, [{ spec: '@preview/tylina-fixture:1.0.0', namespace: 'preview', name: 'tylina-fixture', version: '1.0.0' }])
  compiler.install_package(missing[0].spec, [
    ['typst.toml', new TextEncoder().encode('[package]\nname = "tylina-fixture"\nversion = "1.0.0"\nentrypoint = "lib.typ"')],
    ['lib.typ', new TextEncoder().encode('#let message = [Loaded from a package]')],
  ])
  assert.equal(query(compiler, source, { kind: 'validateWorkspace' }).workspaceValidation.valid, true)
  assert.deepEqual(compiler.take_missing_packages(), [])
})

test('WASM requests only needed catalog fonts for generated Chinese, bold, and math content', async (t) => {
  const compiler = new WasmCompiler()
  t.after(() => compiler.free())
  const manifest = JSON.parse(await readFile(new URL(manifestUrl), 'utf8'))
  compiler.register_font_catalog(manifest.fontAssets.map(({ id, faces }) => ({ id, faces })))
  const source = '#let body = [中文验证，*粗体文字*，$x^2 + y^2 = z^2$]\n#body'
  const loaded = new Set()
  let pages
  for (let attempt = 0; attempt < 32; attempt++) {
    let failure
    try { pages = query(compiler, source, { kind: 'compileToSvgPages' }).pages }
    catch (error) { failure = error }
    const missing = compiler.take_missing_fonts()
    if (!missing.length) {
      if (failure) throw failure
      break
    }
    for (const id of missing) {
      assert.ok(!loaded.has(id), 'loaded font was requested again')
      const asset = manifest.fontAssets.find((asset) => asset.id === id)
      assert.ok(asset)
      compiler.install_font(id, await readFile(new URL(asset.file, manifestUrl)))
      loaded.add(id)
    }
  }
  assert.equal(pages.length, 1)
  assert.match(pages[0].svg, /<path/u)
  assert.ok(loaded.size < manifest.fontAssets.length)
  assert.ok(manifest.fontAssets.some((asset) => loaded.has(asset.id) && asset.faces.some((face) => ['Noto Sans CJK SC', 'Noto Sans SC'].includes(face.family))))
})

test('real Typst access discovers dynamic local dependencies without source inference', (t) => {
  const compiler = createCompiler(t)
  const source = '#let directory = "chapters"\n#include (directory + "/body.typ")'
  assert.throws(() => query(compiler, source, { kind: 'compileToSvgPages' }))
  assert.deepEqual(compiler.take_missing_files(), ['/project/chapters/body.typ'])
  assert.deepEqual(compiler.take_missing_files(), [])
  const result = query(compiler, source, { kind: 'compileToSvgPages' }, 2, {
    resources: [{ path: '/project/chapters/body.typ', contentsBase64: Buffer.from('Resolved dependency.').toString('base64') }]
  })
  assert.equal(result.pages.length, 1)
  assert.deepEqual(compiler.take_missing_files(), [])
})

test('experimental feature changes recompile the same source in one WASM session', (t) => {
  const compiler = createCompiler(t)
  const source = '#let html_api = html\n#let accessibility_api = pdf.header-cell\n= Feature gates'
  const validate = (experimentalFeatures) => query(compiler, source, { kind: 'validateWorkspace' }, 1,
    experimentalFeatures === undefined ? {} : { experimentalFeatures }).workspaceValidation.valid
  assert.equal(validate(), false)
  assert.equal(validate(['html']), false)
  assert.equal(validate(['a11y-extras']), false)
  assert.equal(validate(['html', 'a11y-extras']), true)
  const first = query(compiler, source, { kind: 'compileToIncrementalSvgFrame', full: true }, 1,
    { experimentalFeatures: ['html', 'a11y-extras'] })
  assert.equal(first.incrementalSvgFrame.pageCount, 1)
  assert.equal(validate([]), false)
  assert.equal(validate(['html', 'a11y-extras']), true)
  const recovered = query(compiler, source, { kind: 'compileToIncrementalSvgFrame', full: false }, 1,
    { experimentalFeatures: ['html', 'a11y-extras'] })
  assert.equal(recovered.incrementalSvgFrame.frameKind, 'new')
  assert.equal(recovered.incrementalSvgFrame.sourceRevision, 1)
})
