import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { nativeReviewReasons } from './native-notices.mjs'
import { verifyNativeNoticeEvidence } from './native-notice-evidence.mjs'

export async function verifyNativeNoticeInventory(directory, { release = false } = {}) {
  const inventory = JSON.parse(await readFile(join(directory, 'licenses/dependencies.json'), 'utf8'))
  assert.equal(inventory.schemaVersion, 1)
  assert.ok(inventory.target)
  for (const source of ['core', 'tinymist']) assert.match(inventory.sourceRevisions[source], /^[0-9a-f]{40}$/)
  assert.equal(typeof inventory.sourceTreesClean, 'boolean')
  assert.deepEqual(inventory.roots.map(root => root.executable).sort(), ['tinymist', 'tylina-tinymist'])
  assert.ok(inventory.packages.length > 0)
  const verified = new Set()
  const incomplete = []
  for (const pkg of inventory.packages) {
    assert.ok(pkg.name && pkg.version && pkg.origin)
    assert.ok(pkg.executables.length > 0 && pkg.executables.every(name => inventory.roots.some(root => root.executable === name)))
    if (pkg.origin.startsWith('registry+')) {
      assert.match(pkg.crateChecksum, /^[0-9a-f]{64}$/)
      assert.ok(pkg.sourceArchive.startsWith('https://static.crates.io/crates/'))
    }
    await verifyNativeNoticeEvidence(pkg, directory)
    assert.deepEqual(pkg.reviewReasons, nativeReviewReasons(pkg))
    if (pkg.reviewReasons.length) incomplete.push(pkg)
    for (const notice of pkg.notices) {
      assert.match(notice.sha256, /^[0-9a-f]{64}$/)
      assert.equal(notice.file, `notices/${notice.sha256}.txt`)
      assert.ok(notice.sourcePath && !notice.sourcePath.startsWith('/') && !notice.sourcePath.split('/').includes('..'))
      if (verified.has(notice.file)) continue
      const bytes = await readFile(join(directory, 'licenses', notice.file))
      assert.ok(bytes.length)
      assert.equal(createHash('sha256').update(bytes).digest('hex'), notice.sha256)
      verified.add(notice.file)
    }
  }
  for (const root of inventory.roots) {
    assert.match(root.lockSha256, /^[0-9a-f]{64}$/)
    assert.equal(root.resolvedCount, inventory.packages.filter(pkg => pkg.executables.includes(root.executable)).length)
  }
  console.log(`Verified native notice inventory: ${inventory.packages.length} packages, ${verified.size} distinct notice files, ${incomplete.length} require review.`)
  if (release && (!inventory.sourceTreesClean || incomplete.length)) {
    const summary = incomplete.map(pkg => `${pkg.name}@${pkg.version} (${pkg.license ?? 'unknown'}): ${pkg.reviewReasons.join('; ')}`)
    throw Error('Native release notice/source review is incomplete. Do not publish until reviewed:\n' + summary.join('\n'))
  }
  return { inventory, incomplete }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const directory = join(root, `release/npm/native-${process.platform}-${process.arch}`)
  await verifyNativeNoticeInventory(directory, { release: process.argv.includes('--release') })
}
