import { createCanvas } from '@napi-rs/canvas'
import { expect, test } from 'vitest'

import { ingestSourceDocument } from '../src/ingestion/index'
import { createNodePdfOcrRuntimeAssets } from '../src/ingestion/pdf-ocr-node'

const realOcr = process.env.TYLINA_REAL_OCR === '1'

test.skipIf(!realOcr)('recognizes a raster-only PDF with the real Node Tesseract runtime', async () => {
  const canvas = createCanvas(1_200, 420)
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#111111'
  context.font = 'bold 86px Arial'
  context.fillText('Tylina OCR works', 96, 245)

  const result = await ingestSourceDocument({
    name: 'scanned-note.pdf',
    bytes: createJpegPdf(canvas.toBuffer('image/jpeg'), 1_200, 420),
    ocr: {
      mode: 'missing-pages',
      languages: ['eng'],
      ...(process.env.TYLINA_OCR_ASSETS_ROOT
        ? {
            runtimeAssets: createNodePdfOcrRuntimeAssets(
              process.env.TYLINA_OCR_ASSETS_ROOT
            )
          }
        : {})
    }
  })

  expect(result.markdown).toMatch(/Tylina OCR works/iu)
  expect(result.receipt.requiresOcr).toBe(false)
  expect(result.receipt.ocr).toMatchObject({
    provider: 'tesseract.js',
    providerVersion: '7.0.0',
    attemptedPages: 1,
    recognizedPages: 1,
    languages: ['eng']
  })
  if (process.env.TYLINA_OCR_ASSETS_ROOT) {
    expect(result.receipt.ocr?.modelVersion)
      .toBe('@tesseract.js-data/*@1.0.0/4.0.0_best_int')
  }
})

function createJpegPdf(jpeg: Uint8Array, width: number, height: number): Uint8Array<ArrayBuffer> {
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
  const result = Buffer.concat(chunks)
  return new Uint8Array(result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength))
}

function streamObject(contents: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from(`<< /Length ${contents.byteLength} >>\nstream\n`),
    contents,
    Buffer.from('\nendstream')
  ])
}
