import {
  createEditablePptx as createPortableEditablePptx,
  createVisualPptx as createPortableVisualPptx
} from '@typ2pptx/core'
import type { PresentationExportModel } from '@tylina/document-intelligence'

import type { VisualPresentationPage } from './png-page'

export type { VisualPresentationPage } from './png-page'

export type {
  PresentationEditableElement,
  PresentationExportModel,
  PresentationFallbackLayer,
  PresentationLinkElement,
  PresentationPageBackground,
  PresentationImageElement,
  PresentationPageModel,
  PresentationRectangleElement,
  PresentationSlideLinkElement,
  PresentationTextElement,
  PresentationTextBox,
  PresentationVectorGroup
} from '@tylina/document-intelligence'

export interface PresentationArtifact {
  bytes: Uint8Array<ArrayBuffer>
  pageCount: number
  editableTextCount: number
  editableShapeCount: number
  editableLinkCount: number
  fallbackTextCount: number
  fallbackShapeCount: number
  nativeVectorShapeCount: number
  warnings: string[]
}

export interface VisualPresentationRequest {
  title: string
  pages: VisualPresentationPage[]
  notesByPageIndex?: ReadonlyMap<number, string>
}

export interface EditablePresentationRequest {
  title: string
  model: PresentationExportModel
  notesByPageIndex?: ReadonlyMap<number, string>
}

/** Keep Tylina's compiler model at this boundary; the portable writer owns OOXML. */
export function createVisualPptx(
  request: VisualPresentationRequest
): Promise<PresentationArtifact> {
  return createPortableVisualPptx(request)
}

/** Keep Tylina's compiler model at this boundary; the portable writer owns OOXML. */
export function createEditablePptx(
  request: EditablePresentationRequest
): Promise<PresentationArtifact> {
  return createPortableEditablePptx({
    ...request,
    ...(isBrowserRuntime() ? { residualSvgRasterizer: rasterizeResidualSvgInBrowser } : {})
  })
}

async function rasterizeResidualSvgInBrowser(request: {
  svg: string
  width: number
  height: number
}): Promise<string> {
  const { rasterizeResidualSvg } = await import('./residual-svg-rasterizer-browser')
  return rasterizeResidualSvg(request)
}

function isBrowserRuntime(): boolean {
  // Browser bundles can expose a compatibility `process` object through dependencies.
  // A Window or Worker global has a Location; a plain Node/DSH global does not.
  return typeof location !== 'undefined'
}
