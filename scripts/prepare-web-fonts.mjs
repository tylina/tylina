import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, copyFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function prepareWebFonts(repoRoot, outDir) {
  const sources = JSON.parse(await readFile(join(repoRoot, 'packages/wasm-runtime/resources/fonts.json'), 'utf8'))
  const cache = join(repoRoot, 'target/web-fonts')
  await mkdir(cache, { recursive: true })
  return Promise.all(sources.map(async (entry) => {
    const cached = join(cache, entry.file)
    let bytes = await readFile(cached).catch(() => null)
    if (!bytes || digest(bytes) !== entry.sha256) {
      const response = await fetch(entry.url, { signal: AbortSignal.timeout(60_000) })
      if (!response.ok) throw new Error(`Font download failed: ${entry.file} (HTTP ${response.status})`)
      bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length !== entry.bytes || digest(bytes) !== entry.sha256) {
        throw new Error(`Font download failed integrity validation: ${entry.file}`)
      }
      await writeFile(`${cached}.tmp`, bytes)
      await rename(`${cached}.tmp`, cached)
    }
    await copyFile(cached, join(outDir, 'fonts', entry.file))
    return entry.file
  }))
}

export function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}
