import { cp, mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { generateDtsBundle } from 'dts-bundle-generator'
import { copyBundledLicenses } from './licenses.mjs'
const base = dirname(fileURLToPath(import.meta.url)), root = join(base, '../..')
const output = join(root, 'release/npm')
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const metadata = { version, type: 'module', license: 'UNLICENSED', publishConfig: { access: 'public' },
  homepage: 'https://tylina.github.io/', bugs: { url: 'https://github.com/tylina/tylina-issues/issues' } }
await mkdir(output, { recursive: true })
const sdk = join(output, 'sdk')
await rm(sdk, { recursive: true, force: true }); await mkdir(join(sdk, 'dist'), { recursive: true })
const entries = ['node', 'tools', 'client', 'protocol']
const inlinedLibraries = (await readdir(join(root, 'packages'))).map((name) => `@tylina/${name}`)
const declarations = generateDtsBundle(entries.map((name) => ({ filePath: join(base, `entries/${name}.ts`),
  libraries: { inlinedLibraries }, output: { noBanner: true, exportReferencedTypes: false } })),
  { preferredConfigPath: join(base, 'tsconfig.json') })
for (const [index, name] of entries.entries()) {
  await writeFile(join(sdk, `dist/${name}.d.ts`), declarations[index])
}
await mkdir(join(sdk, 'licenses'), { recursive: true })
const result = await build({ entryPoints: Object.fromEntries(entries.map((name) => [name, join(base, `entries/${name}.ts`)])),
  outdir: join(sdk, 'dist'), bundle: true, splitting: true, format: 'esm', platform: 'node', target: 'es2022',
  minify: true, sourcemap: false, legalComments: 'none', metafile: true })
await copyBundledLicenses(result.metafile, join(sdk, 'licenses'))
await cp(join(root, 'packages/editor-host/src/tylina-mcp-tools.json'), join(sdk, 'tool-names.json'))
await writeFile(join(sdk, 'package.json'), JSON.stringify({ ...metadata, name: '@tylina/sdk',
  description: 'Compiled Tylina embedding, workspace and Agent integration SDK',
  exports: { './package.json': './package.json', './tool-names.json': './tool-names.json',
    ...Object.fromEntries(entries.map((name) => [`./${name}`, { types: `./dist/${name}.d.ts`, import: `./dist/${name}.js` }])) },
  files: ['dist', 'tool-names.json', 'licenses'], dependencies: { zod: '4.4.3' }
}, null, 2) + '\n')
await writeFile(join(sdk, 'README.md'), '# Tylina integration SDK\n\nCompiled client embedding, native-host adapters and Agent tools. Public API declarations are included; core implementation sources and source maps are not distributed.\n\nUse `@tylina/sdk/client` in a browser and `@tylina/sdk/node` on a Node.js host. The Web editor resources are distributed separately as `@tylina/web-assets`.\n')
const web = join(output, 'web-assets')
await rm(web, { recursive: true, force: true }); await mkdir(join(web, 'licenses'), { recursive: true })
await cp(join(root, 'apps/web/dist'), join(web, 'web'), { recursive: true })
await cp(join(root, 'apps/desktop/resources/skills'), join(web, 'skills'), { recursive: true })
await cp(join(root, 'packages/editor/assets/brand/app.svg'), join(web, 'web/favicon.svg'))
await cp(join(root, 'vendor/tinymist/LICENSE'), join(web, 'licenses/tinymist.txt'))
await writeFile(join(web, 'package.json'), JSON.stringify({ ...metadata, name: '@tylina/web-assets',
  description: 'Compiled Tylina Web editor, WASM, templates, fonts and authoring Skills',
  exports: { './package.json': './package.json' }, files: ['web', 'skills', 'licenses'] }, null, 2) + '\n')
await writeFile(join(web, 'README.md'), '# Tylina Web resources\n\nPrebuilt Web editor, WebAssembly runtime, lazy-loaded fonts, templates and authoring Skills. Serve `web/` as static files. No Rust or Tylina source checkout is required.\n')
const native = join(output, `native-${process.platform}-${process.arch}`)
await rm(native, { recursive: true, force: true }); await mkdir(join(native, 'runtime'), { recursive: true })
const executables = ['tinymist', 'tylina-tinymist'].map((name) => name + (process.platform === 'win32' ? '.exe' : ''))
for (const name of executables) await cp(join(root, 'apps/desktop/resources/runtime', name), join(native, 'runtime', name))
const revision = (await readFile(join(root, 'apps/desktop/resources/runtime/tinymist-revision.txt'), 'utf8')).trim()
await writeFile(join(native, 'runtime/manifest.json'), JSON.stringify({ platform: process.platform, arch: process.arch, revision }) + '\n')
await cp(join(root, 'vendor/tinymist/LICENSE'), join(native, 'LICENSE-tinymist'))
await writeFile(join(native, 'package.json'), JSON.stringify({ ...metadata, name: `@tylina/native-${process.platform}-${process.arch}`,
  description: `Tylina native document runtime for ${process.platform}-${process.arch}`, os: [process.platform], cpu: [process.arch],
  exports: { './package.json': './package.json' }, files: ['runtime', 'LICENSE-tinymist'],
  publishConfig: { access: 'public', executableFiles: executables.map((name) => `runtime/${name}`) } }, null, 2) + '\n')
console.log(`Built compiled npm artifacts in ${output}`)
