import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyBundledLicenses } from '../../integrations/npm-sdk/licenses.mjs'

test('SDK notice bundler preserves packaged notices and explicit versioned upstream supplements', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-sdk-notices-'))
  try {
    const destination = join(root, 'out')
    await mkdir(destination)
    const inputs = {}
    const packageFile = async (name, version, license, files) => {
      const path = join(root, name.replace('/', '-'))
      await mkdir(path)
      await writeFile(join(path, 'package.json'), JSON.stringify({ name, version, license }))
      await writeFile(join(path, 'index.js'), '')
      for (const [file, content] of Object.entries(files)) await writeFile(join(path, file), content)
      inputs[join(path, 'index.js')] = {}
    }
    await packageFile('ordinary-mit', '1.0.0', 'MIT', { 'LICENSE-MIT': 'License text', 'NOTICE.txt': 'Notice text' })
    await packageFile('isarray', '1.0.0', 'MIT', { 'README.md': '## License\nCopyright test' })
    await packageFile('@resvg/resvg-wasm', '2.6.2', 'MPL-2.0', { 'README.md': '## License\nCopyright test' })
    await packageFile('tr46', '0.0.3', 'MIT', {})
    await copyBundledLicenses({ inputs }, destination)
    const notices = JSON.parse(await readFile(join(destination, 'dependencies.json'), 'utf8'))
    const get = name => notices.find(item => item.name === name)
    assert.deepEqual(get('ordinary-mit').notices, ['ordinary-mit@1.0.0-LICENSE-MIT', 'ordinary-mit@1.0.0-NOTICE.txt'])
    assert.match(await readFile(join(destination, get('isarray').notices[0]), 'utf8'), /Copyright test/)
    assert.equal(get('@resvg/resvg-wasm').notices.length, 2)
    assert.match(get('@resvg/resvg-wasm').upstreamSource, /9ca0584/)
    assert.match(await readFile(join(destination, get('tr46').notices[0]), 'utf8'), /Copyright \(c\) 2016 Sebastian Mayr/)
    assert.match(get('tr46').upstreamNotice, /3a6f297/)
    await packageFile('new-unknown-dependency', '1.0.0', 'MIT', {})
    await assert.rejects(copyBundledLicenses({ inputs }, destination), /Missing bundled license notice for new-unknown-dependency@1.0.0/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
