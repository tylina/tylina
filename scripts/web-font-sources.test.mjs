import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { basename, dirname, extname } from 'node:path'
import { webFontSources, loadFontSourceEntries } from './web-font-sources.mjs'

test('every currently pinned font and license remains owned by the catalog updater', async () => {
  const entries = JSON.parse(await readFile(new URL('../packages/wasm-runtime/resources/fonts.json', import.meta.url)))
  for (const entry of entries) {
    const source = webFontSources.find(source => entry.url.startsWith(`https://raw.githubusercontent.com/${source.repository}/${source.revision}/`))
    assert.ok(source, `No updater source for ${entry.file}`)
    const prefix = `https://raw.githubusercontent.com/${source.repository}/${source.revision}/`
    const path = decodeURIComponent(entry.url.slice(prefix.length))
    const selected = source.files ? Object.hasOwn(source.files, path) :
      Object.hasOwn(source.licenses, path) ||
      source.directories.includes(dirname(path)) && source.extensions.includes(extname(path))
    assert.ok(selected, `Updater would omit ${entry.file}`)
    assert.equal(source.files?.[path] ?? source.licenses?.[path] ?? basename(path), entry.file)
  }
})

test('Google fonts and their licenses use explicit requests without enumerating the repository', async () => {
  const source = webFontSources.find(source => source.repository === 'google/fonts')
  assert.ok(source)
  const requests = []
  const entries = await loadFontSourceEntries(source, async url => {
    requests.push(url)
    const path = decodeURIComponent(new URL(url).pathname.split('/contents/')[1])
    return { ok: true, json: async () => ({ path, type: 'file', size: 123, sha: 'pinned' }) }
  })
  assert.equal(requests.length, Object.keys(source.files).length)
  assert.ok(requests.every(url => !url.includes('/git/trees/')))
  assert.deepEqual(entries.map(entry => source.files[entry.path]), Object.values(source.files))
  for (const family of ['notosanssc', 'inter', 'firacode', 'stixtwotext', 'stixtwomath']) {
    assert.ok(entries.some(entry => entry.path === `ofl/${family}/OFL.txt`))
    assert.ok(entries.some(entry => dirname(entry.path) === `ofl/${family}` && extname(entry.path) === '.ttf'))
  }
})

test('a missing license rejects a catalog update even when fonts are present', async () => {
  const source = { repository: 'test/fonts', revision: 'pinned', directories: ['fonts'], extensions: ['.ttf'], licenses: { OFL: 'OFL' } }
  await assert.rejects(loadFontSourceEntries(source, async () => ({ ok: true,
    json: async () => ({ tree: [{ type: 'blob', path: 'fonts/test.ttf' }] }) })), /Missing font license/)
})
