import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, copyFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

export async function prepareWebFonts(repoRoot, outDir) {
  const sources = JSON.parse(await readFile(join(repoRoot, 'packages/wasm-runtime/resources/fonts.json'), 'utf8'))
  const cache = join(repoRoot, 'target/web-fonts')
  await mkdir(cache, { recursive: true })
  const files = new Array(sources.length)
  let next = 0
  // Large collections must not all occupy download buffers at the same time.
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < sources.length) {
      const index = next++
      files[index] = await prepareFont(sources[index], cache, outDir)
    }
  }))
  return files
}

async function prepareFont(entry, cache, outDir) {
  const cached = join(cache, entry.file)
  let bytes = await readFile(cached).catch(() => null)
  if (!bytes || bytes.length !== entry.bytes || digest(bytes) !== entry.sha256) {
    const response = await fetch(entry.url, { signal: AbortSignal.timeout(120_000) })
    if (!response.ok) throw new Error(`Font download failed: ${entry.file} (HTTP ${response.status})`)
    const reader = response.body.getReader()
    const chunks = []
    let length = 0
    try {
      for (;;) {
        const part = await reader.read()
        if (part.done) break
        length += part.value.length
        if (length > entry.bytes) throw new Error(`Font exceeds its pinned size: ${entry.file}`)
        chunks.push(part.value)
      }
    } catch (error) { await reader.cancel(); throw error }
    finally { reader.releaseLock() }
    bytes = Buffer.concat(chunks)
    if (bytes.length !== entry.bytes || digest(bytes) !== entry.sha256) {
      throw new Error(`Font download failed integrity validation: ${entry.file}`)
    }
    const temporary = `${cached}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, bytes)
      await rename(temporary, cached)
    } finally { await rm(temporary, { force: true }) }
  }
  await copyFile(cached, join(outDir, 'fonts', entry.file))
  return entry.file
}

export function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}
