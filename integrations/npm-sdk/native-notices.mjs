// Conservative, target-filtered Cargo dependency inventory for both native
// executables. It is not a claim of an exact linked-object list or legal advice.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile, lstat, realpath, cp } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { applyNativeNoticeEvidence } from './native-notice-evidence.mjs'
import { addNativeDistributionMaterials } from './native-distribution-materials.mjs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const within = (root, path) => {
  const rel = relative(root, path)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
}
const portable = path => path.split(sep).join('/')
// Cargo.lock URL-encodes Git refs; cargo metadata may render the same ref
// unescaped. Compare decoded source identities without dropping the commit.
const canonicalSource = value => value?.startsWith('git+') ? decodeURIComponent(value) : value
const noticeName = name => /^(license|licence|copying|notice|copyright|unlicense)/i.test(name)
const noticeFile = name => noticeName(name) && !/\.(?:rs|c|cc|cpp|h|java|js|ts|py|sh|toml|json|lock)$/i.test(name)
const readmeLicense = /^(?:#{1,6}\s*)?(?:licen[cs](?:e|ing)|copyright)\b/im

export function readLockedPackages(text) {
  return text.split(/^\[\[package\]\]\s*$/m).slice(1).map(block => {
    const field = name => {
      const value = block.match(new RegExp('^' + name + '\\s*=\\s*("(?:[^"\\\\]|\\\\.)*")', 'm'))?.[1]
      return value === undefined ? undefined : JSON.parse(value)
    }
    return { name: field('name'), version: field('version'), source: field('source') ?? null, checksum: field('checksum') }
  })
}

export function reachableNativePackages(metadata, rootName) {
  const packages = new Map(metadata.packages.map(pkg => [pkg.id, pkg]))
  const nodes = new Map(metadata.resolve.nodes.map(node => [node.id, node]))
  const roots = metadata.packages.filter(pkg => pkg.name === rootName && pkg.source === null && metadata.workspace_members.includes(pkg.id))
  if (roots.length !== 1) throw Error(`Expected one workspace root for ${rootName}`)
  const pending = [roots[0].id], visited = new Set()
  while (pending.length) {
    const id = pending.pop()
    if (visited.has(id)) continue
    const node = nodes.get(id)
    if (!node || !packages.has(id)) throw Error(`Incomplete Cargo dependency graph for ${rootName}`)
    visited.add(id)
    for (const dep of node.deps) if (dep.dep_kinds.some(kind => kind.kind === null || kind.kind === 'build')) pending.push(dep.pkg)
  }
  return [...visited].map(id => packages.get(id))
}

function git(root, ...args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
}

function sourceLocation(pkg, repoRoot, sourceRevisions) {
  const crate = dirname(pkg.manifest_path)
  if (pkg.source === 'registry+https://github.com/rust-lang/crates.io-index') {
    // The source archive has an immutable content checksum in Cargo.lock.
    return { root: crate, origin: pkg.source, archive: `https://static.crates.io/crates/${pkg.name}/${pkg.name}-${pkg.version}.crate` }
  }
  if (pkg.source?.startsWith('git+')) {
    const root = git(crate, 'rev-parse', '--show-toplevel')
    const revision = pkg.source.split('#').at(-1)
    if (git(root, 'rev-parse', 'HEAD') !== revision) throw Error(`Git source revision drift: ${pkg.name}`)
    return { root, origin: pkg.source }
  }
  if (pkg.source !== null) throw Error(`Unsupported Cargo source type for ${pkg.name}`)
  const tinymist = join(repoRoot, 'vendor/tinymist')
  const inVendor = within(tinymist, crate)
  const root = inVendor ? tinymist : repoRoot
  if (!within(root, crate)) throw Error(`Unexpected external path dependency: ${pkg.name}`)
  const rel = portable(relative(root, crate))
  const project = inVendor ? 'https://github.com/OrangeX4/tinymist' : 'https://github.com/tylina/tylina'
  const revision = inVendor ? sourceRevisions.tinymist : sourceRevisions.core
  return { root, origin: `${project}/tree/${revision}/${rel}` }
}

async function crateNotices(pkg, source) {
  const crate = dirname(pkg.manifest_path)
  const found = new Map()
  function add(file, kind) {
    const path = resolve(file)
    if (!within(source.root, path)) throw Error(`Notice outside locked source root: ${pkg.name}`)
    found.set(path, kind)
  }
  // Include nested notice files from the crate itself; do not traverse symlinks.
  async function scan(directory, deep, noticeDirectory = false, ancestor = false) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name)
      if (entry.isFile() && (noticeDirectory || noticeFile(entry.name))) add(file, ancestor ? 'ancestor-notice' : directory === crate || noticeDirectory ? 'notice' : 'nested-notice')
      else if (deep && entry.isDirectory() && !['.git', 'target', 'node_modules'].includes(entry.name))
        await scan(file, true, noticeDirectory || (directory === crate && noticeName(entry.name)), ancestor)
      else if (!deep && entry.isDirectory() && noticeName(entry.name)) {
        // Ancestor notices may live in a LICENSES directory.
        await scan(file, true, true, true)
      }
    }
  }
  await scan(crate, true)
  // Workspace and git crates may inherit the repository license. Keep actual
  // ancestor notices and their source-relative paths; no generic substitution.
  for (let parent = dirname(crate); within(source.root, parent); parent = dirname(parent)) {
    await scan(parent, false, false, true)
    if (parent === source.root) break
  }
  if (pkg.license_file) {
    const file = resolve(crate, pkg.license_file)
    if (!within(source.root, file)) throw Error(`Declared license_file outside source root: ${pkg.name}`)
    if (!(await lstat(file)).isFile() || !within(await realpath(source.root), await realpath(file)))
      throw Error(`Declared license_file missing or outside locked source: ${pkg.name}`)
    add(file, 'declared-license')
  }
  if (!found.size) {
    // A README can be useful evidence even when it contains only a license
    // pointer. Do not treat that as a complete notice; mark for review.
    for (const entry of await readdir(crate, { withFileTypes: true })) {
      if (entry.isFile() && /^readme/i.test(entry.name)) {
        const file = join(crate, entry.name)
        if (readmeLicense.test(await readFile(file, 'utf8'))) add(file, 'readme-evidence')
      }
    }
  }
  return [...found].sort(([a], [b]) => a.localeCompare(b))
}

