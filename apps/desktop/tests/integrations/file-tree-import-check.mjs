import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Real File objects retain their Electron native path; the drop, confirmation and Undo use production handlers. */
export async function verifyFileTreeImport({ page, project, temporary, history, expect }) {
  const selected = join(temporary, 'import-selection')
  await mkdir(selected)
  const contents = new Map([
    ['imported.txt', Buffer.from('\ufeffImported 中文\r\n')],
    ['imported.png', Buffer.from([0, 255, 128])],
    ['empty.png', Buffer.alloc(0)]
  ])
  for (const [name, bytes] of contents) await writeFile(join(selected, name), bytes)
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'file'; input.multiple = true; input.id = 'native-import-selection'; input.hidden = true
    document.body.append(input)
  })
  const input = page.locator('#native-import-selection')
  await input.setInputFiles([...contents.keys()].map(name => join(selected, name)))
  const drop = () => input.evaluate(input => {
    const transfer = new DataTransfer()
    for (const file of input.files) transfer.items.add(file)
    document.querySelector('[data-workspace-root-drop-zone]').dispatchEvent(new DragEvent('drop', {
      dataTransfer: transfer, bubbles: true, cancelable: true
    }))
  })
  await drop()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Copy', exact: true }).click()
  for (const [name, bytes] of contents) {
    await expect.poll(() => readFile(join(project, name)).catch(() => null)).toEqual(bytes)
    await expect(page.locator('.workspaceFileButton').filter({ hasText: name })).toBeVisible()
  }
  // A real destination collision reports a visible failure without damaging data or blocking history.
  await drop()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Copy', exact: true }).click()
  const failure = page.locator('[data-workspace-entry-error]')
  await expect(failure).toContainText('File operation failed')
  await expect(failure).toContainText('already exists')
  await expect(failure).not.toContainText('invoking remote method')
  await page.screenshot({ path: fileURLToPath(new URL('../../../../.benchmarks/file-import-failure.png', import.meta.url)) })
  for (const [name, bytes] of contents) assert.deepEqual(await readFile(join(project, name)), bytes)
  await failure.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(failure).toHaveCount(0)
  await input.evaluate(input => input.remove())
  await history(false)
  for (const name of contents.keys()) {
    await expect.poll(() => readFile(join(project, name)).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  }
  await history(true)
  for (const [name, bytes] of contents) {
    await expect.poll(() => readFile(join(project, name)).catch(() => null)).toEqual(bytes)
    assert.deepEqual(await readFile(join(selected, name)), bytes)
  }
}
