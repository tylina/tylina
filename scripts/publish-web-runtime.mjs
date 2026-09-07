import { readFile, writeFile, mkdir, rename, access, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { digest } from './prepare-web-fonts.mjs'

/** Publish immutable bytes first, then atomically switch their single JS entrypoint. */
export async function publishWebRuntime(staging, destination) {
  const manifestBytes = await readFile(join(staging, 'runtime.json'))
  const manifest = JSON.parse(manifestBytes)
  const wasm = await readFile(join(staging, 'tylina_tinymist_bg.wasm'))
  if (digest(wasm) !== manifest.wasmSha256 || wasm.length !== manifest.wasmBytes) throw new Error('Cannot publish an inconsistent WASM runtime')
  const revision = digest(manifestBytes)
  const relative = `releases/${revision}`
  const directory = join(destination, relative)
  await mkdir(join(destination, 'releases'), { recursive: true })
  try { await access(directory); await rm(staging, { recursive: true }) }
  catch (error) { if (error.code !== 'ENOENT') throw error; await rename(staging, directory) }
  const url = (file) => `new URL(${JSON.stringify(`./${relative}/${file}`)}, import.meta.url).href`
  const module = `./${relative}/tylina_tinymist.js`
  const source = [
    `export { default } from ${JSON.stringify(module)};`, `export * from ${JSON.stringify(module)};`,
    `export const wasmUrl = ${url('tylina_tinymist_bg.wasm')};`,
    `export const manifestUrl = ${url('runtime.json')};`,
    `export const licenseUrls = [${manifest.licenses.map(url).join(',\n')}];`,
    `export const fontUrls = {${manifest.fontAssets.map((font) => `${JSON.stringify(font.id)}: ${url(font.file)}`).join(',\n')}};`
  ].join('\n') + '\n'
  const atomic = async (file, bytes) => {
    const temporary = join(destination, `.${file}.${randomUUID()}`)
    await writeFile(temporary, bytes)
    await rename(temporary, join(destination, file))
  }
  await atomic('runtime.json', manifestBytes)
  await atomic('asset-urls.d.ts', `export { default } from ${JSON.stringify(module)};\nexport * from ${JSON.stringify(module)};\nexport const wasmUrl: string;\nexport const manifestUrl: string;\nexport const licenseUrls: string[];\nexport const fontUrls: Record<string, string>;\n`)
  await atomic('asset-urls.js', source)
}
