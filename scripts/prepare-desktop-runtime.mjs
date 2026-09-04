import { chmodSync, copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

import {
  createDesktopRuntimeBuildEnvironment
} from './runtime-build-profile.mjs'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const executable = process.platform === 'win32'
  ? 'tylina-tinymist.exe'
  : 'tylina-tinymist'

run(process.execPath, [join(repoRoot, 'scripts/prepare-tinymist-lsp.mjs')])
run('cargo', ['build', '--locked', '--release', '-p', 'tylina-tinymist'], {
  env: createDesktopRuntimeBuildEnvironment()
})

const source = join(repoRoot, 'target/release', executable)
const destination = join(repoRoot, 'apps/desktop/resources/runtime', executable)
mkdirSync(dirname(destination), { recursive: true })
copyFileSync(source, destination)
if (process.platform !== 'win32') {
  chmodSync(destination, 0o755)
}

process.stdout.write(`Prepared Tylina desktop runtime for ${process.platform}-${process.arch}.\n`)

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    ...options
  })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}
