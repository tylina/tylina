import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))

test('the compiled Node SDK excludes the browser-only SVG rasterizer', { timeout: 30_000 }, () => {
  execFileSync(process.execPath, [join(root, 'integrations/npm-sdk/build.mjs'), '--sdk-only'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024
  })
  const output = join(root, 'release/npm/sdk/dist')
  const files = readdirSync(output)
  assert.equal(files.some((name) => name.endsWith('.wasm')), false)
  const source = files
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(join(output, name), 'utf8'))
    .join('\n')
  assert.doesNotMatch(source, /residual-svg-rasterizer-browser|resvg-wasm|index_bg\.wasm/u)
})
