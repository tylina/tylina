import { existsSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const destinationApp = resolve(
  process.env.TYLINA_INSTALL_PATH ?? '/Applications/Tylina.app'
)
const sourceApp = findPackagedApp()
const installDirectory = dirname(destinationApp)
const stagingApp = join(installDirectory, `.Tylina.install-${process.pid}.app`)
const backupApp = join(installDirectory, `.Tylina.backup-${process.pid}.app`)

if (process.platform !== 'darwin') {
  throw new Error('The macOS installer can only run on macOS.')
}

if (!sourceApp) {
  throw new Error('Packaged Tylina.app was not found. Run pnpm package:dir first.')
}

try {
  rmSync(stagingApp, { force: true, recursive: true })
  run('/usr/bin/ditto', [sourceApp, stagingApp])
  run('/usr/bin/xattr', ['-cr', stagingApp])
  run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', stagingApp])
  verifyApp(stagingApp)

  quitRunningApp()
  const existingAppMoved = replaceInstalledApp()
  try {
    verifyApp(destinationApp)
  } catch (error) {
    restoreInstalledApp(existingAppMoved)
    throw error
  }
  rmSync(backupApp, { force: true, recursive: true })
  run('/usr/bin/open', [destinationApp])
  process.stdout.write(`Installed ${destinationApp}\n`)
} finally {
  rmSync(stagingApp, { force: true, recursive: true })
}

function findPackagedApp() {
  const candidates = process.arch === 'arm64'
    ? [
        join(repoRoot, 'release/mac-arm64/Tylina.app'),
        join(repoRoot, 'release/mac/Tylina.app')
      ]
    : [
        join(repoRoot, 'release/mac/Tylina.app'),
        join(repoRoot, `release/mac-${process.arch}/Tylina.app`)
      ]

  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

function replaceInstalledApp() {
  let existingAppMoved = false

  try {
    if (existsSync(destinationApp)) {
      renameSync(destinationApp, backupApp)
      existingAppMoved = true
    }
    renameSync(stagingApp, destinationApp)
    return existingAppMoved
  } catch (error) {
    if (existingAppMoved && !existsSync(destinationApp) && existsSync(backupApp)) {
      renameSync(backupApp, destinationApp)
    }
    throw error
  }
}

function restoreInstalledApp(existingAppMoved) {
  rmSync(destinationApp, { force: true, recursive: true })
  if (existingAppMoved && existsSync(backupApp)) {
    renameSync(backupApp, destinationApp)
  }
}

function quitRunningApp() {
  if (!isAppRunning()) return

  run('/usr/bin/osascript', ['-e', 'tell application "Tylina" to quit'], {
    allowFailure: true
  })
  run('/bin/sleep', ['0.5'])
  if (!isAppRunning()) return

  run('/usr/bin/pkill', ['-TERM', '-x', 'Tylina'], { allowFailure: true })
  run('/bin/sleep', ['0.5'])
  if (isAppRunning()) {
    throw new Error('Tylina is still running. Close it and run pnpm install:mac again.')
  }
}

function isAppRunning() {
  return run('/usr/bin/pgrep', ['-x', 'Tylina'], {
    allowFailure: true,
    quiet: true
  }) === 0
}

function verifyApp(appPath) {
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath])
  const result = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', appPath], {
    encoding: 'utf8'
  })
  const details = `${result.stdout ?? ''}${result.stderr ?? ''}`

  if (result.status !== 0 || !details.includes('Identifier=orangex4.tylina')) {
    throw new Error(`Unexpected application signature for ${appPath}.`)
  }
}

function run(command, args, { allowFailure = false, quiet = false } = {}) {
  const result = spawnSync(command, args, {
    stdio: quiet ? 'ignore' : 'inherit'
  })

  if (result.error) throw result.error
  if (!allowFailure && result.status !== 0) {
    throw new Error(`${command} failed with exit code ${result.status ?? 'unknown'}.`)
  }

  return result.status
}
