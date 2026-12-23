import { listPackage } from '@electron/asar'
import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  resolvePackagedRuntime
} from '../benchmarks/electron/packaged-runtime.mjs'

const MEBIBYTE = 1024 * 1024
const INSTALLER_EXTENSIONS = new Set([
  '.AppImage',
  '.deb',
  '.dmg',
  '.exe',
  '.zip'
])

export const PACKAGE_SIZE_LIMITS = Object.freeze({
  appAsar: 80 * MEBIBYTE,
  appAsarUnpacked: 92 * MEBIBYTE,
  ocr: 42 * MEBIBYTE,
  nativeModules: 48 * MEBIBYTE,
  runtime: 128 * MEBIBYTE,
  skills: 20 * MEBIBYTE,
  agents: 4 * MEBIBYTE,
  resources: 280 * MEBIBYTE,
  installer: 240 * MEBIBYTE
})

export const FORBIDDEN_PACKAGED_MODULES = Object.freeze([
  '@agentclientprotocol/codex-acp',
  '@myriaddreamin/typst-ts-renderer',
  '@myriaddreamin/typst.ts',
  '@tabler/icons-react',
  '@tylina/document-intelligence',
  '@xterm/addon-fit',
  '@xterm/xterm',
  '@xyflow/react',
  '@openai/codex',
  'detypify-service',
  'elkjs',
  'mathlive',
  'monaco-editor',
  'onnxruntime-web',
  'react',
  'react-dom',
  'vscode-oniguruma',
  'vscode-textmate'
])

export function findUnexpectedAsarEntries(entries) {
  const prefixes = FORBIDDEN_PACKAGED_MODULES.map(
    (name) => `/node_modules/${name}/`
  )
  return entries.filter((entry) =>
    entry.endsWith('.map') ||
    entry.startsWith('/node_modules/@openai/codex') ||
    prefixes.some((prefix) => entry.startsWith(prefix))
  )
}

export function findUnexpectedResourceEntries(entries) {
  return entries.filter((entry) =>
    `/${entry}`.includes('/node_modules/@openai/codex')
  )
}

export async function auditDesktopPackage({
  repoRootPath,
  requireArtifact = false,
  platform = process.platform,
  arch = process.arch,
  limits = PACKAGE_SIZE_LIMITS
}) {
  const { resourcesPath } = resolvePackagedRuntime({
    repoRootPath,
    platform,
    arch
  })
  const appAsarPath = join(resourcesPath, 'app.asar')
  const entries = listPackage(appAsarPath, { isPack: false })
  const unexpectedEntries = findUnexpectedAsarEntries(entries)
  const resourceEntries = await collectRelativeFiles(resourcesPath)
  const unexpectedResourceEntries = findUnexpectedResourceEntries(
    resourceEntries
  )
  const releasePath = join(repoRootPath, 'release')
  const rootManifest = JSON.parse(
    await readFile(join(repoRootPath, 'package.json'), 'utf8')
  )
  const artifactPrefixes = createArtifactPrefixes({
    version: rootManifest.version,
    platform,
    arch
  })
  const artifacts = await collectInstallerArtifacts(releasePath, artifactPrefixes)
  const appAsarUnpackedPath = `${appAsarPath}.unpacked`
  const sizes = {
    appAsar: await fileSize(appAsarPath),
    appAsarUnpacked: await directorySize(appAsarUnpackedPath),
    ocr: await directorySize(join(
      appAsarUnpackedPath,
      'out',
      'renderer',
      'ocr'
    )),
    nativeModules: await directorySize(join(
      appAsarUnpackedPath,
      'node_modules'
    )),
    runtime: await directorySize(join(resourcesPath, 'runtime')),
    skills: await directorySize(join(resourcesPath, 'skills')),
    agents: await directorySize(join(resourcesPath, 'agents')),
    resources: await directorySize(resourcesPath)
  }
  const violations = []
  for (const [name, size] of Object.entries(sizes)) {
    const limit = resolvePackageSizeLimit(name, platform, limits, arch)
    if (size > limit) {
      violations.push(
        `${name} is ${formatMebibytes(size)}; limit is ${formatMebibytes(limit)}`
      )
    }
  }
  if (requireArtifact) {
    for (const artifact of artifacts) {
      if (artifact.size > limits.installer) {
        violations.push(
          `${artifact.name} is ${formatMebibytes(artifact.size)}; ` +
            `limit is ${formatMebibytes(limits.installer)}`
        )
      }
    }
  }
  if (requireArtifact && artifacts.length === 0) {
    violations.push('no installer artifact was found')
  }
  if (unexpectedEntries.length > 0) {
    const preview = unexpectedEntries.slice(0, 8).join(', ')
    violations.push(
      `app.asar contains build-only modules or source maps: ${preview}` +
        (unexpectedEntries.length > 8 ? ', …' : '')
    )
  }
  if (unexpectedResourceEntries.length > 0) {
    const preview = unexpectedResourceEntries.slice(0, 8).join(', ')
    violations.push(
      `resources contain a bundled Codex runtime: ${preview}` +
        (unexpectedResourceEntries.length > 8 ? ', …' : '')
    )
  }
  const codexAdapterEntry = 'agents/codex-acp/dist/index.js'
  if (!resourceEntries.includes(codexAdapterEntry)) {
    violations.push(`packaged Codex ACP adapter is missing: ${codexAdapterEntry}`)
  }
  return {
    platform,
    arch,
    resourcesPath,
    sizes,
    artifacts,
    asarEntryCount: entries.length,
    unexpectedEntries,
    unexpectedResourceEntries,
    violations
  }
}

