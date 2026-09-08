import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function createDirectoryHistoryFixture(project) {
  await mkdir(join(project, 'chapters'))
  await mkdir(join(project, 'undo-tree/nested'), { recursive: true })
  await mkdir(join(project, 'undo-tree/empty'))
  await chmod(join(project, 'undo-tree'), 0o770)
  await chmod(join(project, 'undo-tree/nested'), 0o750)
  await chmod(join(project, 'undo-tree/empty'), 0o700)
  await writeFile(join(project, 'undo-tree/nested/notes.txt'), 'Exact notes\r\n中文')
  await writeFile(join(project, 'undo-tree/nested/data.bin'), Buffer.from([0, 255, 128, 13, 10]))
  await writeFile(join(project, 'undo-tree/empty.bin'), Buffer.alloc(0))
  await chmod(join(project, 'undo-tree/nested/notes.txt'), 0o750)
  await chmod(join(project, 'undo-tree/nested/data.bin'), 0o700)
  await chmod(join(project, 'undo-tree/empty.bin'), 0o600)
}

export async function verifyDirectoryHistory({ page, project, history, expect, persist }) {
  const folder = name => page.locator('.workspaceFolderItem').filter({ hasText: name })
  const check = async name => {
    await expect.poll(() => readFile(join(project, name, 'nested/notes.txt'), 'utf8').catch(() => null))
      .toBe('Exact notes\r\n中文')
    // Content can exist before the batch finishes restoring directory permissions.
    await persist()
    assert.deepEqual(await readFile(join(project, name, 'nested/data.bin')), Buffer.from([0, 255, 128, 13, 10]))
    assert.equal((await readFile(join(project, name, 'empty.bin'))).length, 0)
    assert.equal((await stat(join(project, name, 'nested/notes.txt'))).mode & 0o777, 0o750)
    assert.equal((await stat(join(project, name, 'nested/data.bin'))).mode & 0o777, 0o700)
    assert.equal((await stat(join(project, name, 'empty.bin'))).mode & 0o777, 0o600)
    assert.ok((await stat(join(project, name, 'empty'))).isDirectory())
    assert.equal((await stat(join(project, name))).mode & 0o777, 0o770)
    assert.equal((await stat(join(project, name, 'nested'))).mode & 0o777, 0o750)
    assert.equal((await stat(join(project, name, 'empty'))).mode & 0o777, 0o700)
  }
  await folder('undo-tree').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /^(Rename|重命名)$/ }).click()
  await page.getByRole('textbox', { name: /^(Rename|重命名)$/ }).fill('collection')
  await page.getByRole('textbox', { name: /^(Rename|重命名)$/ }).press('Enter')
  await check('collection')
  await history(false); await check('undo-tree')
  await history(true); await check('collection')
  await folder('collection').dragTo(folder('chapters'))
  await page.getByRole('alertdialog').getByRole('button', { name: /^(Move|移动)$/ }).click()
  await check('chapters/collection')
  await history(false); await check('collection')
  await history(true); await check('chapters/collection')
  if (!await folder('collection').isVisible()) await folder('chapters').click()
  await folder('collection').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /^(Delete|删除)$/ }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: /^(Delete|删除)$/ }).click()
  await expect.poll(() => stat(join(project, 'chapters/collection')).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  await history(false); await check('chapters/collection')
  await history(true)
  await expect.poll(() => stat(join(project, 'chapters/collection')).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  await history(false); await check('chapters/collection')
}
