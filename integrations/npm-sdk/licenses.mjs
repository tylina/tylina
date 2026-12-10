import { cp, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const overrides = {
  '@resvg/resvg-wasm@2.6.2': {
    license: 'MPL-2.0', readme: true,
    supplemental: 'resvg-wasm-2.6.2-LICENSE',
    upstream: 'https://github.com/yisibl/resvg-js/blob/9ca058462ac529120c8cc84ddcd6fef644cc5406/LICENSE',
    source: 'https://github.com/yisibl/resvg-js/tree/9ca058462ac529120c8cc84ddcd6fef644cc5406'
  },
  'isarray@1.0.0': {
    license: 'MIT', readme: true,
    upstream: 'https://github.com/juliangruber/isarray/blob/2a23a281f369e9ae06394c0fb4d2381355a6ba33/README.md'
  },
  'tr46@0.0.3': {
    license: 'MIT', supplemental: 'tr46-0.0.3-LICENSE.md',
    upstream: 'https://github.com/jsdom/tr46/blob/3a6f29721e7063b9ffd421e461a54beae6170001/LICENSE.md',
    source: 'https://github.com/jsdom/tr46/tree/a8009f9ce80ff5dbe71dd71e203afe4e4c878d28'
  }
}
const overrideRoot = fileURLToPath(new URL('./license-overrides/', import.meta.url))

/** Preserve notices for the dependencies actually embedded by esbuild, including SDK transitive code. */
export async function copyBundledLicenses(metafile, destination) {
  const directories = new Map(), packages = new Map()
  const owner = (directory) => {
    if (!directories.has(directory)) directories.set(directory, (async () => {
      const parent = dirname(directory)
      try {
        const manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))
        if (manifest.name) return { directory, manifest }
      } catch (error) { if (error.code !== 'ENOENT') throw error }
      return parent === directory ? undefined : owner(parent)
    })())
    return directories.get(directory)
  }
  for (const input of Object.keys(metafile.inputs)) {
    const entry = await owner(dirname(resolve(input)))
    if (entry && !entry.manifest.name.startsWith('@tylina/')) packages.set(entry.directory, entry)
  }
  const notices = []
  for (const { directory, manifest } of packages.values()) {
    const licenses = []
    const key = `${manifest.name}@${manifest.version}`
    const prefix = `${encodeURIComponent(manifest.name)}@${manifest.version}`
    const override = overrides[key]
    for (const file of await readdir(directory, { withFileTypes: true })) {
      const name = file.name.toLowerCase()
      if (!file.isFile() || !/^(license|licence|copying|notice|copyright)/.test(name)) continue
      const target = `${prefix}-${file.name}`
      await cp(join(directory, file.name), join(destination, target)); licenses.push(target)
    }
    if (override) {
      if (manifest.license !== override.license) throw Error(`License metadata drift for ${key}`)
      if (override.readme) {
        const readme = await readFile(join(directory, 'README.md'), 'utf8')
        if (!readme.includes('## License') || !readme.includes('Copyright')) throw Error(`Missing packaged README notice for ${key}`)
        const target = `${prefix}-README.md`
        await cp(join(directory, 'README.md'), join(destination, target)); licenses.push(target)
      }
      if (override.supplemental) {
        const target = `${prefix}-UPSTREAM-LICENSE`
        await cp(join(overrideRoot, override.supplemental), join(destination, target)); licenses.push(target)
      }
    }
    if (!licenses.length) throw Error(`Missing bundled license notice for ${key}; review upstream distribution terms`)
    notices.push({ name: manifest.name, version: manifest.version, license: manifest.license,
      notices: licenses.sort(), ...(override ? { upstreamNotice: override.upstream,
        ...(override.source ? { upstreamSource: override.source } : {}) } : {}) })
  }
  await writeFile(join(destination, 'dependencies.json'), JSON.stringify(notices.sort((a, b) => a.name.localeCompare(b.name)), null, 2) + '\n')
}
