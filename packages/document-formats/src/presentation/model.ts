import type { PresentationPageModel } from '@tylina/document-intelligence'

export function countEditablePresentationLinks(
  pages: readonly PresentationPageModel[]
): number {
  const pageIndexes = new Set(pages.map((page) => page.pageIndex))
  return pages.reduce((count, page) => count + page.elements.filter((element) =>
    element.kind === 'link'
      ? supportedPresentationExternalUrl(element.url) !== null
      : element.kind === 'slideLink' && pageIndexes.has(element.pageIndex)
  ).length, 0)
}

export function omittedSlideLinkWarning(count: number): string {
  return `Omitted ${count} internal link(s) whose target pages are not included in this PPTX.`
}

export function supportedPresentationExternalUrl(value: string): string | null {
  try {
    const url = new URL(value)
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.toString() : null
  } catch {
    return null
  }
}
