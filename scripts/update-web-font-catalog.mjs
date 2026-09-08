import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { webFontSources, loadFontSourceEntries } from './web-font-sources.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const cache = join(root, 'target/web-fonts')
await mkdir(cache, { recursive: true })
const entries = []
for (const source of webFontSources) {
  const selected = await loadFontSourceEntries(source)
  let next = 0
  const collected = new Array(selected.length)
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < selected.length) {
      const index = next++, entry = selected[index]
      const file = source.files?.[entry.path] ?? source.licenses?.[entry.path] ?? basename(entry.path)
      const url = `https://raw.githubusercontent.com/${source.repository}/${source.revision}/` +
        entry.path.split('/').map(encodeURIComponent).join('/')
      const cached = join(cache, file)
      let bytes = await readFile(cached).catch(() => null)
      const matches = (bytes) => bytes?.length === entry.size &&
        createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') === entry.sha
      if (!matches(bytes)) {
        const download = await fetch(url, { signal: AbortSignal.timeout(120_000) })
        if (!download.ok) throw new Error(`Could not download ${file}: HTTP ${download.status}`)
        const chunks = [], reader = download.body.getReader()
        let length = 0
        try {
          for (;;) {
            const part = await reader.read()
            if (part.done) break
            length += part.value.length
            if (length > entry.size) throw new Error(`Oversized font: ${file}`)
            chunks.push(part.value)
          }
        } catch (error) { await reader.cancel(); throw error }
        finally { reader.releaseLock() }
        bytes = Buffer.concat(chunks)
        if (!matches(bytes)) throw new Error(`Font differs from its pinned Git blob: ${file}`)
        const temporary = `${cached}.${randomUUID()}.tmp`
        try { await writeFile(temporary, bytes); await rename(temporary, cached) }
        finally { await rm(temporary, { force: true }) }
      }
      collected[index] = { file, url, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
      process.stdout.write(`${file}: ${bytes.length} verified bytes\n`)
    }
  }))
  entries.push(...collected)
}
if (new Set(entries.map((entry) => entry.file)).size !== entries.length) throw new Error('Duplicate font asset filename')
await writeFile(join(root, 'packages/wasm-runtime/resources/fonts.json'), JSON.stringify(entries, null, 2) + '\n')
process.stdout.write(`Pinned ${entries.length} assets (${entries.reduce((sum, entry) => sum + entry.bytes, 0)} bytes).\n`)