export function nativeReviewReasons(pkg) {
  const reasons = []
  if (!pkg.license) reasons.push('Cargo license metadata absent; review source terms')
  if (!pkg.notices.some(notice => ['notice', 'declared-license', 'ancestor-notice', 'upstream-notice'].includes(notice.kind))) reasons.push('No standalone source notice found; review upstream notice')
  if (pkg.notices.some(notice => notice.kind === 'ancestor-notice') &&
      !pkg.inheritedEvidence && !pkg.notices.some(notice => ['notice', 'declared-license', 'upstream-notice'].includes(notice.kind)))
    reasons.push('Only inherited notices found; confirm crate-specific terms')
  if (pkg.upstreamAudit?.review) reasons.push('Upstream review: ' + pkg.upstreamAudit.review)
  if (/\b(?:MPL|LGPL|AGPL|GPL|EUPL)[-\d]/i.test(pkg.license ?? ''))
    reasons.push('Review applicable source and combined-work distribution obligations')
  return reasons
}

export async function buildNativeNoticeInventory(repoRoot, destination) {
  const target = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/^host:\s*(\S+)$/m)?.[1]
  if (!target) throw Error('Cannot identify the native Cargo host target')
  const tinymistRoot = join(repoRoot, 'vendor/tinymist')
  const sourceRevisions = { core: git(repoRoot, 'rev-parse', 'HEAD'), tinymist: git(tinymistRoot, 'rev-parse', 'HEAD') }
  const clean = root => !git(root, 'status', '--porcelain', '--untracked-files=normal', '--', 'Cargo.toml', 'Cargo.lock', 'crates')
  const sourceTreesClean = clean(repoRoot) && clean(tinymistRoot)
  const roots = [
    { executable: 'tylina-tinymist', name: 'tylina-tinymist', manifest: 'Cargo.toml', lockfile: 'Cargo.lock' },
    { executable: 'tinymist', name: 'tinymist-cli', manifest: 'vendor/tinymist/Cargo.toml', lockfile: 'vendor/tinymist/Cargo.lock' }
  ]
  const packages = new Map()
  await mkdir(join(destination, 'notices'), { recursive: true })
  for (const root of roots) {
    const lockRoot = root.executable === 'tinymist' ? tinymistRoot : repoRoot
    const lock = execFileSync('git', ['-C', lockRoot, 'show', 'HEAD:Cargo.lock'])
    const working = await readFile(join(repoRoot, root.lockfile))
    const normalized = bytes => bytes.toString('utf8').replace(/\r\n/g, '\n')
    if (normalized(working) !== normalized(lock)) throw Error(`Working Cargo.lock differs from pinned committed lock: ${root.lockfile}`)
    root.lockSha256 = hash(lock)
    const entries = readLockedPackages(lock.toString('utf8'))
    const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--format-version', '1',
      '--filter-platform', target, '--manifest-path', join(repoRoot, root.manifest)], {
      cwd: repoRoot, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024
    }))
    const reachable = reachableNativePackages(metadata, root.name)
    root.resolvedCount = reachable.length
    for (const pkg of reachable) {
      const entry = entries.find(item => item.name === pkg.name && item.version === pkg.version && canonicalSource(item.source) === canonicalSource(pkg.source))
      if (!entry) throw Error(`Cargo package missing from locked source: ${pkg.name}@${pkg.version}`)
      const source = sourceLocation(pkg, repoRoot, sourceRevisions)
      if (pkg.source?.startsWith('git+')) source.origin = entry.source
      if (pkg.source?.startsWith('registry+') && !/^[0-9a-f]{64}$/.test(entry.checksum ?? ''))
        throw Error(`Missing registry checksum for ${pkg.name}@${pkg.version}`)
      const key = JSON.stringify([pkg.name, pkg.version, source.origin])
      let item = packages.get(key)
      if (!item) {
        const notices = []
        for (const [file, kind] of await crateNotices(pkg, source)) {
          const bytes = await readFile(file)
          if (!bytes.length) continue
          const digest = hash(bytes)
          const packaged = `notices/${digest}.txt`
          await writeFile(join(destination, packaged), bytes)
          notices.push({ sourcePath: portable(relative(source.root, file)), kind, sha256: digest, file: packaged })
        }
        item = {
          name: pkg.name, version: pkg.version, license: pkg.license ?? null, origin: source.origin,
          ...(entry.checksum ? { crateChecksum: entry.checksum } : {}),
          ...(source.archive ? { sourceArchive: source.archive } : {}),
          ...(pkg.repository ? { repository: pkg.repository } : {}),
          executables: [], notices
        }
        await applyNativeNoticeEvidence(pkg, source, item, destination)
        await addNativeDistributionMaterials(pkg, source, item, destination)
        item.reviewReasons = nativeReviewReasons(item)
        packages.set(key, item)
      } else if ((entry.checksum ?? null) !== (item.crateChecksum ?? null)) {
        throw Error(`Locked source checksum differs between native roots: ${pkg.name}`)
      }
      item.executables.push(root.executable)
    }
  }
  const records = [...packages.values()].sort((a, b) =>
    a.name.localeCompare(b.name) || a.version.localeCompare(b.version) || a.origin.localeCompare(b.origin))
  const inventory = {
    schemaVersion: 1,
    scope: 'Conservative target-filtered Cargo metadata graph, normal and build dependencies; not an exact linked-object or asset inventory',
    target, sourceRevisions, sourceTreesClean, roots, packages: records
  }
  // The source-delivery metadata is produced by the same release workflow's
  // complete, verified source job before the native build starts.
  const sourceManifest = process.env.TYLINA_NATIVE_SOURCE_MANIFEST
  const sourceDelivery = process.env.TYLINA_NATIVE_SOURCE_DELIVERY
  if (sourceManifest || sourceDelivery) {
    if (!sourceManifest || !sourceDelivery) throw Error('Both native source metadata files are required')
    const manifest = await readFile(resolve(sourceManifest))
    const delivery = await readFile(resolve(sourceDelivery))
    const record = JSON.parse(manifest)
    const offer = JSON.parse(delivery)
    if (record.schema !== 1 || offer.schema !== 1 || record.workspaces.tylina.revision !== sourceRevisions.core ||
        record.workspaces.tinymist.revision !== sourceRevisions.tinymist ||
        record.workspaces.tylina.lock_sha256 !== roots[0].lockSha256 ||
        record.workspaces.tinymist.lock_sha256 !== roots[1].lockSha256)
      throw Error('Native release sources do not correspond to the built binaries')
    const previewNotices = join(dirname(resolve(sourceManifest)), 'preview-notices')
    const previewIndex = await readFile(join(previewNotices, 'dependencies.json'))
    if (!record.preview || record.preview.notices.sha256 !== hash(previewIndex))
      throw Error('Verified preview source notice inventory is missing')
    await cp(previewNotices, join(destination, 'preview-notices'), { recursive: true })
    await writeFile(join(destination, 'source-manifest.json'), manifest)
    await writeFile(join(destination, 'source-delivery.json'), delivery)
    inventory.sourceProvision = { manifestSha256: hash(manifest), deliverySha256: hash(delivery), publish: offer.publish, runUrl: offer.runUrl }
  }
  await writeFile(join(destination, 'dependencies.json'), JSON.stringify(inventory, null, 2) + '\n')
  const { version } = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8'))
  const sourceArchive = inventory.sourceProvision?.publish === true
    ? `For a published stable release, obtain the matching native source bundle and rebuild instructions at:\nhttps://github.com/tylina/tylina/releases/download/v${version}/Tylina-v${version}-native-source.tar.zst\n`
    : inventory.sourceProvision ? `This is a rehearsal, not a published stable release. Matching verified source archive and manifest are provided in the workflow run: ${inventory.sourceProvision.runUrl}\n` : 'This is an unreleased build. Its source materials can be collected using the exact source revisions and the native-source-provision.py script in the repository.\n'
  await writeFile(join(destination, 'README.md'), `# Third-party Rust source notice inventory

This conservative target-filtered Cargo inventory includes reachable normal
and build dependencies of both native executables. It is not an exact list
of linked objects, embedded assets, system libraries or legal obligations.

The original declared license expressions, source identities and available
source notices are preserved without changing their terms. The package's
first-party MIT license does not supersede third-party licenses.

In dependencies.json, registry sourceArchive identifies the exact crate
archive and crateChecksum is its Cargo.lock SHA-256. Git origins include
the pinned revision; local workspace origins link to the source revision.
The notices array references byte-identical source notice files by SHA-256.

${sourceArchive}
Core source: https://github.com/tylina/tylina/tree/${sourceRevisions.core}
Tinymist source: https://github.com/OrangeX4/tinymist/tree/${sourceRevisions.tinymist}
Build and source-level relinking: https://github.com/tylina/tylina/blob/${sourceRevisions.core}/docs/native-source-distribution.md

A reviewReasons entry records the original conservative audit flag. Exact
pinned distributionEvidence, when accompanied by verified matching source
provision, records the additional supplied declarations/attribution/license
materials; the package verifier distinguishes covered flags from genuinely
remaining material gaps. No dependency license is changed or legal clearance
asserted. The Tinymist executable uses ansi_colours under LGPL-3.0-or-later:
recipients may modify that library and reverse engineer the combined work
for debugging modifications; see the distributed GPL/LGPL terms and rebuild
recipe. The MPL-covered source and EUPL component retain their own terms.
`)
  console.log(`Native Cargo inventory: ${records.length} source packages, ${records.filter(pkg => pkg.reviewReasons.length).length} require notice/source review`)
  return inventory
}
