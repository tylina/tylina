import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { savedMain, webMenuAction } from './helpers'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  await page.getByTestId('document-input-bridge').waitFor()
})

test('imports semantic HTML through real compilation into the captured Source selection with exact Undo and focus', async ({ page }) => {
  const input = page.getByTestId('document-input-bridge')
  await input.focus(); await page.keyboard.insertText('Alpha Beta')
  await expect.poll(() => savedMain(page)).toBe('Alpha Beta')
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 170, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight')
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  const raw = dialog.getByRole('textbox', { name: 'Content to import' })
  await expect(raw).toBeFocused()
  const toolbar = (await dialog.locator('.contentImportSourceToolbar').boundingBox())!
  const pane = (await dialog.locator('.contentImportSourcePane').boundingBox())!
  const inputBounds = (await raw.boundingBox())!
  expect(inputBounds.y).toBeCloseTo(toolbar.y + toolbar.height, 0)
  expect(inputBounds.height).toBeGreaterThan(pane.height * 0.8)
  await raw.fill('<strong>Imported 世界</strong>')
  await dialog.getByRole('combobox', { name: 'Format', exact: true }).selectOption('html')
  await expect(dialog.locator('.editorToolPreviewPages img').first()).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await dialog.getByRole('tab', { name: 'Source', exact: true }).click()
  const converted = (await dialog.locator('.contentImportConvertedSource').textContent())!
  expect(converted).toContain('Imported 世界')
  expect(converted).not.toContain('<strong>')
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => savedMain(page)).toBe(`${converted} Beta`)
  await webMenuAction(page, 'Edit', 'Undo')
  await expect.poll(() => savedMain(page)).toBe('Alpha Beta')
  await webMenuAction(page, 'Edit', 'Redo')
  await expect.poll(() => savedMain(page)).toBe(`${converted} Beta`)
  await page.reload()
  await expect.poll(() => savedMain(page)).toBe(`${converted} Beta`)
})

test('keeps real clipboard representations, keyboard focus and errors usable in a narrow dark import dialog', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('tylina.theme', 'dark'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 390, height: 844 })
  const input = page.getByTestId('document-input-bridge')
  await input.focus()
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  const raw = dialog.getByRole('textbox', { name: 'Content to import' })
  await expect(raw).toBeFocused()
  // This is the browser's standard paste event boundary, without Clipboard.read permission.
  await raw.evaluate((element) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'Clipboard heading')
    data.setData('text/html', '<h1>Clipboard heading</h1>')
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  })
  await expect(dialog.locator('.contentImportSourceTabButton')).toHaveCount(2)
  await expect(raw).toHaveValue('<h1>Clipboard heading</h1>')
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  expect(await dialog.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  const format = dialog.getByRole('combobox', { name: 'Format', exact: true })
  const bounds = await format.boundingBox()
  const sourceBounds = await raw.boundingBox()
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(sourceBounds!.y)
  await dialog.getByRole('button', { name: 'Insert', exact: true }).focus()
  await page.keyboard.press('Tab')
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  await raw.fill('#let broken = (')
  await dialog.getByRole('combobox', { name: 'Format', exact: true }).selectOption('typst')
  await expect(dialog.locator('.contentImportStatus-error')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled()
  await page.screenshot({ path: '../../.benchmarks/web-content-import-narrow.png' })
  await raw.focus(); await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(input).toBeFocused()
  expect(await savedMain(page)).toBe('')
})

