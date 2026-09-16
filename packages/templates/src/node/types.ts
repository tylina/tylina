import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'

export type InitializeTemplatePackage = (
  template: TemplateCatalogPackage, targetDirPath: string
) => Promise<string>

export interface ResolvedTemplatePackage {
  packageRootPath: string
  templateRootPath: string
  entryPath: string
  thumbnailPath?: string
}

export type ResolveTemplatePackage = (template: TemplateCatalogPackage) => Promise<ResolvedTemplatePackage>

export type ExecuteTinymistCommand = (
  command: string,
  args: unknown[],
  signal?: AbortSignal
) => Promise<unknown>
