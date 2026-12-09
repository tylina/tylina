import { cp, mkdir, readFile, writeFile, rm, readdir, stat, rename } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const FONT_ASSET_VERSION = '0.15.0'

export async function packageWebResources() {
  const root = fileURLToPath(new URL('../../', import.meta.url)), output = join(root, 'release/npm')
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const metadata = { version, type: 'module', license: 'MIT',
    publishConfig: { access: 'public', tag: version.includes('-alpha.') ? 'alpha' : 'latest' },
    homepage: 'https://tylina.github.io/', bugs: { url: 'https://github.com/tylina/tylina/issues' } }
  const fontMetadata = { ...metadata, version: FONT_ASSET_VERSION,
    publishConfig: { access: 'public', tag: FONT_ASSET_VERSION.includes('-alpha.') ? 'alpha' : 'latest' } }
  for (const name of await readdir(output)) if (name.startsWith('font-assets-')) await rm(join(output, name), { recursive: true, force: true })
  const web = join(output, 'web-assets')
  await rm(web, { recursive: true, force: true }); await mkdir(join(web, 'licenses'), { recursive: true })
  await cp(join(root, 'apps/web/dist'), join(web, 'web'), { recursive: true })
  await cp(join(root, 'integrations/tylina-skill/skills'), join(web, 'skills'), { recursive: true })
  await cp(join(root, 'packages/editor/assets/brand/app.svg'), join(web, 'web/favicon.svg'))
  await cp(join(root, 'vendor/tinymist/LICENSE'), join(web, 'licenses/tinymist.txt'))
  await cp(join(root, 'LICENSE'), join(web, 'LICENSE'))
  const groups = []; let current = [], bytes = 0
  const notices = (await readdir(join(web, 'web/assets'))).filter((name) => name.includes('-LICENSE-') || name.includes('-NOTICE-'))
  for (const file of (await readdir(join(web, 'web/assets'))).sort()) {
    if (!['.otf', '.ttf', '.ttc', '.woff', '.woff2'].includes(extname(file))) continue
    const size = (await stat(join(web, 'web/assets', file))).size
    if (current.length && bytes + size > 40 * 1024 * 1024) { groups.push(current); current = []; bytes = 0 }
    current.push(file); bytes += size
  }
  if (current.length) groups.push(current)
  const packages = []
  for (const [index, files] of groups.entries()) {
    const name = `tylina-font-assets-${index + 1}`, directory = join(output, `font-assets-${index + 1}`)
    packages.push(name); await mkdir(join(directory, 'web/assets'), { recursive: true })
    await cp(join(root, 'apps/web/dist/licenses'), join(directory, 'licenses'), { recursive: true })
    for (const notice of notices) await cp(join(web, 'web/assets', notice), join(directory, 'licenses', notice))
    await writeFile(join(directory, 'licenses/README.md'), '# Font licenses\n\nFonts retain their upstream licenses. IBM Plex, Noto CJK, Inter, Fira Code and STIX Two use SIL OFL 1.1; Typst assets include the Apache 2.0 license and upstream NOTICE. See the included LICENSE and NOTICE files.\n')
    for (const file of files) await rename(join(web, 'web/assets', file), join(directory, 'web/assets', file))
    await writeFile(join(directory, 'package.json'), JSON.stringify({ ...fontMetadata, name,
      license: 'SEE LICENSE IN licenses/README.md',
      description: 'Licensed Tylina fonts for on-demand browser loading', exports: { './package.json': './package.json' },
      files: ['web', 'licenses'] }, null, 2) + '\n')
  }
  await writeFile(join(web, 'resources.js'), `import{createRequire}from'node:module';import{dirname,join}from'node:path';import{fileURLToPath}from'node:url';const r=createRequire(import.meta.url),b=dirname(fileURLToPath(import.meta.url));export const skillsRoot=join(b,'skills');export const webAssetRoots=[join(b,'web'),...${JSON.stringify(packages)}.map(n=>join(dirname(r.resolve(n+'/package.json')),'web'))];\n`)
  await writeFile(join(web, 'resources.d.ts'), 'export declare const skillsRoot: string;\nexport declare const webAssetRoots: string[];\n')
  await writeFile(join(web, 'package.json'), JSON.stringify({ ...metadata, name: 'tylina-web-assets',
    description: 'Compiled Tylina Web editor, WASM, templates and authoring Skills',
    exports: { '.': { types: './resources.d.ts', import: './resources.js' }, './package.json': './package.json' },
    files: ['web', 'skills', 'licenses', 'resources.js', 'resources.d.ts'],
    dependencies: Object.fromEntries(packages.map((name) => [name, FONT_ASSET_VERSION])) }, null, 2) + '\n')
  await writeFile(join(web, 'README.md'), '# Tylina Web resources\n\nPrebuilt editor, WebAssembly runtime, templates and Skills. `webAssetRoots` lists read-only static resource directories, including separately packaged fonts. `skillsRoot` locates authoring Skills. Core sources and source maps are excluded. Browser font URLs are unchanged and remain lazy-loaded.\n')
  console.log(`Split fonts across ${groups.length} bounded packages`)
}
