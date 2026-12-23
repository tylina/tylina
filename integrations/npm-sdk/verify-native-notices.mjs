import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { nativeReviewReasons } from './native-notices.mjs'
import { verifyNativeNoticeEvidence } from './native-notice-evidence.mjs'
import { verifyNativeDistributionMaterials } from './native-distribution-materials.mjs'

export async function verifyNativeNoticeInventory(directory, { release = false } = {}) {
  const inventory = JSON.parse(await readFile(join(directory, 'licenses/dependencies.json'), 'utf8'))
  assert.equal(inventory.schemaVersion, 1)
  assert.ok(inventory.target)
  for (const source of ['core', 'tinymist']) assert.match(inventory.sourceRevisions[source], /^[0-9a-f]{40}$/)
  assert.equal(typeof inventory.sourceTreesClean, 'boolean')
  assert.deepEqual(inventory.roots.map(root => root.executable).sort(), ['tinymist', 'tylina-tinymist'])
  assert.ok(inventory.packages.length > 0)
  if (inventory.sourceProvision) {
    const manifestBytes = await readFile(join(directory, 'licenses/source-manifest.json'))
    const deliveryBytes = await readFile(join(directory, 'licenses/source-delivery.json'))
    const hash = bytes => createHash('sha256').update(bytes).digest('hex')
    assert.equal(hash(manifestBytes), inventory.sourceProvision.manifestSha256)
    assert.equal(hash(deliveryBytes), inventory.sourceProvision.deliverySha256)
    const source = JSON.parse(manifestBytes)
    const delivery = JSON.parse(deliveryBytes)
    assert.equal(source.schema, 1)
    assert.equal(delivery.schema, 1)
    for (const [name, root, revision] of [['tylina', 'tylina-tinymist', 'core'], ['tinymist', 'tinymist', 'tinymist']]) {
      assert.equal(source.workspaces[name].revision, inventory.sourceRevisions[revision])
      assert.equal(source.workspaces[name].lock_sha256, inventory.roots.find(item => item.executable === root).lockSha256)
      assert.ok(Number.isInteger(source.workspaces[name].packages) && source.workspaces[name].packages > 0)
      assert.ok(Number.isInteger(source.workspaces[name].files_checked) && source.workspaces[name].files_checked > 0)
    }
    assert.match(delivery.tag, /^v\d+\.\d+\.\d+(?:-alpha\.\d+)?$/)
    assert.equal(delivery.archive, `Tylina-${delivery.tag}-native-source.tar.zst`)
    assert.match(delivery.sha256, /^[0-9a-f]{64}$/)
    assert.ok(Number.isInteger(delivery.size) && delivery.size > 0 && delivery.size < 2000000000)
    assert.equal(typeof delivery.publish, 'boolean')
    assert.equal(delivery.publish, inventory.sourceProvision.publish)
    assert.match(delivery.runUrl, /^https:\/\/github\.com\/tylina\/tylina\/actions\/runs\/\d+$/)
    assert.equal(delivery.runUrl, inventory.sourceProvision.runUrl)
    const preview = source.preview
    assert.equal(preview.html_sha256, 'f93f3fdd222375ad6bff70a4b349cdb866bbb58282994e6df138994057d7db6a')
    assert.equal(preview.wasm_sha256, 'b6947e0293db377ada7b8e74f8ac756552a248c8d86c85927df1eff58ecd3f62')
    assert.equal(preview.localization_sha256, '4d6b1e52fe099d9a9c3aee5a7da26999cdeb0035608132a70180fd1076e6ce12')
    for (const [name, revision] of Object.entries({
      'tinymist-preview': '8232e3e8c7261b40181e497ad09ba4b52d0108e6',
      'typst-ts': 'e1974e566ba63dcf8ecdd6730cff25de26c7dbd2',
      idb: '30f75f901366147ed43520ecc58d1fdc3d25cbe2',
      rxjs: 'e5351d02e225e275ac0e497c7b66eaa5f0c88791',
      tslib: 'd72d6f70b36286bc3f94a3dda1e64dcb568b1370'
    })) {
      assert.equal(preview.snapshots[name].revision, revision)
      assert.match(preview.snapshots[name].sha256, /^[0-9a-f]{64}$/)
    }
    assert.ok(preview.snapshots['typst-ts'].vendor.packages > 0 && preview.snapshots['typst-ts'].vendor.files_checked > 0)
    const previewIndex = await readFile(join(directory, 'licenses/preview-notices/dependencies.json'))
    assert.equal(hash(previewIndex), preview.notices.sha256)
    const previewPackages = JSON.parse(previewIndex).packages
    assert.equal(previewPackages.length, preview.notices.packages)
    assert.ok(previewPackages.length > 0)
    const previewChecked = new Set()
    for (const pkg of previewPackages) for (const notice of pkg.notices) {
      assert.match(notice.sha256, /^[0-9a-f]{64}$/)
      assert.equal(notice.file, `notices/${notice.sha256}.txt`)
      if (previewChecked.has(notice.file)) continue
      const bytes = await readFile(join(directory, 'licenses/preview-notices', notice.file))
      assert.equal(hash(bytes), notice.sha256)
      previewChecked.add(notice.file)
    }
    if (delivery.publish) {
      const readme = await readFile(join(directory, 'licenses/README.md'), 'utf8')
      assert.ok(readme.includes(`https://github.com/tylina/tylina/releases/download/${delivery.tag}/${delivery.archive}`),
        'Native source offer missing from the installed notices')
    } else {
      const readme = await readFile(join(directory, 'licenses/README.md'), 'utf8')
      assert.ok(readme.includes(delivery.runUrl) && readme.includes('rehearsal'), 'Matching rehearsal source artifact not identified')
    }
  }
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
    const supplied = await verifyNativeDistributionMaterials(pkg, directory)
    if (pkg.reviewReasons.length && !(supplied && inventory.sourceProvision)) incomplete.push(pkg)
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
