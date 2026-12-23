import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { parseReleaseVersion, assertUpstreamTrain, coreManifestPaths, dshManifestPaths,
  releaseTextVersionPaths, setReleaseTextVersion, skillManifestPath,
  skillCatalogPath, lockstepPackageLockPaths,
  setPackageLockVersion, requiredReleaseInputPaths, firstPartyNativeEvidencePath, setFirstPartyNativeEvidenceVersion } from './release-version.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const release = parseReleaseVersion(process.argv[2])
assertUpstreamTrain(root, release)
for (const path of requiredReleaseInputPaths) {
  if (!existsSync(join(root, path))) {
    throw new Error(`Missing lockstep release input: ${path}; initialize the release submodules first`)
  }
}
const paths = coreManifestPaths(root)
paths.push(...dshManifestPaths.map((path) => `integrations/dsh-tylina/${path}`))
paths.push(skillManifestPath)
// Validate every input before writing any manifest.
const writes = paths.map((path) => {
  const value = JSON.parse(readFileSync(join(root, path), 'utf8'))
  value.version = release.version
  if (value.publishConfig) value.publishConfig.tag = release.channel
  return [path, JSON.stringify(value, null, 2) + '\n']
})
for (const packageLockPath of lockstepPackageLockPaths) {
  const text = readFileSync(join(root, packageLockPath), 'utf8')
  writes.push([packageLockPath, setPackageLockVersion(text, release.version, packageLockPath)])
}
const catalog = JSON.parse(readFileSync(join(root, skillCatalogPath), 'utf8'))
if (typeof catalog.collection?.version !== 'string') {
  throw new Error(`Missing collection version in ${skillCatalogPath}`)
}
catalog.collection.version = release.version
writes.push([skillCatalogPath, JSON.stringify(catalog, null, 2) + '\n'])
for (const path of releaseTextVersionPaths) {
  const text = readFileSync(join(root, path), 'utf8')
  writes.push([path, setReleaseTextVersion(path, text, release.version)])
}
const cargoPath = 'crates/tylina-tinymist/Cargo.toml'
const updatedCargo = writes.find(([path]) => path === cargoPath)[1]
writes.push([firstPartyNativeEvidencePath, setFirstPartyNativeEvidenceVersion(
  readFileSync(join(root, firstPartyNativeEvidencePath), 'utf8'),
  readFileSync(join(root, cargoPath), 'utf8'), updatedCargo,
  readFileSync(join(root, 'LICENSE'), 'utf8'), release.version
)])
for (const [path, text] of writes) writeFileSync(join(root, path), text)
console.log(`Prepared ${release.version} (${release.channel}); published dependency pins are unchanged. No release was published.`)
