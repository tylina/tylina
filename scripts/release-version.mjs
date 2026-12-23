import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

export const vscodeManifestPath = 'integrations/tinymist-tylina/package.json'
export const websiteManifestPath = 'integrations/website/package.json'
export const dshManifestPaths = ['package.json', 'plugin/package.json', 'bundle-wasm/package.json', 'bundle-native/package.json']
export const skillManifestPath = 'integrations/tylina-skill/package.json'
export const skillCatalogPath = 'integrations/tylina-skill/skills/catalog.json'
export const lockstepPackageLockPaths = [
  'integrations/tinymist-tylina/package-lock.json',
  'integrations/tylina-skill/package-lock.json',
  'integrations/website/package-lock.json'
]
export const requiredReleaseInputPaths = [
  vscodeManifestPath,
  websiteManifestPath,
  ...dshManifestPaths.map((path) => `integrations/dsh-tylina/${path}`),
  skillManifestPath,
  skillCatalogPath,
  ...lockstepPackageLockPaths
]

/** Tylina's release train is intentionally narrower than arbitrary SemVer. */
export function parseReleaseVersion(version) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-alpha\.([1-9]\d*))?$/.exec(version ?? '')
  if (!match) throw new Error(`Invalid Tylina version: ${version}; use M.m.p or M.m.p-alpha.N`)
  return { version, train: `${match[1]}.${match[2]}`, prerelease: match[4] !== undefined,
    channel: match[4] ? 'alpha' : 'latest' }
}

export function coreManifestPaths(root) {
  const paths = ['package.json', 'integrations/npm-sdk/package.json']
  if (existsSync(join(root, vscodeManifestPath))) paths.push(vscodeManifestPath)
  if (existsSync(join(root, websiteManifestPath))) paths.push(websiteManifestPath)
  for (const directory of ['apps', 'packages']) {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name, 'en'))) {
      const path = `${directory}/${entry.name}/package.json`
      if (entry.isDirectory() && existsSync(join(root, path))) paths.push(path)
    }
  }
  return paths
}

export function assertUpstreamTrain(root, release) {
  const cargo = readFileSync(join(root, 'Cargo.toml'), 'utf8')
  const typst = cargo.match(/^typst\s*=\s*\{[^\n]*tag\s*=\s*"tinymist\/v(\d+\.\d+)\.[^"]+"/mu)?.[1]
  const tinymistCargo = readFileSync(join(root, 'vendor/tinymist/Cargo.toml'), 'utf8')
  const tinymist = tinymistCargo.match(/^version\s*=\s*"(\d+\.\d+)\.[^"]+"/mu)?.[1]
  if (typst !== release.train || tinymist !== release.train) {
    throw new Error(`Release train ${release.train} must match Typst ${typst ?? 'missing'} and Tinymist ${tinymist ?? 'missing'}`)
  }
}

const releaseTextVersionPatterns = new Map([
  ['crates/tylina-tinymist/Cargo.toml', /(^version\s*=\s*")([^"]+)("(?=\r?$))/mu],
  ['Cargo.lock', /(^name = "tylina-tinymist"\r?\nversion = ")([^"]+)(")/mu]
])

export const releaseTextVersionPaths = [...releaseTextVersionPatterns.keys()]

export function readReleaseTextVersion(path, text) {
  const pattern = releaseTextVersionPatterns.get(path)
  if (!pattern) throw new Error(`Unknown release version file: ${path}`)
  return text.match(pattern)?.[2]
}

export function setReleaseTextVersion(path, text, version) {
  const pattern = releaseTextVersionPatterns.get(path)
  if (!pattern || readReleaseTextVersion(path, text) === undefined) {
    throw new Error(`Missing Tylina version in ${path}`)
  }
  return text.replace(pattern, (_, prefix, _current, suffix) => prefix + version + suffix)
}

export function readPackageLockVersions(text, path = 'package-lock.json') {
  const lock = JSON.parse(text)
  if (typeof lock.version !== 'string' || typeof lock.packages?.['']?.version !== 'string') {
    throw new Error(`Missing package version in ${path}`)
  }
  return { root: lock.version, package: lock.packages[''].version }
}

export function setPackageLockVersion(text, version, path = 'package-lock.json') {
  const lock = JSON.parse(text)
  readPackageLockVersions(text, path)
  lock.version = version
  lock.packages[''].version = version
  return JSON.stringify(lock, null, 2) + '\n'
}

export const firstPartyNativeEvidencePath = 'integrations/npm-sdk/native-notice-overrides/inherited.json'
const firstPartyNativeManifestPath = 'crates/tylina-tinymist/Cargo.toml'
const normalizedSha256 = text => createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex')

/** Refresh only Tylina's own notice association for an otherwise unchanged version bump. */
export function setFirstPartyNativeEvidenceVersion(text, currentCargo, nextCargo, licenseText, version) {
  const records = JSON.parse(text)
  const matches = records.filter(record => record.firstParty && record.name === 'tylina-tinymist')
  if (matches.length !== 1) throw new Error('Expected exactly one first-party native notice record')
  const record = matches[0]
  const currentVersion = readReleaseTextVersion(firstPartyNativeManifestPath, currentCargo)
  if (record.version !== currentVersion || record.license !== 'MIT' ||
      record.manifestPath !== firstPartyNativeManifestPath || record.noticePath !== 'LICENSE' ||
      record.manifestSha256 !== normalizedSha256(currentCargo) ||
      record.noticeSha256Normalized !== normalizedSha256(licenseText)) {
    throw new Error('First-party native notice evidence does not match the existing manifest and license')
  }
  if (setReleaseTextVersion(firstPartyNativeManifestPath, currentCargo, version) !== nextCargo ||
      !/^license\s*=\s*"MIT"\s*$/mu.test(currentCargo)) {
    throw new Error('Only the first-party manifest version may change during release preparation')
  }
  record.version = version
  record.manifestSha256 = normalizedSha256(nextCargo)
  return JSON.stringify(records, null, 2) + '\n'
}
