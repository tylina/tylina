import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { stageDesktopNativeNotices, verifyDesktopNativeNotices } from '../../scripts/desktop-native-notices.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'desktop-notices-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const npmPath = join(root, 'npm')
  const desktopPath = join(root, 'desktop')
  await mkdir(join(npmPath, 'runtime'), { recursive: true })
  await mkdir(join(npmPath, 'licenses/notices'), { recursive: true })
  await mkdir(desktopPath)
  const text = 'Synthetic notice fixture'
  const sha256 = createHash('sha256').update(text).digest('hex')
  const notice = { sha256, file: `notices/${sha256}.txt`, kind: 'notice', sourcePath: 'LICENSE' }
  await writeFile(join(npmPath, 'licenses', notice.file), text)
  await writeFile(join(npmPath, 'LICENSE'), 'Fixture first-party license')
  await writeFile(join(npmPath, 'LICENSE-tinymist'), 'Fixture Tinymist license')
  const executables = ['tinymist', 'tylina-tinymist']
  for (const name of executables) {
    await writeFile(join(npmPath, 'runtime', name + '.exe'), name)
    await writeFile(join(desktopPath, name + '.exe'), name)
  }
  const inventory = {
    schemaVersion: 1, target: 'test-fixture', sourceRevisions: { core: 'a'.repeat(40), tinymist: 'b'.repeat(40) },
    sourceTreesClean: true,
    roots: executables.map(executable => ({ executable, lockSha256: 'a'.repeat(64), resolvedCount: 1 })),
    packages: [{ name: 'fixture-notice', version: '1.0.0', origin: 'fixture', license: 'MIT', executables, notices: [notice], reviewReasons: [] }]
  }
  const inventoryPath = join(npmPath, 'licenses/dependencies.json')
  await writeFile(inventoryPath, JSON.stringify(inventory))
  return { npmPath, desktopPath, notice, inventory, inventoryPath }
}

test('stages matching notices and validates the packaged copies', async t => {
  const { npmPath, desktopPath, notice } = await fixture(t)
  await stageDesktopNativeNotices(npmPath, desktopPath, { platform: 'win32' })
  await verifyDesktopNativeNotices(npmPath, desktopPath)
  await rm(join(desktopPath, 'licenses', notice.file))
  await assert.rejects(verifyDesktopNativeNotices(npmPath, desktopPath), { code: 'ENOENT' })
})

test('rejects the wrong desktop runtime before staging notices', async t => {
  const { npmPath, desktopPath } = await fixture(t)
  await writeFile(join(desktopPath, 'tinymist.exe'), 'wrong fixture')
  await assert.rejects(stageDesktopNativeNotices(npmPath, desktopPath, { platform: 'win32' }), /does not match reviewed npm build/)
})

test('rejects modified packaged notices', async t => {
  const { npmPath, desktopPath } = await fixture(t)
  await stageDesktopNativeNotices(npmPath, desktopPath, { platform: 'win32' })
  await writeFile(join(desktopPath, 'LICENSE-tinymist'), 'different')
  await assert.rejects(verifyDesktopNativeNotices(npmPath, desktopPath), /Desktop native notice mismatch/)
})

test('does not allow staging an unreviewed native inventory', async t => {
  const { npmPath, desktopPath, inventory, inventoryPath } = await fixture(t)
  inventory.sourceTreesClean = false
  await writeFile(inventoryPath, JSON.stringify(inventory))
  await assert.rejects(stageDesktopNativeNotices(npmPath, desktopPath, { platform: 'win32' }), /notice\/source review is incomplete/)
})
