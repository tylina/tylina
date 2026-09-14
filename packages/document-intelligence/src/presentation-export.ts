export interface PresentationTextElement {
  kind: 'text'
  x: number
  y: number
  width: number
  height: number
  text: string
  fontFamily: string
  fontSize: number
  color: string
  bold: boolean
  italic: boolean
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

export type PresentationEditableElement =
  | PresentationTextElement
  | PresentationLinkElement
  | PresentationSlideLinkElement

export interface PresentationPageModel {
  pageIndex: number
  width: number
  height: number
  nonTextSvg: string
  nonTextPngBase64: string
  elements: PresentationEditableElement[]
  fallbackTextCount: number
}

export interface PresentationExportModel {
  pages: PresentationPageModel[]
  fonts: string[]
  editableTextCount: number
  fallbackTextCount: number
  warnings: string[]
}
