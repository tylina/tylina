import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import { createTemplateCatalog } from '@tylina/templates/catalog'
import {
  fetchTypstPreviewPackageIndex,
  loadTypstPreviewPackageCatalog,
  TYPST_PREVIEW_PACKAGE_INDEX_URL
} from '@tylina/templates/package-index'

export {
  fetchTypstPreviewPackageIndex,
  loadTypstPreviewPackageCatalog,
  TYPST_PREVIEW_PACKAGE_INDEX_URL
}

export async function loadTypstPreviewTemplateCatalog(
  fetchIndex: typeof fetch = fetch
): Promise<TemplateCatalogPackage[]> {
  return createTemplateCatalog(
    await fetchTypstPreviewPackageIndex(fetchIndex)
  )
}
