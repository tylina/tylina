export interface PresentationTextElement {
  kind: 'text'
  paintOrder: number
  x: number
  y: number
  width: number
  height: number
  text: string
  fontFamily: string
  fontSize: number
  baseline: number
  color: string
  bold: boolean
  italic: boolean
  /** Compiler-provided base writing direction for this isolated or owned run. */
  rtl: boolean
  /** Compiler-owned line/paragraph metadata, or null when this run must stay isolated. */
  textBox: PresentationTextBox | null
}

export interface PresentationTextBox {
  id: string
  paragraphId: string
  lineIndex: number
  x: number
  width: number
  alignment: 'left' | 'center' | 'right' | 'justify'
  reflow: boolean
  lineSpacing?: number
}

export interface PresentationLinkElement {
  kind: 'link'
  x: number
  y: number
  width: number
  height: number
  url: string
}

export interface PresentationSlideLinkElement {
  kind: 'slideLink'
  x: number
  y: number
  width: number
  height: number
  pageIndex: number
}

export interface PresentationRectangleElement {
  kind: 'rectangle'
  paintOrder: number
  x: number
  y: number
  width: number
  height: number
  fillColor: string
}

export interface PresentationImageElement {
  kind: 'image'
  paintOrder: number
  x: number
  y: number
  width: number
  height: number
  mediaType: 'image/png' | 'image/jpeg' | 'image/gif'
  dataBase64: string
  altText: string
}

export type PresentationEditableElement =
  | PresentationTextElement
  | PresentationRectangleElement
  | PresentationImageElement
  | PresentationLinkElement
  | PresentationSlideLinkElement

export interface PresentationVectorGroup {
  id: string
  kind: 'math'
  x: number
  y: number
  width: number
  height: number
}

export interface PresentationFallbackLayer {
  kind: 'fallback'
  paintOrder: number
  svg: string
}

export type PresentationPageBackground =
  | { kind: 'solid'; color: string }
  | { kind: 'svg'; svg: string }

export interface PresentationPageModel {
  pageIndex: number
  width: number
  height: number
  /** Compiler-owned page paint. Exporters must not expose it as a selectable object. */
  background?: PresentationPageBackground | null
  fallbackLayers: PresentationFallbackLayer[]
  elements: PresentationEditableElement[]
  vectorGroups?: PresentationVectorGroup[]
  fallbackTextCount: number
  fallbackShapeCount: number
}

export interface PresentationExportModel {
  pages: PresentationPageModel[]
  fonts: string[]
  editableTextCount: number
  editableShapeCount: number
  fallbackTextCount: number
  fallbackShapeCount: number
  warnings: string[]
}
