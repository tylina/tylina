import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseReleaseVersion, assertUpstreamTrain, coreManifestPaths, dshManifestPaths,
  releaseTextVersionPaths, readReleaseTextVersion, skillManifestPath,
  skillCatalogPath, lockstepPackageLockPaths,
  readPackageLockVersions, requiredReleaseInputPaths, firstPartyNativeEvidencePath, setFirstPartyNativeEvidenceVersion } from './release-version.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const release = parseReleaseVersion(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version)
const args = process.argv.slice(2)
const flags = new Set(['--print-tag', '--print-channel', '--stable', '--complete'])
for (const arg of args) {
  if (arg.startsWith('--') && !flags.has(arg)) throw new Error(`Unknown option: ${arg}`)
  if (!arg.startsWith('--') && arg !== `v${release.version}`) throw new Error(`Release tag ${arg} does not match v${release.version}`)
}
const requireComplete = args.includes('--complete') || args.includes('--stable')
assertUpstreamTrain(root, release)
if (requireComplete) {
  for (const path of requiredReleaseInputPaths) {
    if (!existsSync(join(root, path))) throw new Error(`Missing lockstep release input: ${path}`)
  }
}
for (const path of coreManifestPaths(root)) {
  const manifest = JSON.parse(readFileSync(join(root, path), 'utf8'))
  if (manifest.version !== release.version) throw new Error(`Version mismatch: ${path}=${manifest.version}, expected ${release.version}`)
  if (manifest.publishConfig?.tag !== undefined && manifest.publishConfig.tag !== release.channel) {
    throw new Error(`Publish channel mismatch: ${path}=${manifest.publishConfig.tag}, expected ${release.channel}`)
  }
}
for (const packageLockPath of lockstepPackageLockPaths) {
  if (!existsSync(join(root, packageLockPath))) continue
  const versions = readPackageLockVersions(
    readFileSync(join(root, packageLockPath), 'utf8'),
    packageLockPath
  )
  for (const [field, version] of [['version', versions.root], ['packages[""].version', versions.package]]) {
    if (version !== release.version) {
      throw new Error(`Version mismatch: ${packageLockPath} ${field}=${version}, expected ${release.version}`)
    }
  }
}
for (const path of releaseTextVersionPaths) {
  const version = readReleaseTextVersion(path, readFileSync(join(root, path), 'utf8'))
  if (version !== release.version) throw new Error(`Version mismatch: ${path}=${version}, expected ${release.version}`)
}
const nativeCargo = readFileSync(join(root, 'crates/tylina-tinymist/Cargo.toml'), 'utf8')
setFirstPartyNativeEvidenceVersion(
  readFileSync(join(root, firstPartyNativeEvidencePath), 'utf8'), nativeCargo, nativeCargo,
  readFileSync(join(root, 'LICENSE'), 'utf8'), release.version
)
// Independent integrations need not be initialized to build the core.
for (const path of dshManifestPaths) {
  const full = join(root, 'integrations/dsh-tylina', path)
  if (!existsSync(full)) continue
  const manifest = JSON.parse(readFileSync(full, 'utf8'))
  if (manifest.version !== release.version) {
    throw new Error(`DSH version mismatch: ${path}=${manifest.version}, expected ${release.version}`)
  }
  if (manifest.publishConfig?.tag !== undefined && manifest.publishConfig.tag !== release.channel) {
    throw new Error(`DSH publish channel mismatch: ${path}=${manifest.publishConfig.tag}, expected ${release.channel}`)
  }
}
if (existsSync(join(root, skillManifestPath))) {
  const version = JSON.parse(readFileSync(join(root, skillManifestPath), 'utf8')).version
  if (version !== release.version) {
    throw new Error(`Skill package version mismatch: ${version}, expected ${release.version}`)
  }
}
if (existsSync(join(root, skillCatalogPath))) {
  const version = JSON.parse(readFileSync(join(root, skillCatalogPath), 'utf8')).collection?.version
  if (version !== release.version) {
    throw new Error(`Skill collection version mismatch: ${version}, expected ${release.version}`)
  }
}
if (args.includes('--stable') && release.prerelease) throw new Error('A formal cross-platform release requires a stable version')
process.stdout.write(args.includes('--print-tag') ? `v${release.version}\n`
  : args.includes('--print-channel') ? `${release.channel}\n`
    : `Release version v${release.version} is consistent (${release.channel}).\n`)
