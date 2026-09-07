import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publishWebRuntime } from '../../../../scripts/publish-web-runtime.mjs'
import { digest } from '../../../../scripts/prepare-web-fonts.mjs'

test('an incomplete runtime cannot replace the last coherent JS entrypoint', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-runtime-publication-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const destination = join(root, 'generated'), staging = join(root, 'staging')
  await mkdir(destination); await mkdir(staging)
  await writeFile(join(destination, 'asset-urls.js'), 'previous entrypoint')
  const wasm = Buffer.from('new runtime')
  await writeFile(join(staging, 'tylina_tinymist_bg.wasm'), wasm)
  const manifest = { wasmSha256: digest(Buffer.from('old runtime')), wasmBytes: wasm.length, licenses: [], fontAssets: [] }
  await writeFile(join(staging, 'runtime.json'), JSON.stringify(manifest))
  await assert.rejects(publishWebRuntime(staging, destination), /inconsistent/)
  assert.equal(await readFile(join(destination, 'asset-urls.js'), 'utf8'), 'previous entrypoint')
  manifest.wasmSha256 = digest(wasm)
  await writeFile(join(staging, 'runtime.json'), JSON.stringify(manifest))
  await publishWebRuntime(staging, destination)
  const entry = await readFile(join(destination, 'asset-urls.js'), 'utf8')
  assert.ok(entry.includes('releases/'))
  const current = JSON.parse(await readFile(join(destination, 'runtime.json')))
  assert.equal(current.wasmSha256, digest(wasm))
})
