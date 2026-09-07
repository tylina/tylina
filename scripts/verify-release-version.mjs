import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const rootPackage = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
const desktopPackage = JSON.parse(
  readFileSync(join(repoRoot, 'apps/desktop/package.json'), 'utf8')
)
const sidecarManifest = readFileSync(
  join(repoRoot, 'crates/tylina-tinymist/Cargo.toml'),
  'utf8'
)
const sidecarVersion = sidecarManifest.match(/^version\s*=\s*"([^"]+)"/mu)?.[1]
const argument = process.argv[2]?.trim()

if (rootPackage.version !== desktopPackage.version) {
  throw new Error(
    `Package versions differ: root=${rootPackage.version}, desktop=${desktopPackage.version}`
  )
}
for (const directory of ['apps', 'packages', 'integrations/deepseek-harness']) {
  for (const entry of readdirSync(join(repoRoot, directory), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const manifestPath = join(repoRoot, directory, entry.name, 'package.json')
    if (!existsSync(manifestPath)) continue
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (manifest.version !== rootPackage.version) {
      throw new Error(
        `Package versions differ: root=${rootPackage.version}, ${manifest.name}=${manifest.version}`
      )
    }
  }
}
if (sidecarVersion !== desktopPackage.version) {
  throw new Error(
    `Package versions differ: desktop=${desktopPackage.version}, sidecar=${sidecarVersion ?? 'missing'}`
  )
}

const expectedTag = `v${desktopPackage.version}`
if (argument === '--print-tag') {
  process.stdout.write(`${expectedTag}\n`)
  process.exit(0)
}
if (argument && argument !== expectedTag) {
  throw new Error(`Release tag ${argument} does not match package version ${expectedTag}`)
}

process.stdout.write(`Release version ${expectedTag} is consistent.\n`)
