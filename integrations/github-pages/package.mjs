import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const source = join(root, 'apps/web/dist'), destination = join(root, 'release/web')
const required = ['index.html', 'embed.html', 'presenter.html', 'tylina-embed.js',
  'agent-skills/manifest.json', 'web-templates/catalog.json']
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
if (execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], { cwd: root, encoding: 'utf8' }).trim()) {
  throw new Error('Commit the verified application and publishing scripts before packaging a public build')
}
for (const path of required) if (!(await lstat(join(source, path))).isFile()) throw new Error(`Missing Web entry: ${path}`)
let files = 0, totalBytes = 0
async function inspect(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const file = join(path, entry.name)
    if (entry.name.startsWith('._') || entry.name === '.DS_Store') throw new Error(`Remove operating-system metadata from the Web build: ${file}`)
    if (entry.isDirectory()) await inspect(file)
    else if (entry.isFile()) { files++; totalBytes += (await lstat(file)).size }
    else throw new Error(`The Web artifact must contain only regular files and directories: ${file}`)
  }
}
await inspect(source)
if (!files || files > 20_000 || totalBytes > 512 * 1024 * 1024) throw new Error('The Web artifact exceeds the Pages packaging budget')
await mkdir(destination, { recursive: true })
const archivePath = join(destination, 'tylina-web.tar.gz')
const portable = process.platform === 'darwin' ? ['--no-mac-metadata', '--no-xattrs', '--no-acls', '--no-fflags'] : []
execFileSync('tar', [...portable, '-czf', archivePath, '-C', source, '.'], {
  cwd: root, stdio: 'inherit', env: { ...process.env, COPYFILE_DISABLE: '1' }
})
const bytes = await readFile(archivePath)
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const tag = `web-${revision.slice(0, 12)}`
const manifest = { schemaVersion: 1, version, revision, tag, files, uncompressedBytes: totalBytes,
  archive: { url: `https://github.com/tylina/tylina-issues/releases/download/${tag}/tylina-web.tar.gz`,
    bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') } }
await writeFile(join(destination, 'web-app.json'), JSON.stringify(manifest, null, 2) + '\n')
process.stdout.write(JSON.stringify({ archivePath, manifest }, null, 2) + '\n')
