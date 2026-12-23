import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readLockedElectronVersion, officialElectronReference, verifyElectronLocales, verifyOfficialArchive } from '../../scripts/verify-electron-locales.mjs'

test('locale audit rejects empty, missing, or changed packs and accepts exact full data', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-electron-locale-audit-'))
  try {
    const source = join(root, 'source'), packaged = join(root, 'packaged')
    await mkdir(source); await mkdir(packaged)
    const names = ['en-US.pak', 'en-GB.pak', 'zh-CN.pak', 'zh-TW.pak', 'ja.pak']
    for (const name of names) await writeFile(join(source, name), name)
    await assert.rejects(verifyElectronLocales(source, packaged), /locale packs differ/)
    for (const name of names.slice(0, -1)) await writeFile(join(packaged, name), name)
    await assert.rejects(verifyElectronLocales(source, packaged), /locale packs differ/)
    await writeFile(join(packaged, names.at(-1)), 'changed')
    await assert.rejects(verifyElectronLocales(source, packaged), /contents differ/)
    await writeFile(join(packaged, names.at(-1)), names.at(-1))
    assert.equal(await verifyElectronLocales(source, packaged), names.length)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('official reference archive version follows the exact desktop lockfile', async () => {
  const lock = await readFile(new URL('../../pnpm-lock.yaml', import.meta.url), 'utf8')
  assert.equal(readLockedElectronVersion(lock), officialElectronReference.version)
  for (const arch of ['x64', 'arm64']) {
    const entry = officialElectronReference.windows[arch]
    assert.match(entry.sha256, /^[a-f0-9]{64}$/)
    assert.ok(entry.bytes > 0)
  }
  assert.throws(() => readLockedElectronVersion('  apps/web:\n    devDependencies:\n      electron:\n        specifier: ^43.0.0\n        version: 43.0.0\n'), /Missing desktop importer/)
})

test('reference archive verification rejects size and digest changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-electron-archive-audit-'))
  try {
    const file = join(root, 'fixture.zip')
    const bytes = Buffer.from('synthetic archive')
    const reference = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
    await writeFile(file, bytes)
    await verifyOfficialArchive(file, reference)
    await assert.rejects(verifyOfficialArchive(file, { ...reference, bytes: bytes.length + 1 }), /size mismatch/)
    await assert.rejects(verifyOfficialArchive(file, { ...reference, sha256: '0'.repeat(64) }), /SHA-256 mismatch/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
