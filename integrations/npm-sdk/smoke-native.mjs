import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyNativeNoticeInventory } from './verify-native-notices.mjs'
const root = fileURLToPath(new URL('../../', import.meta.url))
const directory = join(root, `release/npm/native-${process.platform}-${process.arch}`)
const metadata = JSON.parse(readFileSync(join(directory, 'runtime/manifest.json'), 'utf8'))
assert.equal(metadata.platform, process.platform); assert.equal(metadata.arch, process.arch)
await verifyNativeNoticeInventory(directory)
const binary = (name) => join(directory, 'runtime', name + (process.platform === 'win32' ? '.exe' : ''))
const source = '#set page(width: 240pt, height: 180pt)\nNative package verification.'
const result = JSON.parse(execFileSync(binary('tylina-tinymist'), [], { encoding: 'utf8', timeout: 60_000,
  input: JSON.stringify({ workspace: { rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
    allowWorkspaceDisk: false, sourceRevision: 0, files: [{ path: '/workspace/main.typ', contents: source }], resources: [] },
    query: { kind: 'compileToIncrementalSvgFrame', full: true } }), maxBuffer: 16 * 1024 * 1024 }))
assert.ok(result.incrementalSvgFrame, JSON.stringify(result).slice(0, 500))
const lsp = execFileSync(binary('tinymist'), ['--version'], { encoding: 'utf8', timeout: 30_000 })
assert.ok(lsp.includes('tinymist'))
console.log(`Verified ${process.platform}-${process.arch}: actual Typst compilation and Tinymist startup`)
