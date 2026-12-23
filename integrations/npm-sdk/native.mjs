import { cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildNativeNoticeInventory } from './native-notices.mjs'

export async function packageNativeRuntime() {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const output = join(root, 'release/npm')
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const metadata = { version, type: 'module', license: 'SEE LICENSE IN licenses/README.md', publishConfig: { tag: version.includes('-alpha.') ? 'alpha' : 'latest', access: 'public' },
    homepage: 'https://tylina.github.io/', bugs: { url: 'https://github.com/tylina/tylina/issues' } }
const native = join(output, `native-${process.platform}-${process.arch}`)
await rm(native, { recursive: true, force: true }); await mkdir(join(native, 'runtime'), { recursive: true })
const executables = ['tinymist', 'tylina-tinymist'].map((name) => name + (process.platform === 'win32' ? '.exe' : ''))
for (const name of executables) await cp(join(root, 'artifacts/native', name), join(native, 'runtime', name))
const revision = (await readFile(join(root, 'artifacts/native/tinymist-revision.txt'), 'utf8')).trim()
await writeFile(join(native, 'runtime/manifest.json'), JSON.stringify({ platform: process.platform, arch: process.arch, revision }) + '\n')
await cp(join(root, 'vendor/tinymist/LICENSE'), join(native, 'LICENSE-tinymist'))
await cp(join(root, 'LICENSE'), join(native, 'LICENSE'))
await buildNativeNoticeInventory(root, join(native, 'licenses'))
await writeFile(join(native, 'package.json'), JSON.stringify({ ...metadata, name: nativePackageName(process.platform, process.arch),
  description: `Tylina native document runtime for ${process.platform}-${process.arch}`, os: [process.platform], cpu: [process.arch],
  ...(process.platform === 'linux' ? { libc: ['glibc'] } : {}),
  exports: { './package.json': './package.json' }, files: ['runtime', 'LICENSE-tinymist', 'licenses'],
  publishConfig: { tag: version.includes('-alpha.') ? 'alpha' : 'latest', access: 'public', executableFiles: executables.map((name) => `runtime/${name}`) } }, null, 2) + '\n')
  return native
}

export function nativePackageName(platform, arch) {
  return platform === 'win32' && arch === 'x64'
    ? '@orangex4/tylina-native-win32-x64'
    : `tylina-native-${platform}-${arch}`
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(await packageNativeRuntime())
}
