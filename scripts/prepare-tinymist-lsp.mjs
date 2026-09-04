import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs'
import { arch, platform } from 'node:process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

import {
  createDesktopRuntimeBuildEnvironment,
  DESKTOP_RUNTIME_BUILD_REVISION
} from './runtime-build-profile.mjs'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const manifestPath = join(repoRoot, 'crates/tylina-tinymist/Cargo.toml')
const manifest = readFileSync(manifestPath, 'utf8')
const sourceMatches = [
  ...manifest.matchAll(
    /tinymist-(?:project|query|std|world)\s*=\s*\{[^}]*git\s*=\s*"([^"]+)"[^}]*rev\s*=\s*"([0-9a-f]{40})"[^}]*\}/gu
  )
]

if (sourceMatches.length !== 4) {
  throw new Error(`Expected four pinned Tinymist dependencies in ${manifestPath}`)
}

const sources = new Set(sourceMatches.map((match) => `${match[1]}#${match[2]}`))
if (sources.size !== 1) {
  throw new Error('All Tinymist dependencies must use the same repository and revision')
}

const [repository, revision] = [...sources][0].split('#')
const executable = platform === 'win32' ? 'tinymist.exe' : 'tinymist'
const cacheRoot = join(
  repoRoot,
  'target/tinymist-lsp',
  `${platform}-${arch}`,
  DESKTOP_RUNTIME_BUILD_REVISION,
  revision
)
const cachedBinary = join(cacheRoot, 'bin', executable)
const runtimeRoot = join(repoRoot, 'apps/desktop/resources/runtime')
const runtimeBinary = join(runtimeRoot, executable)
const revisionFile = join(runtimeRoot, 'tinymist-revision.txt')
const preparedBuildIdentity = `${revision}:${DESKTOP_RUNTIME_BUILD_REVISION}`
const preparedRevision = existsSync(revisionFile)
  ? readFileSync(revisionFile, 'utf8').trim()
  : ''

if (existsSync(runtimeBinary) && preparedRevision === preparedBuildIdentity) {
  process.stdout.write(`Tinymist LSP ${revision.slice(0, 9)} is ready.\n`)
  process.exit(0)
}

if (!existsSync(cachedBinary)) {
  const result = spawnSync(
    'cargo',
    [
      'install',
      '--locked',
      '--git',
      repository,
      '--rev',
      revision,
      '--root',
      cacheRoot,
      'tinymist-cli'
    ],
    {
      cwd: repoRoot,
      stdio: 'inherit',
      env: createDesktopRuntimeBuildEnvironment()
    }
  )

  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

mkdirSync(runtimeRoot, { recursive: true })
copyFileSync(cachedBinary, runtimeBinary)
if (platform !== 'win32') {
  // Preserve executability even when the cache and workspace live on different filesystems.
  chmodSync(runtimeBinary, 0o755)
}
writeFileSync(revisionFile, `${preparedBuildIdentity}\n`)
process.stdout.write(`Prepared Tinymist LSP ${revision.slice(0, 9)} for ${platform}-${arch}.\n`)
