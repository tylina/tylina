import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

export async function verifyDirectoryHistory({ page, project, history, expect }) {
  const folder = name => page.locator('.workspaceFolderItem').filter({ hasText: name })
  const check = async name => {
    await expect.poll(() => readFile(join(project, name, 'nested/notes.txt'), 'utf8').catch(() => null))
      .toBe('Exact notes\r\n中文')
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
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  await page.getByRole('textbox', { name: 'Rename', exact: true }).fill('collection')
  await page.getByRole('textbox', { name: 'Rename', exact: true }).press('Enter')
  await check('collection')
  await history(false); await check('undo-tree')
  await history(true); await check('collection')
  await folder('collection').dragTo(folder('chapters'))
  await page.getByRole('alertdialog').getByRole('button', { name: 'Move', exact: true }).click()
  await check('chapters/collection')
  await history(false); await check('collection')
  await history(true); await check('chapters/collection')
  if (!await folder('collection').isVisible()) await folder('chapters').click()
  await folder('collection').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(() => stat(join(project, 'chapters/collection')).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  await history(false); await check('chapters/collection')
  await history(true)
  await expect.poll(() => stat(join(project, 'chapters/collection')).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  await history(false); await check('chapters/collection')
}
