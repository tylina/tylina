import type { PagePoint, PageSize } from '../index'

export interface RenderedSvgPage {
  pageIndex: number
  pageSize: PageSize
  pageOffset?: PagePoint
  svg: string
}

export interface RenderedPageSummaryItem {
  pageIndex: number
  pageSize: PageSize
}

export interface RenderedPageSummary {
  pages: RenderedPageSummaryItem[]
}

export interface RenderedPngPage {
  pageIndex: number
  pageSize: PageSize
  pixelWidth: number
  pixelHeight: number
  ppi: number
  pngBase64: string
}

export interface RenderedPngOverview {
  totalPageCount: number
  pages: RenderedPngPage[]
}