test('imports Markdown, TeX, MathML, Typst and plain files through their real parsers without changing source on cancellation', async ({ page }) => {
  for (const [name, source] of [
    ['notes.md', '# Imported\n\nA **bold** paragraph with $x^2$.'],
    ['notes.tex', '\\section{Imported}\nA \\textbf{bold} paragraph with $x^2$.'],
    ['notes.mml', '<math xmlns="http://www.w3.org/1998/Math/MathML"><mfrac><mi>x</mi><mn>2</mn></mfrac></math>'],
    ['notes.typ', '= Imported\n\nChinese 中文 $x^2$'],
    ['notes.txt', 'Imported plain text.']
  ]) {
    await webMenuAction(page, 'File', 'Import Content…')
    const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
    await dialog.locator('input[type="file"]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(source) })
    await expect(dialog.getByRole('textbox', { name: 'Content to import' })).toHaveValue(source)
    await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
    await expect(dialog.locator('.editorToolPreviewPages img').first()).toBeVisible()
    await dialog.getByRole('tab', { name: 'Source', exact: true }).click()
    expect((await dialog.locator('.contentImportConvertedSource').textContent())?.length).toBeGreaterThan(0)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(await savedMain(page)).toBe('')
  }
})

test('imports a real DOCX through the portable worker and the existing Typst preview pipeline', async ({ page }) => {
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'research-plan.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(createDocx())
  })

  const report = dialog.locator('[data-source-format="docx"]')
  await expect(report).toBeVisible({ timeout: 20_000 })
  await expect(report).toContainText('DOCX')
  await expect(report).toContainText('characters')
  await expect(dialog.getByRole('textbox', { name: 'Content to import' })).toHaveValue(
    /# Research Plan/u
  )
  await expect(dialog.getByRole('combobox', { name: 'Format', exact: true })).toHaveValue(
    'markdown'
  )
  await expect(dialog.locator('.editorToolPreviewPages img').first()).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect.poll(() => savedMain(page)).toBe('')
})

test('reports image-only PDF pages as requiring OCR instead of silently importing nothing', async ({ page }) => {
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'scan.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(createPdf(''))
  })

  const report = dialog.locator('[data-source-format="pdf"]')
  await expect(report).toBeVisible({ timeout: 20_000 })
  await expect(report).toContainText('require OCR')
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled()
  await dialog.getByRole('textbox', { name: 'Content to import' }).fill('Manual transcription')
  await expect(report).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await page.keyboard.press('Escape')
})

test('recognizes a real image-only PDF locally with the bundled Web OCR runtime', async ({ page }) => {
  test.setTimeout(120_000)
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const jpeg = Buffer.from(await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 1_200
    canvas.height = 420
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#111111'
    context.font = 'bold 86px Arial, sans-serif'
    context.fillText('Tylina OCR works', 96, 245)
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      (value) => value ? resolve(value) : reject(new Error('Unable to encode OCR fixture')),
      'image/jpeg',
      0.94
    ))
    return [...new Uint8Array(await blob.arrayBuffer())]
  }))
  const scannedPdf = Buffer.from(createJpegPdf(jpeg, 1_200, 420))

  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'scanned-note.pdf',
    mimeType: 'application/pdf',
    buffer: scannedPdf
  })

  const report = dialog.locator('[data-source-format="pdf"]')
  await expect(report).toContainText('require OCR', { timeout: 20_000 })
  await page.screenshot({ path: '../../.benchmarks/web-content-import-ocr-prompt.png' })
  await report.getByRole('button', { name: 'Recognize scanned pages', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: 'Content to import' })).toHaveValue(
    /Tylina OCR works/iu,
    { timeout: 90_000 }
  )
  await expect(report).toContainText('tesseract.js 7.0.0')
  await expect(report).not.toContainText('require OCR')
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await page.screenshot({ path: '../../.benchmarks/web-content-import-ocr.png' })
  await page.keyboard.press('Escape')

  await webMenuAction(page, 'File', 'Import Content…')
  const cancelledDialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  await cancelledDialog.locator('input[type="file"]').setInputFiles({
    name: 'cancelled-scan.pdf',
    mimeType: 'application/pdf',
    buffer: scannedPdf
  })
  const cancelledReport = cancelledDialog.locator('[data-source-format="pdf"]')
  await expect(cancelledReport).toContainText('require OCR')
  await cancelledReport.getByRole('button', { name: 'Recognize scanned pages', exact: true }).click()
  await expect(cancelledDialog.locator('.contentImportSourcePane')).toHaveAttribute('aria-busy', 'true')
  await page.keyboard.press('Escape')
  await expect(cancelledDialog).toBeHidden()
  await expect(page.getByTestId('document-input-bridge')).toBeFocused()
  await page.waitForTimeout(750)
  expect(pageErrors).toEqual([])
})

