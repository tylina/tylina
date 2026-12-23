import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, relative, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { FONT_ASSET_VERSION } from './web-resources.mjs'
import { verifyNativeNoticeInventory } from './verify-native-notices.mjs'
const root = fileURLToPath(new URL('../../release/npm/', import.meta.url))
const { version } = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'))
const native = process.argv.includes('--web-only') ? [] : [`native-${process.platform}-${process.arch}`]
const packages = process.argv.includes('--sdk-only') ? ['sdk']
  : ['sdk', 'web-assets', ...native, ...(await readdir(root)).filter((name) => name.startsWith('font-assets-'))]
for (const name of packages) {
  const directory = join(root, name), manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))
  const expectedVersion = name.startsWith('font-assets-') ? FONT_ASSET_VERSION : version
  assert.ok(!manifest.private)
  assert.equal(manifest.publishConfig.access, 'public')
  assert.equal(manifest.version, expectedVersion, `Version drift: ${manifest.name}`)
  assert.equal(manifest.publishConfig.tag, expectedVersion.includes('-alpha.') ? 'alpha' : 'latest')
  let count = 0
  const roots = new Set([...manifest.files, 'package.json', 'README.md', 'LICENSE'])
  if (!name.startsWith('font-assets-')) {
    assert.equal(manifest.license, name.startsWith('native-') ? 'SEE LICENSE IN licenses/README.md' : 'MIT')
    assert.match(await readFile(join(directory, 'LICENSE'), 'utf8'), /MIT License/)
  }
  async function inspect(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const file = join(path, entry.name), local = relative(directory, file)
      assert.ok(roots.has(local.split('/')[0]), `Unapproved publication root: ${local}`)
      assert.ok(!entry.isSymbolicLink(), `Symlink: ${local}`)
      if (entry.isDirectory()) { await inspect(file); continue }
      count++
      assert.ok(!['.map', '.rs', '.tsx'].includes(extname(local)), `Source or map: ${local}`)
      assert.ok(!local.endsWith('.ts') || local.endsWith('.d.ts'), `TypeScript source: ${local}`)
      assert.ok(!['.git', '.npmrc', '.env', 'Cargo.toml', 'Cargo.lock'].includes(entry.name), `Private metadata: ${local}`)
      if (name === 'sdk' && local.endsWith('.d.ts')) {
        const text = await readFile(file, 'utf8'), ast = ts.createSourceFile(local, text, ts.ScriptTarget.Latest)
        for (const statement of ast.statements) {
          const specifier = (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) && statement.moduleSpecifier
          if (specifier && ts.isStringLiteral(specifier)) assert.ok(!specifier.text.startsWith('@tylina/'), `Private type dependency: ${local}`)
        }
      }
      if (['.js', '.mjs', '.css', '.html', '.json'].includes(extname(local)) || local.endsWith('.d.ts')) {
        const text = await readFile(file, 'utf8')
        assert.ok(!text.includes('sourceMappingURL='), `Source map reference: ${local}`)
        assert.ok(!text.includes('-----BEGIN OPENSSH PRIVATE KEY-----'), `Private key: ${local}`)
        assert.ok(!/npm_[A-Za-z0-9]{36,}/u.test(text), `Publisher credential: ${local}`)
      }
    }
  }
  await inspect(directory)
  if (name.startsWith('native-')) await verifyNativeNoticeInventory(directory)
  if (name === 'sdk') {
    const notices = JSON.parse(await readFile(join(directory, 'licenses/dependencies.json'), 'utf8'))
    assert.ok(Array.isArray(notices) && notices.length > 0, 'SDK bundled dependency notices missing')
    for (const dependency of notices) {
      assert.ok(Array.isArray(dependency.notices) && dependency.notices.length > 0,
        `Missing SDK notice: ${dependency.name}@${dependency.version}`)
      for (const file of dependency.notices) {
        assert.equal(file.split(/[\\/]/).length, 1, 'Expected a notice filename')
        assert.ok((await readFile(join(directory, 'licenses', file), 'utf8')).trim(),
          `Empty SDK notice: ${dependency.name}@${dependency.version}`)
      }
    }
    const pending = [join(directory, 'dist/tools.js')]
    const visited = new Set()
    let toolsGraph = ''
    while (pending.length > 0) {
      const file = pending.pop()
      if (visited.has(file)) continue
      visited.add(file)
      const text = await readFile(file, 'utf8')
      toolsGraph += text
      const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest)
      for (const statement of ast.statements) {
        const specifier = (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
          statement.moduleSpecifier
        if (specifier && ts.isStringLiteral(specifier) && specifier.text.startsWith('.')) {
          pending.push(resolve(dirname(file), specifier.text))
        }
      }
    }
    for (const implementation of ['@napi-rs/canvas', 'pdfjs-dist', 'tesseract.js']) {
      assert.ok(!toolsGraph.includes(implementation),
        `The schema-only tools entry includes document implementation: ${implementation}`)
    }
  }
  console.log(`Verified ${manifest.name}@${manifest.version}: ${count} approved files, no core sources or source maps`)
}
