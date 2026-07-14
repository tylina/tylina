import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const rootPackage = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
const desktopPackage = JSON.parse(
  readFileSync(join(repoRoot, 'apps/desktop/package.json'), 'utf8')
)
const tag = process.argv[2]?.trim()

if (!tag) {
  throw new Error('Usage: node scripts/verify-release-version.mjs vX.Y.Z')
}

if (rootPackage.version !== desktopPackage.version) {
  throw new Error(
    `Package versions differ: root=${rootPackage.version}, desktop=${desktopPackage.version}`
  )
}

const expectedTag = `v${desktopPackage.version}`
if (tag !== expectedTag) {
  throw new Error(`Release tag ${tag} does not match package version ${expectedTag}`)
}

process.stdout.write(`Release version ${tag} is consistent.\n`)
