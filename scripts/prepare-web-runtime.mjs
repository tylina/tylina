import { copyFileSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import { tinymistSource } from './tinymist-source.mjs'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const { identity } = tinymistSource(repoRoot)
const outDir = join(repoRoot, 'packages/wasm-runtime/generated')
const result = spawnSync('wasm-pack', [
  'build', 'crates/tylina-tinymist', '--target', 'web', '--profile', 'wasm-release',
  '--no-pack', '--no-opt', '--out-dir', outDir,
  '--', '--locked', '--target-dir', join(repoRoot, 'target/web')
], { cwd: repoRoot, stdio: 'inherit', env: process.env })
if (result.status !== 0) process.exit(result.status ?? 1)

// Fonts stay separate from the WASM module so the host can fetch them on demand.
const metadata = JSON.parse(execFileSync('cargo', [
  'metadata', '--locked', '--format-version', '1'
], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }))
const assets = metadata.packages.find((entry) => entry.name === 'typst-assets')
if (!assets) throw new Error('The locked Typst font assets are missing')
const fontRoot = join(dirname(assets.manifest_path), 'files/fonts')
mkdirSync(join(outDir, 'fonts'), { recursive: true })
const fonts = readdirSync(fontRoot).filter((file) => ['.otf', '.ttf'].some((ext) => file.endsWith(ext)))
for (const file of fonts) copyFileSync(join(fontRoot, file), join(outDir, 'fonts', file))
for (const file of ['LICENSE', 'NOTICE']) {
  copyFileSync(join(dirname(assets.manifest_path), file), join(outDir, `typst-assets-${file}`))
}
writeFileSync(join(outDir, 'runtime.json'), JSON.stringify({
  tinymist: identity, typst: assets.version, fonts,
  wasmBytes: readFileSync(join(outDir, 'tylina_tinymist_bg.wasm')).byteLength
}, null, 2) + '\n')
