import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import { createTemplateCatalog } from '@tylina/templates/catalog'

export const TYPST_PREVIEW_PACKAGE_INDEX_URL =
  'https://packages.typst.org/preview/index.json'

export async function fetchTypstPreviewPackageIndex(
  fetchIndex: typeof fetch = fetch
): Promise<unknown[]> {
  const response = await fetchIndex(TYPST_PREVIEW_PACKAGE_INDEX_URL)
  if (!response.ok) {
    throw new Error(`Failed to fetch Typst package index: ${response.status}`)
  }
  const value = (await response.json()) as unknown
  return Array.isArray(value) ? value : []
}

export async function loadTypstPreviewTemplateCatalog(
  fetchIndex: typeof fetch = fetch
): Promise<TemplateCatalogPackage[]> {
  return createTemplateCatalog(
    await fetchTypstPreviewPackageIndex(fetchIndex)
  )
}
