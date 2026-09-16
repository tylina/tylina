import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseReleaseVersion, assertUpstreamTrain, coreManifestPaths, dshManifestPaths } from './release-version.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const release = parseReleaseVersion(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version)
assertUpstreamTrain(root, release)
for (const path of coreManifestPaths(root)) {
  const manifest = JSON.parse(readFileSync(join(root, path), 'utf8'))
  if (manifest.version !== release.version) throw new Error(`Version mismatch: ${path}=${manifest.version}, expected ${release.version}`)
}
const vscodeLockPath = 'integrations/tinymist-tylina/package-lock.json'
if (existsSync(join(root, vscodeLockPath))) {
  const lock = JSON.parse(readFileSync(join(root, vscodeLockPath), 'utf8'))
  for (const [field, version] of [['version', lock.version], ['packages[""].version', lock.packages?.['']?.version]]) {
    if (version !== release.version) {
      throw new Error(`Version mismatch: ${vscodeLockPath} ${field}=${version}, expected ${release.version}`)
    }
  }
}
for (const [path, pattern] of [
  ['crates/tylina-tinymist/Cargo.toml', /^version\s*=\s*"([^"]+)"/mu],
  ['Cargo.lock', /^name = "tylina-tinymist"\nversion = "([^"]+)"/mu]
]) {
  const version = readFileSync(join(root, path), 'utf8').match(pattern)?.[1]
  if (version !== release.version) throw new Error(`Version mismatch: ${path}=${version}, expected ${release.version}`)
}
// Independent integrations need not be initialized to build the core.
for (const path of dshManifestPaths) {
  const full = join(root, 'integrations/dsh-tylina', path)
  if (!existsSync(full)) continue
  const version = JSON.parse(readFileSync(full, 'utf8')).version
  if (version !== release.version) throw new Error(`DSH version mismatch: ${path}=${version}, expected ${release.version}`)
}
const args = process.argv.slice(2)
const flags = new Set(['--print-tag', '--print-channel', '--stable'])
for (const arg of args) {
  if (arg.startsWith('--') && !flags.has(arg)) throw new Error(`Unknown option: ${arg}`)
  if (!arg.startsWith('--') && arg !== `v${release.version}`) throw new Error(`Release tag ${arg} does not match v${release.version}`)
}
if (args.includes('--stable') && release.prerelease) throw new Error('A formal cross-platform release requires a stable version')
process.stdout.write(args.includes('--print-tag') ? `v${release.version}\n`
  : args.includes('--print-channel') ? `${release.channel}\n`
    : `Release version v${release.version} is consistent (${release.channel}).\n`)
