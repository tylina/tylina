// This is a metadata gate for publishing from the source checkout, not a
// substitute for reviewing notices or actually testing six native platforms.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const nativePackages = [
  '@orangex4/tylina-native-win32-x64', 'tylina-native-win32-arm64',
  'tylina-native-darwin-arm64', 'tylina-native-darwin-x64',
  'tylina-native-linux-arm64', 'tylina-native-linux-x64'
]
const exactVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

export function releaseReadiness(manifest, lock) {
  const problems = []
  if (manifest.license !== 'MIT') problems.push('The preview package must retain its MIT license.')
  if (manifest.private !== false) problems.push('Package remains private until release approval.')
  const sdk = manifest.dependencies?.['tylina-sdk']
  if (!sdk || !exactVersion.test(sdk)) problems.push('Pin the exact source-built SDK release version.')
  for (const name of ['tylina-sdk', ...nativePackages]) {
    const version = name === 'tylina-sdk' ? sdk : manifest.optionalDependencies?.[name]
    if (!version || version !== sdk) problems.push(`${name}: pin the matching SDK version.`)
    const entry = lock.packages?.[`node_modules/${name}`]
    if (!entry || entry.version !== sdk) problems.push(`${name}: lock the matching registry version.`)
    if (entry?.license !== 'MIT') problems.push(`${name}: locked license is ${entry?.license ?? 'missing'}, expected MIT.`)
    if (!/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry?.integrity ?? '') || !entry?.resolved?.startsWith('https://registry.npmjs.org/'))
      problems.push(`${name}: require the immutable npm registry artifact and integrity.`)
  }
  return problems
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const load = async (name) => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'))
  const problems = releaseReadiness(await load('package.json'), await load('package-lock.json'))
  if (problems.length) {
    console.error('Tylina MCP release blocked:\n' + problems.map(issue => ' - ' + issue).join('\n'))
    process.exitCode = 1
  } else console.log('Release dependency metadata is ready; review notices and platform acceptance before publishing.')
}
