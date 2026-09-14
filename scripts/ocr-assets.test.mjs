import assert from 'node:assert/strict'
import test from 'node:test'

import { bundledOcrAssets } from './build/ocr-assets.mjs'

test('the shared OCR bundle owns every pinned runtime, language model, and license', async () => {
  const emitted = new Map()
  const plugin = bundledOcrAssets()
  await plugin.generateBundle.call({
    emitFile(asset) {
      emitted.set(asset.fileName, Buffer.from(asset.source))
    }
  })

  assert.deepEqual(
    [...emitted.keys()].sort(),
    [
      'ocr/tesseract/core/tesseract-core-lstm.wasm.js',
      'ocr/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js',
      'ocr/tesseract/core/tesseract-core-simd-lstm.wasm.js',
      'ocr/tesseract/lang/chi_sim.traineddata.gz',
      'ocr/tesseract/lang/chi_tra.traineddata.gz',
      'ocr/tesseract/lang/eng.traineddata.gz',
      'ocr/tesseract/lang/jpn.traineddata.gz',
      'ocr/tesseract/licenses/tesseract-language-data-LICENSE.txt',
      'ocr/tesseract/licenses/tesseract-node-bmp-js-LICENSE',
      'ocr/tesseract/licenses/tesseract-node-is-url-LICENSE-MIT',
      'ocr/tesseract/licenses/tesseract-node-node-fetch-LICENSE.md',
      'ocr/tesseract/licenses/tesseract-node-regenerator-runtime-LICENSE',
      'ocr/tesseract/licenses/tesseract-node-tr46-package.json',
      'ocr/tesseract/licenses/tesseract-node-wasm-feature-detect-LICENSE',
      'ocr/tesseract/licenses/tesseract-node-webidl-conversions-LICENSE.md',
      'ocr/tesseract/licenses/tesseract-node-whatwg-url-LICENSE.txt',
      'ocr/tesseract/licenses/tesseract.js-LICENSE.md',
      'ocr/tesseract/licenses/tesseract.js-core-LICENSE.txt',
      'ocr/tesseract/node/main.cjs',
      'ocr/tesseract/node/tesseract-core-lstm.wasm',
      'ocr/tesseract/node/tesseract-core-relaxedsimd-lstm.wasm',
      'ocr/tesseract/node/tesseract-core-relaxedsimd.wasm',
      'ocr/tesseract/node/tesseract-core-simd-lstm.wasm',
      'ocr/tesseract/node/tesseract-core-simd.wasm',
      'ocr/tesseract/node/tesseract-core.wasm',
      'ocr/tesseract/node/worker.cjs',
      'ocr/tesseract/worker.min.js'
    ]
  )
  for (const language of ['eng', 'chi_sim', 'chi_tra', 'jpn']) {
    const model = emitted.get(`ocr/tesseract/lang/${language}.traineddata.gz`)
    assert.ok(model.length > 1_000_000)
    assert.deepEqual([...model.subarray(0, 2)], [0x1f, 0x8b])
  }
  assert.match(emitted.get('ocr/tesseract/worker.min.js').toString(), /Tesseract/u)
  assert.ok(emitted.get('ocr/tesseract/node/main.cjs').length > 100_000)
  assert.ok(emitted.get('ocr/tesseract/node/worker.cjs').length > 500_000)
  assert.match(
    emitted.get('ocr/tesseract/licenses/tesseract-language-data-LICENSE.txt').toString(),
    /Permission is hereby granted/u
  )
  assert.match(
    emitted.get('ocr/tesseract/licenses/tesseract-node-tr46-package.json').toString(),
    /"license": "MIT"/u
  )
})
