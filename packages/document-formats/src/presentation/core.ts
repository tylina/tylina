import {
  createEditablePptx as createPortableEditablePptx,
  createVisualPptx as createPortableVisualPptx
} from '@typ2pptx/core'
import type {
  PresentationExportModel,
  ResidualSvgRasterizer
} from '@typ2pptx/core'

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

/** Node hosts use the portable writer's Rust-backed canvas fallback. */
export function createEditablePptx(
  request: EditablePresentationRequest
): Promise<PresentationArtifact> {
  return createPortableEditablePptx(request)
}

/** Browser hosts inject their Worker-compatible Rust/WASM fallback. */
export function createEditablePptxWithRasterizer(
  request: EditablePresentationRequest,
  residualSvgRasterizer: ResidualSvgRasterizer
): Promise<PresentationArtifact> {
  return createPortableEditablePptx({ ...request, residualSvgRasterizer })
}
