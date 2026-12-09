import { packageWebResources } from './web-resources.mjs'
import { packageNativeRuntime } from './native.mjs'
import { cp, mkdir, readFile, writeFile, rm, readdir, chmod } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { generateDtsBundle } from 'dts-bundle-generator'
import { copyBundledLicenses } from './licenses.mjs'
const base = dirname(fileURLToPath(import.meta.url)), root = join(base, '../..')
const source = join(root, 'packages/sdk/src')
const output = join(root, 'release/npm')
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const metadata = { version, type: 'module', license: 'MIT',
  publishConfig: { access: 'public', tag: version.includes('-alpha.') ? 'alpha' : 'latest' },
  homepage: 'https://tylina.github.io/', bugs: { url: 'https://github.com/tylina/tylina/issues' } }
await mkdir(output, { recursive: true })
const sdk = join(output, 'sdk')
await rm(sdk, { recursive: true, force: true }); await mkdir(join(sdk, 'dist'), { recursive: true })
const entries = ['node', 'tools', 'core-skills', 'client', 'protocol', 'commands', 'local']
const inlinedLibraries = (await readdir(join(root, 'packages'))).map((name) => `@tylina/${name}`)
const declarations = generateDtsBundle(entries.map((name) => ({ filePath: join(source, `entries/${name}.ts`),
  libraries: { inlinedLibraries }, output: { noBanner: true, exportReferencedTypes: false } })),
  { preferredConfigPath: join(base, 'dts-tsconfig.json') })
for (const [index, name] of entries.entries()) {
  await writeFile(join(sdk, `dist/${name}.d.ts`), declarations[index])
}
await mkdir(join(sdk, 'licenses'), { recursive: true })
const result = await build({ entryPoints: { ...Object.fromEntries(entries.map((name) => [name, join(source, `entries/${name}.ts`)])), cli: join(source, 'cli.ts') },
  outdir: join(sdk, 'dist'), bundle: true, splitting: true, format: 'esm', platform: 'node', target: 'es2022',
  // MCP stdio uses cross-spawn's CommonJS platform helpers; Node must load them as CommonJS.
  // A global require banner would also contaminate the browser-consumable client entry.
  external: ['cross-spawn'], minify: true, sourcemap: false, legalComments: 'none', metafile: true })
await writeFile(join(sdk, 'dist/cli.js'), '#!/usr/bin/env node\n' + await readFile(join(sdk, 'dist/cli.js'), 'utf8'))
await chmod(join(sdk, 'dist/cli.js'), 0o755)
await copyBundledLicenses(result.metafile, join(sdk, 'licenses'))
await cp(join(root, 'packages/editor-host/src/tylina-mcp-tools.json'), join(sdk, 'tool-names.json'))
await writeFile(join(sdk, 'package.json'), JSON.stringify({ ...metadata, name: 'tylina-sdk',
  description: 'Compiled Tylina embedding, workspace and Agent integration SDK',
  bin: { tylina: './dist/cli.js' },
  exports: { './package.json': './package.json', './tool-names.json': './tool-names.json',
    ...Object.fromEntries(entries.map((name) => [`./${name}`, { types: `./dist/${name}.d.ts`, import: `./dist/${name}.js` }])) },
  files: ['dist', 'tool-names.json', 'licenses'], dependencies: { zod: '4.4.3', 'cross-spawn': '7.0.6' },
  optionalDependencies: { '@napi-rs/canvas': '1.0.9' }
}, null, 2) + '\n')
await cp(join(base, 'README.md'), join(sdk, 'README.md'))
await cp(join(root, 'LICENSE'), join(sdk, 'LICENSE'))
if (process.argv.includes('--sdk-only')) process.exit(0)
await packageWebResources()
if (!process.argv.includes('--web-only')) await packageNativeRuntime()
console.log(`Built compiled npm artifacts in ${output}`)
