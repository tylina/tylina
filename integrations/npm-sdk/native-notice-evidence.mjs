// Version-specific notice evidence reviewed against locked crate archives and
// exact upstream Git trees. Builds never fetch notices or infer new licenses.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import registry from './native-notice-overrides/registry.json' with { type: 'json' }
import inherited from './native-notice-overrides/inherited.json' with { type: 'json' }

const evidenceRoot = fileURLToPath(new URL('./native-notice-overrides/', import.meta.url))
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const blobHash = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex')
const normalize = bytes => Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8')
const normalizedSha = bytes => sha256(normalize(bytes))
const portable = path => path.split(sep).join('/')
const registryRecord = pkg => registry.find(record =>
  pkg.name === record.name && pkg.version === record.version && pkg.license === record.license &&
  pkg.crateChecksum === record.crateChecksum && pkg.repository === record.repository &&
  pkg.origin === 'registry+https://github.com/rust-lang/crates.io-index')
const inheritedRecord = pkg => inherited.find(record => pkg.name === record.name && pkg.version === record.version &&
  pkg.license === record.license && (record.firstParty
    ? /^https:\/\/github\.com\/tylina\/tylina\/tree\/[0-9a-f]{40}\/crates\/tylina-tinymist$/.test(pkg.origin)
    : pkg.origin === record.origin))

function registrySummary(record) {
  const { status, revision, upstreamRepository, manifestPath, manifestMatch, upstreamManifestBlob, review } = record
  return { status, revision, ...(upstreamRepository ? { upstreamRepository, manifestPath, manifestMatch, upstreamManifestBlob } : {}),
    ...(review ? { review } : {}) }
}
function expectedNotice(record, notice) {
  return {
    sourcePath: notice.path,
    kind: record.status === 'confirmed-notice' ? 'upstream-notice' : 'upstream-evidence',
    upstream: `${record.upstreamRepository}/blob/${record.revision}/${notice.path}`,
    sha256: notice.sha256,
    file: `notices/${notice.sha256}.txt`
  }
}

export async function applyNativeNoticeEvidence(pkg, source, item, destination) {
  const record = registryRecord(item)
  if (record) {
    item.upstreamAudit = registrySummary(record)
    if (record.notices?.length) {
      const crate = dirname(pkg.manifest_path)
      const vcs = JSON.parse(await readFile(join(crate, '.cargo_vcs_info.json'), 'utf8'))
      assert.equal(vcs.git.sha1, record.revision, `Audited crate revision changed: ${item.name}`)
      assert.ok(!vcs.git.dirty, `Audited crate source is dirty: ${item.name}`)
      const original = await readFile(join(crate, 'Cargo.toml.orig'))
      assert.equal(blobHash(original), record.manifestBlob, `Audited crate manifest changed: ${item.name}`)
      assert.equal(blobHash(record.manifestMatch === 'crlf-normalized' ? normalize(original) : original),
        record.upstreamManifestBlob, `Audited upstream manifest mismatch: ${item.name}`)
      for (const notice of record.notices) {
        const bytes = await readFile(join(evidenceRoot, 'notices', notice.sha256 + '.txt'))
        assert.equal(sha256(bytes), notice.sha256)
        assert.equal(blobHash(bytes), notice.blob)
        const packaged = expectedNotice(record, notice)
        await writeFile(join(destination, packaged.file), bytes)
        item.notices.push(packaged)
      }
    }
  }

  const inheritance = inheritedRecord(item)
  if (inheritance && portable(relative(source.root, pkg.manifest_path)) === inheritance.manifestPath) {
    const manifestMatches = normalizedSha(await readFile(pkg.manifest_path)) === inheritance.manifestSha256 &&
      (!inheritance.workspaceManifestSha256 ||
       normalizedSha(await readFile(join(source.root, 'Cargo.toml'))) === inheritance.workspaceManifestSha256)
    const notice = item.notices.find(notice => notice.sourcePath === inheritance.noticePath && notice.kind === 'ancestor-notice')
    if (manifestMatches && notice && normalizedSha(await readFile(join(source.root, inheritance.noticePath))) === inheritance.noticeSha256Normalized) {
      // Record only a confirmed notice association. No legal conclusion about
      // other source files, assets, combined works, or distribution terms.
      item.inheritedEvidence = { ...inheritance, packagedNoticeSha256: notice.sha256 }
    }
  }
}

export async function verifyNativeNoticeEvidence(pkg, directory) {
  const record = registryRecord(pkg)
  if (record) {
    assert.deepEqual(pkg.upstreamAudit, registrySummary(record))
    for (const notice of record.notices ?? []) {
      const expected = expectedNotice(record, notice)
      const actual = pkg.notices.find(candidate => candidate.upstream === expected.upstream && candidate.kind === expected.kind)
      assert.deepEqual(actual, expected, `Audited upstream notice missing: ${pkg.name}@${pkg.version}`)
    }
  } else assert.equal(pkg.upstreamAudit, undefined, 'Unexpected registry notice evidence')

  if (pkg.inheritedEvidence) {
    const inheritance = inheritedRecord(pkg)
    assert.ok(inheritance, `Unexpected inherited notice evidence: ${pkg.name}@${pkg.version}`)
    const notice = pkg.notices.find(notice => notice.kind === 'ancestor-notice' &&
      notice.sourcePath === inheritance.noticePath && notice.sha256 === pkg.inheritedEvidence.packagedNoticeSha256)
    assert.ok(notice, `Reviewed inherited notice missing: ${pkg.name}@${pkg.version}`)
    assert.deepEqual(pkg.inheritedEvidence, { ...inheritance, packagedNoticeSha256: notice.sha256 })
    assert.equal(normalizedSha(await readFile(join(directory, 'licenses', notice.file))), inheritance.noticeSha256Normalized)
  }
}
