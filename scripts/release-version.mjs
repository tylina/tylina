import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

/** Tylina's release train is intentionally narrower than arbitrary SemVer. */
export function parseReleaseVersion(version) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-alpha\.([1-9]\d*))?$/.exec(version ?? '')
  if (!match) throw new Error(`Invalid Tylina version: ${version}; use M.m.p or M.m.p-alpha.N`)
  return { version, train: `${match[1]}.${match[2]}`, prerelease: match[4] !== undefined,
    channel: match[4] ? 'alpha' : 'latest' }
}

export function coreManifestPaths(root) {
  const paths = ['package.json', 'integrations/npm-sdk/package.json']
  const vscode = 'integrations/tinymist-tylina/package.json'
  if (existsSync(join(root, vscode))) paths.push(vscode)
  for (const directory of ['apps', 'packages']) {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      const path = join(directory, entry.name, 'package.json')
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

export const dshManifestPaths = ['package.json', 'plugin/package.json', 'bundle-wasm/package.json', 'bundle-native/package.json']
