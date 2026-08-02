import type { PersistedWorkspaceOpenResult } from './workspace-persistence'

export const TEMPLATE_GALLERY_CHANNELS = {
  loadCatalog: 'tylina:template-gallery:load-catalog',
  loadBundledCatalog: 'tylina:template-gallery:load-bundled-catalog',
  loadState: 'tylina:template-gallery:load-state',
  setFavorite: 'tylina:template-gallery:set-favorite',
  initializeAsDraft: 'tylina:template-gallery:initialize-as-draft',
  initializeInFolder: 'tylina:template-gallery:initialize-in-folder',
  showBrowser: 'tylina:template-gallery:show-browser'
} as const

export type TemplateCatalogSource = 'typst-universe' | 'tylina-slides'

export interface TemplateCatalogPackage {
  source: TemplateCatalogSource
  spec: string
  namespace: string
  name: string
  version: string
  authors: string[]
  license: string
  description: string
  repository: string
  keywords: string[]
  categories: string[]
  disciplines: string[]
  updatedAt: number | null
  template: {
    path: string
    entrypoint: string
    thumbnail?: string | null
  }
  thumbnailUrl: string | null
}

export interface TemplateRecentEntry {
  source: TemplateCatalogSource
  spec: string
  name: string
  version: string
  description: string
  categories: string[]
  thumbnailUrl: string | null
  updatedAt: number
}

export interface TemplateGalleryState {
  version: 1
  updatedAt: number
  favoriteTemplateSpecs: string[]
  favoriteTemplates: TemplateRecentEntry[]
  recentTemplates: TemplateRecentEntry[]
}

export interface TemplateGalleryApi {
  loadCatalog(): Promise<TemplateCatalogPackage[]>
  loadBundledCatalog(): Promise<TemplateCatalogPackage[]>
  loadState(): Promise<TemplateGalleryState>
  setFavorite(template: TemplateCatalogPackage, isFavorite: boolean): Promise<TemplateGalleryState>
  initializeAsDraft(template: TemplateCatalogPackage): Promise<PersistedWorkspaceOpenResult>
  initializeInFolder(template: TemplateCatalogPackage): Promise<PersistedWorkspaceOpenResult | null>
  onShowBrowser(handler: (payload: { spec?: string } | null) => void): () => void
}
