import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import { createEditablePptx, createResvgWasmRasterizer } from '@typ2pptx/core'
import {
  createWorkspaceState,
  type PresentationExportModel,
  type PresentationTextElement
} from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'
import { DOMParser } from '@xmldom/xmldom'
import { strFromU8, unzipSync, type Unzipped } from 'fflate'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

const repoRootPath = resolve(import.meta.dirname, '../../..')
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR ?? resolve(
  repoRootPath,
  `target/debug/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`
)
const transparentPng =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

const upstreamFixtures = [
  ['code', 'integrations/typ2pptx/tests/typ_sources/code_block_test.typ'],
  ['inline-math', 'integrations/typ2pptx/tests/typ_sources/inline_math_test.typ'],
  ['math', 'integrations/typ2pptx/tests/typ_sources/math_test.typ'],
  ['upstream-images', 'integrations/typ2pptx/tests/typ_sources/image_test.typ'],
  ['shapes', 'integrations/typ2pptx/tests/typ_sources/shapes_test.typ'],
  ['alignment', 'integrations/typ2pptx/tests/typ_sources/alignment_test.typ']
] as const

let client: ReturnType<typeof createTinymistSidecarClient>

beforeAll(() => {
  client = createTinymistSidecarClient({
    command: sidecarCommand,
    args: ['--serve'],
    cwd: repoRootPath
  })
})

afterAll(() => client.dispose())

