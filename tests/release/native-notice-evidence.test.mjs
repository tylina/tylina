import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { readFile, mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import registry from '../../integrations/npm-sdk/native-notice-overrides/registry.json' with { type: 'json' }
import inherited from '../../integrations/npm-sdk/native-notice-overrides/inherited.json' with { type: 'json' }
import { verifyNativeNoticeEvidence } from '../../integrations/npm-sdk/native-notice-evidence.mjs'
import { nativeReviewReasons } from '../../integrations/npm-sdk/native-notices.mjs'

const root = new URL('../../integrations/npm-sdk/native-notice-overrides/', import.meta.url)
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const blobHash = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex')

test('every audited registry notice preserves exact upstream bytes and version-specific provenance', async () => {
  const keys = new Set()
  for (const row of registry) {
    const key = row.name + '@' + row.version
    assert.ok(!keys.has(key)); keys.add(key)
    assert.match(row.crateChecksum, /^[0-9a-f]{64}$/)
    if (row.status === 'unresolved') {
      assert.ok(row.review)
      assert.equal(row.notices, undefined)
      continue
    }
    assert.match(row.revision, /^[0-9a-f]{40}$/)
    assert.match(row.upstreamManifestBlob, /^[0-9a-f]{40}$/)
    assert.equal(row.upstreamManifestBlob, row.manifestMatch === 'exact' ? row.manifestBlob : row.normalizedManifestBlob)
    assert.ok(row.notices.length > 0)
    for (const notice of row.notices) {
      const bytes = await readFile(new URL('notices/' + notice.sha256 + '.txt', root))
      assert.equal(sha256(bytes), notice.sha256)
      assert.equal(blobHash(bytes), notice.blob)
    }
  }
  const dapts = registry.find(row => row.name === 'dapts')
  assert.equal(dapts.status, 'ambiguous')
  assert.ok(dapts.review.includes('Apache-2.0'))
  for (const name of ['krilla', 'krilla-svg']) {
    const row = registry.find(row => row.name === name)
    assert.ok(row.notices.some(notice => notice.path.endsWith('NOTICE.md')))
    assert.match(row.review, /MPL/)
  }
  assert.ok(inherited.every(row => ['Apache-2.0', 'MIT'].includes(row.license)))
})

test('native review distinguishes nested asset notices, ambiguous upstream evidence and recovered notices', () => {
  assert.ok(nativeReviewReasons({ license: 'MIT', notices: [{ kind: 'nested-notice' }] }).length)
  assert.ok(nativeReviewReasons({ license: 'MIT', notices: [{ kind: 'upstream-evidence' }],
    upstreamAudit: { review: 'terms differ' } }).length)
  assert.deepEqual(nativeReviewReasons({ license: 'MIT', notices: [{ kind: 'upstream-notice' }] }), [])
  assert.ok(nativeReviewReasons({ license: 'MPL-2.0', notices: [{ kind: 'upstream-notice' }] }).length)
  assert.ok(nativeReviewReasons({ license: 'MIT', notices: [{ kind: 'upstream-notice' }],
    upstreamAudit: { review: 'MPL copied code' } }).length)
})

test('verified inherited first-party evidence matches the preserved notice', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tylina-inherited-notice-'))
  try {
    await mkdir(join(directory, 'licenses/notices'), { recursive: true })
    const record = inherited.find(row => row.firstParty)
    const bytes = await readFile(new URL('../../LICENSE', import.meta.url))
    const digest = sha256(bytes)
    const file = 'notices/' + digest + '.txt'
    await writeFile(join(directory, 'licenses', file), bytes)
    const notice = { kind: 'ancestor-notice', sourcePath: 'LICENSE', sha256: digest, file }
    const pkg = { name: record.name, version: record.version, license: record.license,
      origin: 'https://github.com/tylina/tylina/tree/' + '1'.repeat(40) + '/crates/tylina-tinymist',
      inheritedEvidence: { ...record, packagedNoticeSha256: digest }, notices: [notice] }
    await verifyNativeNoticeEvidence(pkg, directory)
    assert.deepEqual(nativeReviewReasons(pkg), [])
  } finally { await rm(directory, { recursive: true, force: true }) }
})
