import { readTemplateResponse } from './response'
import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import { createTemplateCatalog } from '@tylina/templates/catalog'

import { TYPST_PREVIEW_PACKAGE_INDEX_URL } from '@tylina/templates/catalog'
export { TYPST_PREVIEW_PACKAGE_INDEX_URL } from '@tylina/templates/catalog'

export async function fetchTypstPreviewPackageIndex(
  fetchIndex: typeof fetch = fetch
): Promise<unknown[]> {
  const response = await fetchIndex(TYPST_PREVIEW_PACKAGE_INDEX_URL)
  if (!response.ok) {
    throw new Error(`Failed to fetch Typst package index: ${response.status}`)
  }
  const value: unknown = JSON.parse((await readTemplateResponse(response, 16 * 1024 * 1024)).toString('utf8'))
  return Array.isArray(value) ? value : []
}

export async function loadTypstPreviewTemplateCatalog(
  fetchIndex: typeof fetch = fetch
): Promise<TemplateCatalogPackage[]> {
  return createTemplateCatalog(
    await fetchTypstPreviewPackageIndex(fetchIndex)
  )
}
