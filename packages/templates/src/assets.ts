import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'

export interface BundledTemplateAsset {
  template: TemplateCatalogPackage
  archive: { path: string; sha256: string; bytes: number }
}
