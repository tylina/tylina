import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const skillRoot = join(root, 'integrations/tylina-skill')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const releaseTests = readdirSync(join(root, 'tests/release'))
  .filter((name) => name.endsWith('.test.mjs'))
  .sort((left, right) => left.localeCompare(right, 'en'))
  .map((name) => join(root, 'tests/release', name))

const versionArgs = process.argv.slice(2)
if (!versionArgs.includes('--complete')) versionArgs.push('--complete')
run(process.execPath, [join(root, 'scripts/verify-release-version.mjs'), ...versionArgs], root)
run(process.execPath, ['--test', ...releaseTests], root)
run(npm, ['run', 'verify:release'], skillRoot)

process.stdout.write('Verified release versions, package boundaries, and the complete core Skill collection.\n')

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
