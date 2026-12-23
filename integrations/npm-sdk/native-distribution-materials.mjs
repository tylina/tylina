import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import records from './native-notice-overrides/distribution.json' with { type: 'json' }

const materials = new URL('./native-notice-overrides/distribution/', import.meta.url)
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const blob = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex')
const normalized = bytes => Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'))
const portable = name => name.split(sep).join('/')
const forPackage = pkg => records.find(record =>
  record.name === pkg.name && record.version === pkg.version && record.license === pkg.license &&
  decodeURIComponent(record.origin) === decodeURIComponent(pkg.origin) &&
  (record.checksum ?? null) === (pkg.crateChecksum ?? null))

function describe(path, kind, bytes) {
  const sha256 = sha(bytes)
  return { sourcePath: path, kind, sha256, file: 'notices/' + sha256 + '.txt' }
}
function manifestMatches(record, bytes) {
  return !record.manifestBlob || blob(bytes) === record.manifestBlob || blob(normalized(bytes)) === record.manifestBlob
}

// All supplement files and original declarations are distributed, not merely
// flagged resolved. The exact package must match a reviewed pinned record.
export async function addNativeDistributionMaterials(pkg, source, item, destination) {
  const record = forPackage(item)
  if (!record) return
  const manifest = record.checksum ? join(dirname(pkg.manifest_path), 'Cargo.toml.orig') : pkg.manifest_path
  const declaration = await readFile(manifest)
  assert.ok(manifestMatches(record, declaration), 'Original published manifest changed: ' + record.id)
  const entries = []
  async function add(path, kind, bytes) {
    assert.ok(bytes.length, 'Empty distribution material: ' + path)
    const notice = describe(path, kind, bytes)
    await writeFile(join(destination, notice.file), bytes)
    if (!item.notices.some(n => n.kind === notice.kind && n.sourcePath === notice.sourcePath)) item.notices.push(notice)
    entries.push(notice)
  }
  await add(portable(relative(source.root, manifest)), 'source-declaration', declaration)
  for (const file of record.extras) {
    const bytes = await readFile(join(dirname(pkg.manifest_path), file))
    if (record.name === 'fxhash') assert.match(bytes.toString('utf8'), /Copyright.*Rust Project Developers/i)
    await add(portable(relative(source.root, join(dirname(pkg.manifest_path), file))), 'source-attribution', bytes)
  }
  for (const file of record.texts) {
    await add('distribution/' + file, 'distribution-material', await readFile(new URL(file, materials)))
  }
  item.distributionEvidence = { record: record.id, materials: entries }
}

// A new package/version/origin, missing file, mismatched manifest or altered
// supplemental license text cannot gain the pinned disposition.
export async function verifyNativeDistributionMaterials(pkg, directory) {
  const record = forPackage(pkg)
  if (!record) {
    assert.equal(pkg.distributionEvidence, undefined, 'Unexpected native distribution evidence')
    return false
  }
  assert.equal(pkg.distributionEvidence?.record, record.id, 'Missing pinned native distribution evidence')
  const entries = pkg.distributionEvidence.materials
  assert.ok(Array.isArray(entries))
  assert.equal(entries.length, 1 + record.extras.length + record.texts.length)
  for (const notice of entries) {
    assert.ok(pkg.notices.some(candidate => JSON.stringify(candidate) === JSON.stringify(notice)))
    assert.match(notice.sha256, /^[0-9a-f]{64}$/)
    assert.equal(notice.file, 'notices/' + notice.sha256 + '.txt')
    const bytes = await readFile(join(directory, 'licenses', notice.file))
    assert.equal(sha(bytes), notice.sha256)
  }
  const declarations = entries.filter(entry => entry.kind === 'source-declaration')
  assert.equal(declarations.length, 1)
  assert.match(declarations[0].sourcePath, /(?:^|\/)Cargo\.toml(?:\.orig)?$/)
  const declaration = await readFile(join(directory, 'licenses', declarations[0].file))
  assert.ok(manifestMatches(record, declaration))
  for (const file of record.texts) {
    const bytes = await readFile(new URL(file, materials))
    const expected = describe('distribution/' + file, 'distribution-material', bytes)
    assert.ok(entries.some(candidate => JSON.stringify(candidate) === JSON.stringify(expected)), 'Supplement missing: ' + file)
  }
  for (const file of record.extras) {
    assert.ok(entries.some(entry => entry.kind === 'source-attribution' && (entry.sourcePath === file || entry.sourcePath.endsWith('/' + file))))
  }
  return record.ready
}
