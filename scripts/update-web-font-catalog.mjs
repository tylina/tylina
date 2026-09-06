import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Review the pinned source revision and its license before changing either entry.
const sources = [
  { repository: 'notofonts/noto-cjk', revision: 'f8d157532fbfaeda587e826d4cd5b21a49186f7c',
    directories: ['Sans/OTC', 'Serif/OTC'], extensions: ['.ttc'],
    licenses: { 'Sans/LICENSE': 'NotoSansCJK-LICENSE', 'Serif/LICENSE': 'NotoSerifCJK-LICENSE' } },
  { repository: 'IBM/plex', revision: 'bf260093582f04622aacc1e9f9ca604d7ccd0c42',
    directories: ['math', 'mono', 'sans', 'sans-condensed', 'sans-arabic', 'sans-devanagari', 'sans-hebrew',
      'sans-kr', 'sans-thai', 'sans-thai-looped', 'serif'].map((name) => `packages/plex-${name}/fonts/complete/otf`),
    extensions: ['.otf'], licenses: { 'LICENSE.txt': 'IBMPlex-LICENSE.txt' } }
]
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const cache = join(root, 'target/web-fonts')
await mkdir(cache, { recursive: true })
const entries = []
for (const source of sources) {
  const response = await fetch(`https://api.github.com/repos/${source.repository}/git/trees/${source.revision}?recursive=1`,
    { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`Could not inspect ${source.repository}: HTTP ${response.status}`)
  const tree = await response.json()
  if (tree.truncated) throw new Error(`Incomplete font tree: ${source.repository}`)
  const selected = tree.tree.filter((entry) => entry.type === 'blob' &&
    (Object.hasOwn(source.licenses, entry.path) ||
      source.directories.includes(dirname(entry.path)) && source.extensions.includes(extname(entry.path))))
  for (const directory of source.directories) {
    if (!selected.some((entry) => dirname(entry.path) === directory)) throw new Error(`No fonts in ${directory}`)
  }
  let next = 0
  const collected = new Array(selected.length)
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < selected.length) {
      const index = next++, entry = selected[index]
      const file = source.licenses[entry.path] ?? basename(entry.path)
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
