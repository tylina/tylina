import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, mkdir, mkdtemp, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolvePackagedRuntime } from '../benchmarks/electron/packaged-runtime.mjs'

// Exact published Electron release assets, pinned independently of the
// builder cache and npm postinstall. Update alongside Electron upgrades.
// https://github.com/electron/electron/releases/tag/v43.0.0
export const officialElectronReference = {
  version: '43.0.0',
  windows: {
    x64: { bytes: 150206516, sha256: 'a195f798837e4c5719b462d3210c47619f6fc44ce032d06dbdcfbc88327b26e0' },
    arm64: { bytes: 146795175, sha256: '32c3dbc483263061a0994b6c3e97ea1d01c07237551cdbb2991e45234170434e' }
  }
}

const required = ['en-US.pak', 'en-GB.pak', 'zh-CN.pak', 'zh-TW.pak']
async function listPaks(directory) {
  return (await readdir(directory, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.pak'))
    .map(entry => entry.name).sort()
}

export async function verifyElectronLocales(sourceDirectory, packagedDirectory) {
  const expected = await listPaks(sourceDirectory)
  const actual = await listPaks(packagedDirectory)
  // The matching, unpruned Electron distribution is the reference, not a
  // hard-coded subset of our interface translation languages.
  assert.ok(required.every(name => expected.includes(name)),
    'The reference Electron locale directory is missing required locale packs')
  assert.deepEqual(actual, expected, 'Packaged Electron locale packs differ from the full reference distribution')
  const hash = async file => {
    const bytes = await readFile(file)
    assert.ok(bytes.length > 0, 'Electron locale pack is empty')
    return createHash('sha256').update(bytes).digest('hex')
  }
  for (const name of expected) {
    assert.equal(await hash(join(packagedDirectory, name)), await hash(join(sourceDirectory, name)),
      `Packaged Electron locale contents differ: ${name}`)
  }
  return actual.length
}

export function readLockedElectronVersion(lockText) {
  const desktop = lockText.match(/^  apps\/desktop:\r?\n([\s\S]*?)(?=^  \S|^\S|(?![\s\S]))/m)
  assert.ok(desktop, 'Missing desktop importer in pnpm lockfile')
  const electron = desktop[1].match(/^      electron:\r?\n        specifier: [^\r\n]+\r?\n        version: (\d+\.\d+\.\d+)(?:\([^\r\n]*\))?\r?$/m)
  assert.ok(electron, 'Missing exact Electron version in desktop importer')
  return electron[1]
}

export async function verifyOfficialArchive(file, reference) {
  assert.equal((await stat(file)).size, reference.bytes, 'Official Electron archive size mismatch')
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  assert.equal(hash.digest('hex'), reference.sha256, 'Official Electron archive SHA-256 mismatch')
}

async function verifyAgainstOfficialArchive(repoRootPath, installPath) {
  const lockedVersion = readLockedElectronVersion(await readFile(join(repoRootPath, 'pnpm-lock.yaml'), 'utf8'))
  assert.equal(lockedVersion, officialElectronReference.version, 'Update the pinned official Electron archive reference for the new version')
  const reference = officialElectronReference.windows[process.arch]
  assert.ok(reference, 'No official Windows Electron reference for this architecture')
  const fileName = `electron-v${lockedVersion}-win32-${process.arch}.zip`
  // Reuse the same verified archive when checking unpacked and then installed files.
  const root = join(process.env.RUNNER_TEMP || tmpdir(), 'tylina-verified-electron')
  await mkdir(root, { recursive: true })
  const cached = join(root, fileName)
  const override = process.env.TYLINA_ELECTRON_REFERENCE_ZIP?.trim()
  const archive = override ? resolve(override) : cached
  const scratch = await mkdtemp(join(root, 'locale-check-'))
  try {
    if (!override && !await access(cached).then(() => true, () => false)) {
      const temporary = join(scratch, fileName)
      const url = `https://github.com/electron/electron/releases/download/v${lockedVersion}/${fileName}`
      execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl', [
        '--fail', '--location', '--silent', '--show-error', '--retry', '2', '--max-time', '180', '--output', temporary, url
      ], { stdio: 'inherit', timeout: 600_000 })
      await verifyOfficialArchive(temporary, reference)
      await rename(temporary, cached)
    }
    await verifyOfficialArchive(archive, reference)
    // Windows ships bsdtar with ZIP support; only the locale files are needed.
    execFileSync('tar', ['-xf', archive, '-C', scratch, 'locales'], { stdio: 'inherit' })
    return await verifyElectronLocales(join(scratch, 'locales'), join(installPath, 'locales'))
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repoRootPath = fileURLToPath(new URL('../', import.meta.url))
  const defaultInstallPath = dirname(resolvePackagedRuntime({ repoRootPath }).executablePath)
  const [installPath = defaultInstallPath, sourceDirectory] = process.argv.slice(2)
  // An explicit local reference remains useful for focused developer tests;
  // the release workflow always uses the independently verified official zip.
  const count = sourceDirectory
    ? await verifyElectronLocales(sourceDirectory, join(installPath, 'locales'))
    : await verifyAgainstOfficialArchive(repoRootPath, installPath)
  console.log(`Verified all ${count} packaged Electron locale packs against the reference distribution.`)
}
