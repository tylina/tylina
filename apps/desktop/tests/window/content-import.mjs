import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-content-import-window-'))
const main = join(temporary, 'Import.typ')
const source = 'Original document.'
await writeFile(main, source)
let app
try {
  app = await electron.launch({ executablePath: electronPath, args: [join(root, 'apps/desktop'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') } })
  const page = await app.firstWindow()
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  const menu = (label) => app.evaluate(({ Menu }, label) => {
    const visit = (menu) => {
      for (const item of menu.items) {
        if (item.label === label) { item.click(); return true }
        if (item.submenu && visit(item.submenu)) return true
      }
    }
    if (!visit(Menu.getApplicationMenu())) throw new Error(`Native menu unavailable: ${label}`)
  }, label)
  await app.evaluate(({ clipboard }) => clipboard.write({ text: 'Native clipboard', html: '<p><strong>Native clipboard</strong></p>' }))
  await menu('Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  const input = dialog.getByRole('textbox', { name: 'Content to import' })
  await expect(input).toBeFocused()
  const toolbar = await dialog.locator('.contentImportSourceToolbar').boundingBox()
  const pane = await dialog.locator('.contentImportSourcePane').boundingBox()
  const inputBounds = await input.boundingBox()
  expect(inputBounds.y).toBeCloseTo(toolbar.y + toolbar.height, 0)
  expect(inputBounds.height).toBeGreaterThan(pane.height * 0.8)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V')
  await expect(dialog.locator('.contentImportSourceTabButton')).toHaveCount(2)
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled({ timeout: 30_000 }).catch(async (error) => {
    console.error(await dialog.innerText())
    await page.screenshot({ path: join(root, '.benchmarks/electron-content-import-error.png') })
    throw error
  })
  await expect(dialog.locator('.editorToolPreviewPages img').first()).toBeVisible()
  await page.screenshot({ path: join(root, '.benchmarks/electron-content-import-dialog.png') })
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect.poll(() => readFile(main, 'utf8')).toContain('Native clipboard')
  const inserted = await readFile(main, 'utf8')
  expect(inserted).toContain(source)
  await menu('Undo')
  await expect.poll(() => readFile(main, 'utf8')).toBe(source)
  await menu('Redo')
  await expect.poll(() => readFile(main, 'utf8')).toBe(inserted)

  const jpeg = Buffer.from(await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 420
    const context = canvas.getContext('2d')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#111111'
    context.font = 'bold 86px Arial, sans-serif'
    context.fillText('Tylina OCR works', 96, 245)
    const blob = await new Promise((resolve, reject) => canvas.toBlob(
      value => value ? resolve(value) : reject(new Error('Unable to encode OCR fixture')),
      'image/jpeg',
      0.94
    ))
    return [...new Uint8Array(await blob.arrayBuffer())]
  }))
  await menu('Import Content…')
  const ocrDialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  await ocrDialog.locator('input[type="file"]').setInputFiles({
    name: 'scanned-note.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(createJpegPdf(jpeg, 1200, 420))
  })
  const report = ocrDialog.locator('[data-source-format="pdf"]')
  await expect(report).toContainText('require OCR', { timeout: 30_000 })
  await report.getByRole('button', { name: 'Recognize scanned pages', exact: true }).click()
  await expect(ocrDialog.getByRole('textbox', { name: 'Content to import' })).toHaveValue(
    /Tylina OCR works/iu,
    { timeout: 90_000 }
  )
  await expect(report).toContainText('tesseract.js 7.0.0')
  await page.screenshot({ path: join(root, '.benchmarks/electron-content-import-ocr.png') })
  await page.keyboard.press('Escape')
  await expect.poll(() => readFile(main, 'utf8')).toBe(inserted)
  await page.screenshot({ path: join(root, '.benchmarks/electron-content-import.png') })
  console.log('PASS: native clipboard, local OCR, actual compilation, focus, insertion, autosave and Undo/Redo')
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}

function createJpegPdf(jpeg, width, height) {
  const pageHeight = Math.round(600 * height / width)
  const content = Buffer.from(`q 600 0 0 ${pageHeight} 0 0 cm /Scan Do Q`)
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 ${pageHeight}] /Resources << /XObject << /Scan 5 0 R >> >> /Contents 4 0 R >>`),
    streamObject(content),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.byteLength} >>\nstream\n`),
      jpeg,
      Buffer.from('\nendstream')
    ])
  ]
  const chunks = [Buffer.from('%PDF-1.4\n%\xff\xff\xff\xff\n', 'latin1')]
  const offsets = [0]
  let length = chunks[0].byteLength
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(length)
    const object = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      objects[index],
      Buffer.from('\nendobj\n')
    ])
    chunks.push(object)
    length += object.byteLength
  }
  const xref = length
  chunks.push(Buffer.from(
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1)
      .map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`)
      .join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  ))
  return new Uint8Array(Buffer.concat(chunks))
}

function streamObject(contents) {
  return Buffer.concat([
    Buffer.from(`<< /Length ${contents.byteLength} >>\nstream\n`),
    contents,
    Buffer.from('\nendstream')
  ])
}
