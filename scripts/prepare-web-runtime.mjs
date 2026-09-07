import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import { tinymistSource } from './tinymist-source.mjs'
import { publishWebRuntime } from './publish-web-runtime.mjs'
import { prepareWebFonts, digest } from './prepare-web-fonts.mjs'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const { identity } = tinymistSource(repoRoot)
mkdirSync(join(repoRoot, 'target'), { recursive: true })
const outDir = mkdtempSync(join(repoRoot, 'target/web-runtime-'))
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
const isFont = (file) => ['.otf', '.ttf', '.ttc'].includes(extname(file).toLowerCase())
const fonts = readdirSync(fontRoot).filter(isFont)
for (const file of fonts) copyFileSync(join(fontRoot, file), join(outDir, 'fonts', file))
for (const file of ['LICENSE', 'NOTICE']) {
  copyFileSync(join(dirname(assets.manifest_path), file), join(outDir, `typst-assets-${file}`))
}
const additionalFonts = await prepareWebFonts(repoRoot, outDir)
fonts.push(...additionalFonts.filter(isFont))
const licenses = ['typst-assets-LICENSE', 'typst-assets-NOTICE',
  ...additionalFonts.filter((file) => !isFont(file)).map((file) => `fonts/${file}`)]
const wasm = readFileSync(join(outDir, 'tylina_tinymist_bg.wasm'))
const { default: init, inspect_font } = await import(pathToFileURL(join(outDir, 'tylina_tinymist.js')).href)
await init({ module_or_path: wasm })
const fontAssets = fonts.map((file) => {
  const bytes = readFileSync(join(outDir, 'fonts', file))
  const sha256 = digest(bytes)
  return { id: sha256, file: `fonts/${file}`, sha256, bytes: bytes.length, faces: inspect_font(bytes) }
})
writeFileSync(join(outDir, 'runtime.json'), JSON.stringify({
  schemaVersion: 1, tinymist: identity, typst: assets.version, fonts, fontAssets, licenses,
  wasmBytes: wasm.byteLength, wasmSha256: digest(wasm)
}) + '\n')
await publishWebRuntime(outDir, join(repoRoot, 'packages/wasm-runtime/generated'))
