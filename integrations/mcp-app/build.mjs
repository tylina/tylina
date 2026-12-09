import { build } from 'esbuild'
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

const bundled = await build({ entryPoints: ['src/view.mjs'], bundle: true, format: 'esm', platform: 'browser', write: false,
  minify: true, legalComments: 'inline', metafile: true, define: { 'process.env.NODE_ENV': '"production"' } })
const javascript = bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
// This HTML is distributed independently by the MCP server. Preserve the notices
// of the dependencies actually embedded in it, not merely the first-party license.
const packages = new Map()
for (const input of Object.keys(bundled.metafile.inputs)) {
  let dir = dirname(resolve(input))
  while (dir.includes('node_modules')) {
    try {
      const manifest = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
      if (manifest.name && manifest.version) { packages.set(dir, manifest); break }
    } catch (error) { if (error.code !== 'ENOENT') throw error }
    dir = dirname(dir)
  }
}
const notices = []
for (const [dir, manifest] of [...packages].sort((a,b) => a[1].name.localeCompare(b[1].name))) {
  const files = (await readdir(dir)).filter(name => /^(license|licence|copying|notice)(\.|$)/i.test(name)).sort()
  if (!files.length) throw Error(`Missing bundled license notice for ${manifest.name}`)
  notices.push(`${manifest.name}@${manifest.version} (${manifest.license ?? 'see notice'})\n` + (await Promise.all(files.map(name => readFile(join(dir,name),'utf8')))).join('\n'))
}
const licenseText = 'Tylina MCP View third-party notices\n\n' + notices.join('\n\n')
const html = (await readFile('src/view.html', 'utf8')).replace('/* TYLINA_APP_SCRIPT */', () => javascript)
  .replace('</body>', () => '<!--\n' + licenseText.replace(/-->/g, '--&gt;') + '\n-->\n</body>')
await mkdir('dist', { recursive: true })
await writeFile('dist/view.html', html)
await writeFile('dist/THIRD_PARTY_NOTICES.txt', licenseText)
