import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { savedMain, webMenuAction } from './helpers'

async function openSource(page: Page, source: string) {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  await page.getByTestId('document-input-bridge').waitFor()
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({ name: 'Chapter 1.1.typ', mimeType: 'text/plain', buffer: Buffer.from(source) })
  await expect.poll(() => savedMain(page)).toBe(source)
  await expect(page.locator('.typst-doc').first()).toBeVisible()
}

async function download(page: Page, action: () => Promise<unknown>) {
  const pending = page.waitForEvent('download')
  await action()
  const result = await pending
  return { name: result.suggestedFilename(), bytes: await readFile((await result.path())!) }
}

test('real PDF and multi-page SVG/PNG downloads preserve filenames, focus, source and responsive layouts', async ({ page }) => {
  const source = '#set page(width: 80mm, height: 100mm)\n= First\nUnchanged source.\n#pagebreak()\n= Second'
  await openSource(page, source)
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Export as PPTX', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  const pdf = await download(page, () => webMenuAction(page, 'File', 'Export as PDF'))
  expect(pdf.name).toBe('Chapter 1.1.pdf')
  expect(pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-')
  await webMenuAction(page, 'File', 'Export Tool…')
  const dialog = page.getByRole('dialog', { name: 'Export', exact: true })
  await expect(dialog.locator('[data-export-preview-page]')).toHaveCount(2)
  await expect(dialog.locator('[data-export-action="destination"]')).toHaveCount(0)
  await expect.poll(() => dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true)
  await dialog.locator('[data-export-format="svg"]').click()
  await expect(dialog.locator('[data-export-preview-page]')).toHaveCount(2)
  const archive = await download(page, () => dialog.getByRole('button', { name: 'Download', exact: true }).click())
  expect(archive.name).toBe('Chapter 1.1-svg.zip')
  const files = unzipSync(archive.bytes)
  expect(Object.keys(files)).toEqual(['Chapter 1.1-1.svg', 'Chapter 1.1-2.svg'])
  Object.values(files).forEach((bytes) => expect(new TextDecoder().decode(bytes)).toContain('<svg'))
  await page.screenshot({ path: '../../.benchmarks/web-export.png' })
  await dialog.locator('[data-export-format="png"]').click()
  await dialog.getByLabel('Pages', { exact: true }).fill('2')
  await expect(dialog.locator('[data-export-preview-page]')).toHaveCount(1)
  const png = await download(page, () => dialog.getByRole('button', { name: 'Download', exact: true }).click())
  expect(png.name).toBe('Chapter 1.1-2.png')
  expect([...png.bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  await expect(dialog.getByRole('button', { name: 'Download', exact: true })).toBeInViewport()
  expect(await dialog.getByLabel('Pages', { exact: true }).evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe('rgb(255, 255, 255)')
  await page.screenshot({ path: '../../.benchmarks/web-export-narrow-dark.png' })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: 'Main menu', exact: true })).toBeFocused()
  expect(await savedMain(page)).toBe(source)
})

test('the export tool previews and downloads actual text, query, Eval, HTML, Markdown and TeX results', async ({ page }) => {
  const source = '= Export example\n\nReal exported content.'
  await openSource(page, source)
  await webMenuAction(page, 'File', 'Export Tool…')
  const dialog = page.getByRole('dialog', { name: 'Export', exact: true })
  for (const [format, extension] of [
    ['text', 'txt'],
    ['query', 'json'],
    ['eval', 'json'],
    ['html', 'html'],
    ['markdown', 'md'],
    ['tex', 'tex']
  ]) {
    await dialog.locator(`[data-export-format="${format}"]`).click()
    await expect(dialog.locator('.exportPreviewLoading')).toHaveCount(0)
    const result = await download(page, () => dialog.getByRole('button', { name: 'Download', exact: true }).click())
    expect(result.name).toBe(`Chapter 1.1.${extension}`)
    expect(result.bytes.toString()).toContain('Export example')
    if (format === 'query' || format === 'eval') {
      expect(JSON.parse(result.bytes.toString())).toHaveLength(1)
    }
    if (format === 'html') expect(result.bytes.toString()).toContain('<html')
  }
  expect(await savedMain(page)).toBe(source)
})

test('the Web runtime creates visual and compiler-backed editable PPTX files in workers', async ({ page }) => {
  const source = [
    '#set page(width: 160mm, height: 90mm, margin: 12mm)',
    '= Editable Deck',
    '',
    'Ordinary text remains editable.',
    '',
    '#set par(justify: true)',
    'Compiler-owned justified words stay editable across this intentionally wrapped line without Office spacing guesses.',
    '#set par(justify: false)',
    '',
    '#link(<second>)[Next slide]',
    '',
    '$alpha + beta$',
    '',
    '#place(top + left, dx: 15mm, dy: 60mm, rect(width: 25mm, height: 8mm, fill: rgb("#abcdef")))',
    '#place(top + left, dx: 45mm, dy: 60mm, rect(width: 25mm, height: 8mm, fill: blue, stroke: 1pt + black))',
    '#place(top + left, dx: 80mm, dy: 60mm, block(width: 12mm, height: 8mm, clip: true)[',
    '  #rect(width: 25mm, height: 8mm, fill: red)',
    '])',
    '',
    '#pagebreak()',
    '= Second <second>',
    '',
    '#link((page: 1, x: 0pt, y: 0pt))[Back to first slide]',
    '',
    '#set text(font: "Noto Sans CJK SC", size: 11pt)',
    '#set par(justify: true)',
    '科研写作也需要整段可编辑，并由 PowerPoint 原生重排；编译器负责证明段落归属与可用宽度。',
    '',
    '#set par(justify: false)',
    'First semantic line \\',
    'Second semantic line'
  ].join('\n')
  await openSource(page, source)

  await page.getByRole('button', { name: 'Download', exact: true }).click()
  const quickPptx = page.getByRole('menuitem', { name: 'Export as PPTX', exact: true })
  await expect(quickPptx).toBeVisible()
  const editable = await download(page, () => quickPptx.click())
  expect(editable.name).toBe('Chapter 1.1.pptx')
  const editableFiles = unzipSync(editable.bytes)
  const firstSlide = strFromU8(editableFiles['ppt/slides/slide1.xml'])
  const secondSlide = strFromU8(editableFiles['ppt/slides/slide2.xml'])

  await webMenuAction(page, 'File', 'Export Tool…')
  const dialog = page.getByRole('dialog', { name: 'Export', exact: true })

  const pptx = dialog.locator('[data-export-format="pptx"]')
  await expect(pptx).toHaveCount(1)
  await expect(dialog.locator('[data-export-format="pptx-visual"]')).toHaveCount(0)
  await expect(dialog.locator('[data-export-format="pptx-editable"]')).toHaveCount(0)
  await pptx.click()
  await expect(dialog.locator('[data-export-pptx-mode]')).toHaveValue('editable')
  const summary = dialog.locator('[data-presentation-mode="editable"]')
  await expect(summary).toBeVisible({ timeout: 30_000 })
  await expect(summary).toContainText('Editable shapes: 1')
  await expect(summary).toContainText('Editable links: 2')
  await expect(summary).toContainText(/Vector fallback · Text: \d+ · Shapes: 2/u)

  await dialog.locator('[data-export-pptx-mode]').selectOption('visual')
  await expect(dialog.locator('[data-presentation-mode="visual"]')).toBeVisible()
  const visual = await download(page, () =>
    dialog.getByRole('button', { name: 'Download', exact: true }).click())
  expect(visual.name).toBe('Chapter 1.1.pptx')
  const visualFiles = unzipSync(visual.bytes)
  expect(strFromU8(visualFiles['[Content_Types].xml'])).toContain('presentationml.presentation')
  expect(Object.keys(visualFiles).filter((name) => /^ppt\/slides\/slide\d+\.xml$/u.test(name)))
    .toHaveLength(2)
  expect(Object.keys(visualFiles).some((name) => /^ppt\/media\/image.*\.png$/u.test(name)))
    .toBe(true)

  expect(firstSlide).toContain('Ordinary text remains editable.')
  expect(firstSlide).toContain(
    'Compiler-owned justified words stay editable across this intentionally wrapped line without Office spacing guesses.'
  )
  expect(firstSlide).toContain('<a:pPr algn="just"')
  expect(firstSlide.match(/Compiler-owned/gu)).toHaveLength(1)
  expect(firstSlide).not.toContain('<a:br/>')
  expect(firstSlide).toContain('Editable Typst rectangle')
  expect(firstSlide).toContain('ABCDEF')
  expect(firstSlide).toContain('asvg:svgBlip')
  expect(firstSlide).toContain('ppaction://hlinksldjump')
  expect(secondSlide).toContain('ppaction://hlinksldjump')
  expect(secondSlide).toContain(
    '科研写作也需要整段可编辑，并由 PowerPoint 原生重排；编译器负责证明段落归属与可用宽度。'
  )
  expect(secondSlide.match(/科研写作也需要整段可编辑/gu)).toHaveLength(1)
  expect(secondSlide).toContain('<a:pPr algn="just"')
  expect(secondSlide).toContain('typeface="Noto Sans CJK SC"')
  expect(secondSlide).toContain('<a:t>First semantic line</a:t>')
  expect(secondSlide).toContain('<a:t>Second semantic line</a:t>')
  expect(secondSlide).toContain('<a:br/>')
  expect(strFromU8(editableFiles['ppt/slides/_rels/slide1.xml.rels']))
    .toContain('Target="slide2.xml"')
  expect(strFromU8(editableFiles['ppt/slides/_rels/slide2.xml.rels']))
    .toContain('Target="slide1.xml"')
  const residual = Object.entries(editableFiles).find(([name]) =>
    /^ppt\/media\/typ2pptx-residual-\d+-\d+\.svg$/u.test(name))
  expect(residual).toBeDefined()
  expect(strFromU8(residual![1])).toContain('clip-path=')
  expect(strFromU8(residual![1])).not.toContain('fill="#0074d9"')
  expect(await savedMain(page)).toBe(source)
})
