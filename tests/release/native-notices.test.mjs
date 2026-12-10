import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readLockedPackages, reachableNativePackages, nativeReviewReasons } from '../../integrations/npm-sdk/native-notices.mjs'
import { verifyNativeNoticeInventory } from '../../integrations/npm-sdk/verify-native-notices.mjs'

test('native inventory keeps locked source identities and follows normal/build but not dev edges', () => {
  assert.deepEqual(readLockedPackages(`version = 4
[[package]]
name = "root"
version = "1.0.0"
dependencies = ["build"]
[[package]]
name = "build"
version = "1.0.0"
source = "registry+https://github.com/rust-lang/crates.io-index"
checksum = "${'5'.repeat(64)}"
`), [
    { name: 'root', version: '1.0.0', source: null, checksum: undefined },
    { name: 'build', version: '1.0.0', source: 'registry+https://github.com/rust-lang/crates.io-index', checksum: '5'.repeat(64) }
  ])
  const metadata = {
    packages: ['root', 'normal', 'build', 'dev', 'shared'].map(name => ({ id: name, name, source: name === 'root' ? null : 'registry' })),
    workspace_members: ['root'],
    resolve: { nodes: [
      { id: 'root', deps: [
        { pkg: 'normal', dep_kinds: [{ kind: null }] },
        { pkg: 'build', dep_kinds: [{ kind: 'build' }] },
        { pkg: 'dev', dep_kinds: [{ kind: 'dev' }] }
      ] },
      { id: 'normal', deps: [{ pkg: 'shared', dep_kinds: [{ kind: null }] }] },
      { id: 'build', deps: [{ pkg: 'shared', dep_kinds: [{ kind: 'build' }] }] },
      { id: 'dev', deps: [] }, { id: 'shared', deps: [] }
    ] }
  }
  assert.deepEqual(reachableNativePackages(metadata, 'root').map(pkg => pkg.name).sort(), ['build', 'normal', 'root', 'shared'])
})

test('native notice inventory verifies bytes and refuses release while source review is incomplete', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tylina-native-notices-'))
  try {
    await mkdir(join(directory, 'licenses/notices'), { recursive: true })
    const bytes = 'Packaged upstream license text'
    const digest = createHash('sha256').update(bytes).digest('hex')
    const notice = { sourcePath: 'LICENSE', kind: 'notice', sha256: digest, file: `notices/${digest}.txt` }
    await writeFile(join(directory, 'licenses', notice.file), bytes)
    const item = {
      name: 'example', version: '1.0.0', license: 'MIT',
      origin: 'registry+https://github.com/rust-lang/crates.io-index',
      sourceArchive: 'https://static.crates.io/crates/example/example-1.0.0.crate',
      crateChecksum: '9'.repeat(64), executables: ['tinymist', 'tylina-tinymist'], notices: [notice]
    }
    item.reviewReasons = nativeReviewReasons(item)
    const inventory = {
      schemaVersion: 1, target: 'synthetic-native-target', sourceTreesClean: true,
      sourceRevisions: { core: '1'.repeat(40), tinymist: '2'.repeat(40) },
      roots: ['tylina-tinymist', 'tinymist'].map(executable => ({ executable, lockSha256: '3'.repeat(64), resolvedCount: 1 })),
      packages: [item]
    }
    const store = () => writeFile(join(directory, 'licenses/dependencies.json'), JSON.stringify(inventory))
    await store()
    assert.equal((await verifyNativeNoticeInventory(directory, { release: true })).incomplete.length, 0)
    item.license = 'MPL-2.0'
    item.reviewReasons = nativeReviewReasons(item)
    await store()
    assert.equal((await verifyNativeNoticeInventory(directory)).incomplete.length, 1)
    await assert.rejects(verifyNativeNoticeInventory(directory, { release: true }), /review is incomplete/)
    assert.ok(nativeReviewReasons({ license: null, notices: [] }).length >= 2)
    assert.ok(nativeReviewReasons({ license: 'MIT', notices: [{ kind: 'ancestor-notice' }] }).includes('Only inherited notices found; confirm crate-specific terms'))
  } finally { await rm(directory, { recursive: true, force: true }) }
})
