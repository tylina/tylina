import {
  createEditablePptx as createNodeEditablePptx,
  createEditablePptxWithRasterizer
} from './core'

export { createVisualPptx } from './core'

export type {
  EditablePresentationRequest,
  PresentationArtifact,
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
  PresentationVectorGroup,
  VisualPresentationPage,
  VisualPresentationRequest
} from './core'

import type {
  EditablePresentationRequest,
  PresentationArtifact
} from './core'

/** Keep Tylina's compiler model at this boundary; the portable writer owns OOXML. */
export function createEditablePptx(
  request: EditablePresentationRequest
): Promise<PresentationArtifact> {
  return isBrowserRuntime()
    ? createEditablePptxWithRasterizer(request, rasterizeResidualSvgInBrowser)
    : createNodeEditablePptx(request)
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