test('reads the real browser clipboard only from the explicit clipboard action', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
    'text/plain': new Blob(['A real clipboard'], { type: 'text/plain' }),
    'text/html': new Blob(['<p>A <strong>real clipboard</strong></p>'], { type: 'text/html' })
  })]))
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  await dialog.getByRole('button', { name: 'Paste clipboard contents', exact: true }).click()
  await expect(dialog.locator('.contentImportSourceTabButton')).toHaveCount(2)
  // The native clipboard may add a document envelope; retain it with the exact supplied fragment.
  await expect.poll(() => dialog.getByRole('textbox', { name: 'Content to import' }).inputValue())
    .toContain('<p>A <strong>real clipboard</strong></p>')
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await page.screenshot({ path: '../../.benchmarks/web-content-import-desktop.png' })
  await page.keyboard.press('Escape')
  expect(await savedMain(page)).toBe('')
})

test('delayed and unreadable files preserve newer import input and can recover through real compilation', async ({ page }) => {
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = async function () {
      if (this.name === 'delayed.md') await new Promise<void>((resolve) => { Object.assign(window, { finishImportRead: resolve }) })
      return read.call(this)
    }
  })
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  const raw = dialog.getByRole('textbox', { name: 'Content to import' })
  const file = dialog.locator('input[type="file"]')
  await file.setInputFiles({ name: 'delayed.md', mimeType: 'text/plain', buffer: Buffer.from('Older contents') })
  await expect(dialog.locator('.contentImportSourcePane')).toHaveAttribute('aria-busy', 'true')
  await raw.fill('Keep the original tab.')
  await dialog.getByRole('button', { name: 'New source', exact: true }).click()
  await raw.fill('Keep the new tab.')
  await page.evaluate(() => Reflect.get(window, 'finishImportRead')())
  await expect(raw).toHaveValue('Keep the new tab.')
  await expect(dialog.locator('.contentImportSourceTabButton')).toHaveCount(2)
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await file.setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from([0xc0, 0xaf]) })
  await expect(dialog.getByRole('alert')).toContainText('UTF-8')
  await expect(raw).toHaveValue('Keep the new tab.')
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled()
  await page.setViewportSize({ width: 390, height: 844 })
  const alert = (await dialog.getByRole('alert').boundingBox())!, input = (await raw.boundingBox())!
  expect(alert.y + alert.height).toBeLessThanOrEqual(input.y)
  expect(input.height).toBeGreaterThan(30)
  await page.screenshot({ path: '../../.benchmarks/web-content-import-read-error.png' })
  await raw.fill('Recovered source.')
  await dialog.getByRole('combobox', { name: 'Format', exact: true }).selectOption('typst')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect.poll(() => savedMain(page)).toBe('Recovered source.')
})

function createDocx(): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'
    ),
    'word/document.xml': strToU8(`<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:r><w:t>Research Plan</w:t></w:r></w:p>
          <w:p><w:r><w:t>Evidence before claims.</w:t></w:r></w:p>
        </w:body>
      </w:document>`)
  }, { level: 6 })
}

function createPdf(text: string): Uint8Array {
  const escaped = text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)')
  const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]
  let source = '%PDF-1.4\n'
  const offsets = [0]
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(new TextEncoder().encode(source).byteLength)
    source += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`
  }
  const xref = new TextEncoder().encode(source).byteLength
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  source += offsets.slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('')
  source += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(source)
}

function createJpegPdf(jpeg: Buffer, width: number, height: number): Uint8Array {
  const content = Buffer.from(`q 600 0 0 ${Math.round(600 * height / width)} 0 0 cm /Scan Do Q`)
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 ${Math.round(600 * height / width)}] /Resources << /XObject << /Scan 5 0 R >> >> /Contents 4 0 R >>`),
    Buffer.concat([
      Buffer.from(`<< /Length ${content.byteLength} >>\nstream\n`),
      content,
      Buffer.from('\nendstream')
    ]),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.byteLength} >>\nstream\n`),
      jpeg,
      Buffer.from('\nendstream')
    ])
  ]
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xff\xff\xff\xff\n', 'latin1')]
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
      .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
      .join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  ))
  return new Uint8Array(Buffer.concat(chunks))
}