describe.sequential('real compiler to portable editable PPTX acceptance', () => {
  test.each(upstreamFixtures)(
    'keeps the upstream typ2pptx %s fixture structurally editable',
    async (fixtureName, relativePath) => {
      const result = await compileFixture(fixtureName, relativePath)
      assertValidDeck(result.model, result.files)
      const text = editableText(result.model).map((element) => element.text).join('')

      if (fixtureName === 'code') {
        const rawRuns = editableText(result.model)
          .filter((element) => element.textBox?.paragraphId.startsWith('raw-'))
        const rawContainers = new Set(rawRuns.map((element) => element.textBox!.paragraphId))

        expect(text).toContain('hello')
        expect(text).toContain('println')
        expect(rawContainers.size).toBe(3)
        expect(rawRuns.every((element) => element.textBox !== null)).toBe(true)
        expect(result.slideXml).toContain('hello')
        expect(result.slideXml).toContain('println')
        expect(result.slideXml).toContain('<a:br/>')
        expect(slideXml(result.files, 3)).toContain('<a:br/><a:br/>')
        expect(result.slideXml.match(/Editable Typst text/gu)?.length ?? 0)
          .toBeLessThan(editableText(result.model).length)
      }
      if (fixtureName === 'inline-math') {
        const mathRuns = editableText(result.model)
          .filter((element) => element.fontFamily === 'Cambria Math')

        expect(mathRuns.length).toBeGreaterThan(0)
        expect(mathRuns.every((element) =>
          element.textBox?.paragraphId.startsWith('paragraph-'))).toBe(true)
        expect(result.slideXml).toContain('Cambria Math')
      }
      if (fixtureName === 'math') {
        expect(vectorGroupCount(result.model)).toBeGreaterThan(0)
        expect(result.artifact.nativeVectorShapeCount).toBeGreaterThan(0)
        expect(result.slideXml).toContain('Typst math')
        expect(result.slideXml).toContain('Typst math hit area')
      }
      if (fixtureName === 'upstream-images') {
        expect(result.model.pages.flatMap((page) => page.elements)
          .filter((element) => element.kind === 'image').length).toBeGreaterThan(0)
        expect(result.slideXml).toContain('Editable Typst image')
        expect(Object.keys(result.files).some((name) => name.startsWith('ppt/media/'))).toBe(true)
      }
      if (fixtureName === 'shapes') {
        expect(result.artifact.nativeVectorShapeCount).toBeGreaterThan(0)
        expect(result.slideXml).toContain('<a:gradFill')
      }
      if (fixtureName === 'alignment') {
        expect(result.slideXml).toContain('algn="ctr"')
        expect(result.slideXml).toContain('algn="r"')
        expect(result.slideXml).toContain('algn="just"')
      }
    },
    120_000
  )

  test('exports a coherent image showcase without intermediate reveal pages', async () => {
    const result = await compileFixture(
      'images',
      'tests/fixtures/presentation/images-showcase.typ'
    )

    assertValidDeck(result.model, result.files)
    expect(result.model.pages).toHaveLength(1)
    expect(result.model.pages[0]!.elements
      .filter((element) => element.kind === 'image')).toHaveLength(2)
    expect(result.slideXml).toContain('Raster and vector images')
    expect(result.slideXml).toContain('PNG')
    expect(result.slideXml).toContain('SVG')
    expect(result.slideXml.match(/Editable Typst image/gu)).toHaveLength(2)
  }, 120_000)

  test('keeps a complex equation atomic when any part requires vector fallback', async () => {
    const result = await compileSource('interleaved-inline-math', [
      '#set page(width: 240pt, height: 135pt, margin: 12pt)',
      'Complexity: $O(log n)$ time.'
    ].join('\n'))

    assertValidDeck(result.model, result.files)
    const equationText = editableText(result.model)
      .filter((element) => element.textBox?.paragraphId.startsWith('equation-'))
    expect(equationText).toHaveLength(0)
    expect(result.model.pages[0]!.vectorGroups).toHaveLength(1)
    expect(result.model.fallbackTextCount).toBeGreaterThan(0)
    expect(result.slideXml).toContain('Typst math')
    expect(textObjectContents(result.slideXml).some((text) => text.includes('log'))).toBe(false)
  }, 120_000)

  test('writes one text object for source-owned runs split only by font fallback', async () => {
    const result = await compileSource('font-fallback-title', [
      '#set page(width: 360pt, height: 200pt, margin: 20pt)',
      '#set text(font: ("New Computer Modern", "DejaVu Sans Mono"), size: 18pt)',
      '#let card(title) = block[#text(weight: "bold", title)]',
      '#card([Sakura Blossom / ກ])'
    ].join('\n'))

    assertValidDeck(result.model, result.files)
    const titleRuns = editableText(result.model)
      .filter((element) => element.text.includes('Sakura') || element.text.includes('ກ'))
    const textBoxIds = new Set(titleRuns.map((element) => element.textBox?.id))
    const titleObjects = textObjectContents(result.slideXml)
      .filter((text) => text.includes('Sakura'))

    expect(titleRuns.length).toBeGreaterThanOrEqual(2)
    expect(textBoxIds.size).toBe(1)
    expect(titleObjects).toEqual(['Sakura Blossom / ກ'])
  }, 120_000)

  test('exports the complex Touying corpus through the same browser-portable writer', async () => {
    const result = await compileFixture(
      'touying-complex',
      'tests/fixtures/performance/touying-complex.typ'
    )
    const proofPage = result.model.pages.find((page) => editableText(page)
      .some((element) => element.text.includes('Suppose to the contrary')))
    expect(proofPage).toBeDefined()
    const proofText = editableText(proofPage!)
    const proofStart = proofText.find((element) => element.text === 'Proof')!.paintOrder
    const proofEnd = proofText.find((element) => element.text === ', a ')!.paintOrder
    const proofRuns = proofText.filter((element) =>
      element.paintOrder >= proofStart && element.paintOrder <= proofEnd)
    const proofParagraphs = new Set(proofRuns
      .map((element) => element.textBox?.paragraphId)
      .filter((value): value is string => Boolean(value)))

    expect(proofRuns.length).toBeGreaterThan(10)
    expect(proofRuns.every((element) => element.textBox !== null)).toBe(true)
    expect(proofParagraphs.size).toBe(1)
    expect([...proofParagraphs][0]).toMatch(/^paragraph-/u)
    const proofObject = textObjectContents(slideXml(
      result.files,
      proofPage!.pageIndex + 1
    )).find((text) => text.includes('Suppose to the contrary'))
    const proofSlideXml = slideXml(result.files, proofPage!.pageIndex + 1)
    expect(proofObject).toContain('of all primes. Set ')
    expect(proofObject).toContain(', a ')
    expect(proofPage!.background).toEqual({ kind: 'solid', color: '#ffffff' })
    expect(proofSlideXml).toContain('<p:bg><p:bgPr><a:solidFill>')
    expect(hasPageSizedSelectableShape(proofSlideXml, proofPage!.width, proofPage!.height))
      .toBe(false)

    assertValidDeck(result.model, result.files)
    expect(result.model.pages.length).toBeGreaterThan(10)
    expect(result.model.editableTextCount).toBeGreaterThan(20)
    expect(result.artifact.nativeVectorShapeCount).toBeGreaterThan(0)
    expect(result.slideXml).toContain('Prime numbers')
    expect(result.slideXml).toContain('Typst math')
  }, 180_000)

  test('preserves compiler-owned RTL and hanging-indent decisions in OOXML', async () => {
    const result = await compileFixture(
      'rtl-hanging',
      'tests/fixtures/presentation/editable-acceptance.typ'
    )
    assertValidDeck(result.model, result.files)

    const rtlRuns = editableText(result.model.pages[0]!)
      .filter((element) => element.rtl)
    expect(rtlRuns.length).toBeGreaterThan(0)
    expect(rtlRuns.every((element) => element.textBox === null)).toBe(true)
    expect(slideXml(result.files, 1)).toContain('<a:pPr rtl="1"')

    const hangingLines = editableText(result.model.pages[1]!)
      .filter((element) => element.text.includes('hanging') || element.text.includes('compiler'))
    expect(hangingLines.length).toBeGreaterThanOrEqual(2)
    expect(hangingLines.every((element) => element.textBox === null)).toBe(true)
    expect(new Set(hangingLines.map((element) => Math.round(element.x))).size)
      .toBeGreaterThan(1)
    expect(slideXml(result.files, 2).match(/Editable Typst text/gu)?.length)
      .toBeGreaterThanOrEqual(2)
  }, 120_000)

  test('retains SVG effects and markers faithfully while ordinary shapes remain editable', async () => {
    let rasterizations = 0
    let rasterizedSvg = ''
    let rasterizedPng = ''
    const wasm = await readFile(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm'))
    const rasterize = createResvgWasmRasterizer(wasm)
    const model: PresentationExportModel = {
      pages: [{
        pageIndex: 0,
        width: 320,
        height: 180,
        fallbackLayers: [{
          kind: 'fallback',
          paintOrder: 0,
          svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
            <defs>
              <filter id="shadow"><feDropShadow dx="3" dy="4" stdDeviation="2"
                flood-color="#334455" flood-opacity="0.6"/></filter>
              <filter id="glow"><feGaussianBlur stdDeviation="3"/></filter>
              <marker id="arrow" markerWidth="3" markerHeight="3" viewBox="0 0 10 10"
                refX="10" refY="5" orient="auto">
                <path d="M 0 0 L 10 5 L 0 10 Z" fill="context-stroke"/>
              </marker>
            </defs>
            <rect x="20" y="20" width="80" height="40" fill="#abcdef"
              filter="url(#shadow)"/>
            <circle cx="160" cy="40" r="20" fill="#fedcba" filter="url(#glow)"/>
            <line x1="40" y1="120" x2="260" y2="120" stroke="#123456"
              stroke-width="2" marker-end="url(#arrow)"/>
            <rect x="280" y="150" width="20" height="20" fill="#00ff00"/>
          </svg>`
        }],
        elements: [],
        fallbackTextCount: 0,
        fallbackShapeCount: 4
      }],
      fonts: [],
      editableTextCount: 0,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 4,
      warnings: []
    }
    const artifact = await createEditablePptx({
      title: 'Residual effects',
      model,
      residualSvgRasterizer: async (request) => {
        rasterizations += 1
        rasterizedSvg = request.svg
        rasterizedPng = await rasterize(request)
        return rasterizedPng
      }
    })
    await writeAcceptancePptx('residual-effects', artifact.bytes)
    const files = unzipSync(artifact.bytes)
    const xml = slideXml(files, 1)

    expect(artifact.nativeVectorShapeCount).toBe(1)
    expect(artifact.fallbackShapeCount).toBe(4)
    expect(rasterizations).toBe(1)
    expect(xml).toContain('<a:srgbClr val="00FF00"/>')
    expect(xml).not.toContain('<a:outerShdw')
    expect(xml).not.toContain('<a:glow')
    expect(xml).not.toContain('<a:tailEnd type="triangle"')
    expect(rasterizedSvg).toContain('filter="url(#shadow)"')
    expect(rasterizedSvg).toContain('filter="url(#glow)"')
    expect(rasterizedSvg).toContain('marker-end="url(#arrow)"')
    expect(rasterizedSvg).not.toContain('fill="#00ff00"')
    const png = Buffer.from(rasterizedPng, 'base64')
    expect(png.byteLength).toBeGreaterThan(Buffer.from(transparentPng, 'base64').byteLength)
    expect(png.readUInt32BE(16)).toBe(427)
    expect(png.readUInt32BE(20)).toBe(240)
    expect(Object.entries(files).some(([name, bytes]) =>
      name.endsWith('.svg') && strFromU8(bytes) === rasterizedSvg)).toBe(true)

  })
})

async function compileFixture(fixtureName: string, relativePath: string) {
  const source = await readFile(resolve(repoRootPath, relativePath), 'utf8')
  return compileSource(fixtureName, source)
}

async function compileSource(fixtureName: string, source: string) {
  const rootPath = `/presentation-acceptance/${fixtureName}`
  const mainFilePath = `${rootPath}/main.typ`
  const workspace = createWorkspaceState({
    rootPath,
    mainFilePath,
    files: { [mainFilePath]: source }
  })
  const model = await client.compilePresentationModel({ workspace })
  const artifact = await createEditablePptx({
    title: fixtureName,
    model,
    residualSvgRasterizer: async () => transparentPng
  })
  await writeAcceptancePptx(fixtureName, artifact.bytes)
  const files = unzipSync(artifact.bytes)
  return { model, artifact, files, slideXml: allSlideXml(files) }
}

function assertValidDeck(model: PresentationExportModel, files: Unzipped): void {
  const slides = Object.keys(files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/u.test(name))
  expect(slides).toHaveLength(model.pages.length)
  expect(strFromU8(files['[Content_Types].xml']!)).toContain(
    'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'
  )
  expect(strFromU8(files['ppt/presentation.xml']!)).toContain('<p:presentation')
  for (const name of slides) expect(strFromU8(files[name]!)).toContain('<p:sld')
}

function editableText(
  model: PresentationExportModel | PresentationExportModel['pages'][number]
): PresentationTextElement[] {
  const pages = 'pages' in model ? model.pages : [model]
  return pages.flatMap((page) => page.elements)
    .filter((element): element is PresentationTextElement => element.kind === 'text')
}

function vectorGroupCount(model: PresentationExportModel): number {
  return model.pages.reduce((count, page) => count + (page.vectorGroups?.length ?? 0), 0)
}

function allSlideXml(files: Unzipped): string {
  return Object.keys(files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/u.test(name))
    .sort((left, right) => slideNumber(left) - slideNumber(right))
    .map((name) => strFromU8(files[name]!))
    .join('\n')
}

function slideXml(files: Unzipped, number: number): string {
  return strFromU8(files[`ppt/slides/slide${number}.xml`]!)
}

function slideNumber(path: string): number {
  return Number(path.match(/slide(\d+)\.xml$/u)?.[1] ?? 0)
}

function textObjectContents(xml: string): string[] {
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  return Array.from(document.getElementsByTagName('p:sp')).map((shape) =>
    Array.from(shape.getElementsByTagName('a:t'))
      .map((text) => text.textContent ?? '')
      .join(''))
}

function hasPageSizedSelectableShape(xml: string, width: number, height: number): boolean {
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  const pageWidth = Math.round(width * 12_700)
  const pageHeight = Math.round(height * 12_700)
  return Array.from(document.getElementsByTagName('p:sp')).some((shape) => {
    const transform = shape.getElementsByTagName('a:xfrm').item(0)
    const offset = transform?.getElementsByTagName('a:off').item(0)
    const extent = transform?.getElementsByTagName('a:ext').item(0)
    return offset?.getAttribute('x') === '0' &&
      offset.getAttribute('y') === '0' &&
      Number(extent?.getAttribute('cx')) === pageWidth &&
      Number(extent?.getAttribute('cy')) === pageHeight
  })
}

async function writeAcceptancePptx(name: string, bytes: Uint8Array): Promise<void> {
  const outputDirectory = process.env.TYLINA_PPTX_ACCEPTANCE_OUTPUT ??
    resolve(repoRootPath, 'artifacts/pptx-qa')
  await mkdir(outputDirectory, { recursive: true })
  await writeFile(resolve(outputDirectory, `${name}.pptx`), bytes)
}
