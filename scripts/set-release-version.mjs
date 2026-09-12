import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { parseReleaseVersion, assertUpstreamTrain, coreManifestPaths, dshManifestPaths } from './release-version.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const release = parseReleaseVersion(process.argv[2])
assertUpstreamTrain(root, release)
const paths = coreManifestPaths(root)
const dsh = join(root, 'integrations/dsh-tylina')
if (existsSync(join(dsh, 'package.json'))) {
  paths.push(...dshManifestPaths.map((path) => join('integrations/dsh-tylina', path)))
}
// Validate every input before writing any manifest.
const writes = paths.map((path) => {
  const value = JSON.parse(readFileSync(join(root, path), 'utf8'))
  value.version = release.version
  if (value.publishConfig) value.publishConfig.tag = release.channel
  return [path, JSON.stringify(value, null, 2) + '\n']
})
for (const [path, pattern] of [
  ['crates/tylina-tinymist/Cargo.toml', /(^version\s*=\s*")[^"]+("$)/mu],
  ['Cargo.lock', /(^name = "tylina-tinymist"\nversion = ")[^"]+("$)/mu]
]) {
  const text = readFileSync(join(root, path), 'utf8')
  if (!pattern.test(text)) throw new Error(`Missing Tylina version in ${path}`)
  writes.push([path, text.replace(pattern, (_, prefix, suffix) => prefix + release.version + suffix)])
}
for (const [path, text] of writes) writeFileSync(join(root, path), text)
console.log(`Prepared ${release.version} (${release.channel}); published dependency pins are unchanged. No release was published.`)