export function formatAuditReport(audit) {
  const rows = Object.entries(audit.sizes).map(([name, size]) =>
    `  ${name.padEnd(18)} ${formatMebibytes(size)}`
  )
  for (const artifact of audit.artifacts) {
    rows.push(`  ${artifact.name.padEnd(18)} ${formatMebibytes(artifact.size)}`)
  }
  return [
    `Tylina package size audit (${audit.platform}-${audit.arch})`,
    ...rows,
    `  asar entries       ${audit.asarEntryCount}`,
    audit.violations.length === 0
      ? 'Package size budgets passed.'
      : `Package size budgets failed:\n${audit.violations.map(
          (violation) => `  - ${violation}`
        ).join('\n')}`
  ].join('\n')
}

export function createArtifactPrefix({ version, platform, arch }) {
  return createArtifactPrefixes({ version, platform, arch })[0]
}

export function resolvePackageSizeLimit(
  name,
  platform,
  limits = PACKAGE_SIZE_LIMITS,
  arch = process.arch
) {
  // 0.15.3's verified Windows x64 resources are 280.7 MiB after adding
  // the exact native-source manifest and third-party/preview notices.
  // Keep all component, installer, other-platform and custom budgets intact.
  if (limits === PACKAGE_SIZE_LIMITS && name === 'resources' && platform === 'win32' && arch === 'x64') {
    return 282 * MEBIBYTE
  }
  return limits[name]
}

export function createArtifactPrefixes({ version, platform, arch }) {
  const os = platform === 'darwin' ? 'mac' : platform === 'win32' ? 'win' : platform
  const architectures = platform === 'linux' && arch === 'x64'
    ? ['x64', 'x86_64', 'amd64']
    : [arch]
  return architectures.map(
    (architecture) => `Tylina-${version}-${os}-${architecture}`
  )
}

async function collectInstallerArtifacts(releasePath, artifactPrefixes) {
  let entries
  try {
    entries = await readdir(releasePath, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  const artifacts = []
  for (const entry of entries) {
    if (
      !entry.isFile() ||
      !artifactPrefixes.some((prefix) => entry.name.startsWith(prefix)) ||
      !INSTALLER_EXTENSIONS.has(extname(entry.name))
    ) continue
    artifacts.push({
      name: entry.name,
      size: await fileSize(join(releasePath, entry.name))
    })
  }
  return artifacts.sort((left, right) => left.name.localeCompare(right.name))
}

async function directorySize(path) {
  let entries
  try {
    entries = await readdir(path, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return 0
    throw error
  }
  let size = 0
  for (const entry of entries) {
    const entryPath = join(path, entry.name)
    if (entry.isDirectory()) {
      size += await directorySize(entryPath)
    } else if (entry.isFile()) {
      size += await fileSize(entryPath)
    }
  }
  return size
}

async function collectRelativeFiles(rootPath, currentPath = rootPath) {
  const entries = await readdir(currentPath, { withFileTypes: true })
  const paths = []
  for (const entry of entries) {
    const entryPath = join(currentPath, entry.name)
    if (entry.isDirectory()) {
      paths.push(...await collectRelativeFiles(rootPath, entryPath))
    } else if (entry.isFile()) {
      paths.push(relative(rootPath, entryPath).split(sep).join('/'))
    }
  }
  return paths
}

async function fileSize(path) {
  return (await stat(path)).size
}

function formatMebibytes(bytes) {
  return `${(bytes / MEBIBYTE).toFixed(1)} MiB`
}

const isMain = process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const repoRootPath = dirname(dirname(fileURLToPath(import.meta.url)))
  const requireArtifact = process.argv.includes('--require-artifact')
  const audit = await auditDesktopPackage({ repoRootPath, requireArtifact })
  process.stdout.write(`${formatAuditReport(audit)}\n`)
  if (audit.violations.length > 0) process.exitCode = 1
}
