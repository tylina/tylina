import { join } from 'node:path'

import {
  TESSERACT_MODEL_VERSION,
  type PdfOcrRuntimeAssets
} from './pdf-ocr'

/** Resolve the pinned Web asset tree for a Node/DSH OCR worker without network fallback. */
export function createNodePdfOcrRuntimeAssets(
  webAssetsRootPath: string
): PdfOcrRuntimeAssets {
  const root = join(webAssetsRootPath, 'ocr', 'tesseract')
  return {
    workerPath: join(root, 'node', 'worker.cjs'),
    corePath: join(root, 'node'),
    langPath: join(root, 'lang'),
    modelVersion: TESSERACT_MODEL_VERSION,
    nodeModulePath: join(root, 'node', 'main.cjs')
  }
}
