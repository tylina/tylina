export type PresenterKeyboardAction =
  | 'previous-page'
  | 'next-page'
  | 'first-page'
  | 'last-page'
  | 'toggle-fullscreen'
  | 'exit-presenter'
  | 'open-page-jump'

export interface PresenterKeyboardShortcut {
  key: string
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  isComposing?: boolean
}

export function firstPresenterPage<T extends { pageIndex: number }>(
  pages: readonly T[]
): T | undefined {
  let firstPage: T | undefined
  for (const page of pages) {
    if (!firstPage || page.pageIndex < firstPage.pageIndex) firstPage = page
  }
  return firstPage
}

export function isLandscapePresenterPage(
  page: { pageSize: { width: number; height: number } } | null | undefined
): boolean {
  return Boolean(
    page &&
    Number.isFinite(page.pageSize.width) &&
    Number.isFinite(page.pageSize.height) &&
    page.pageSize.width > page.pageSize.height
  )
}

export function clampPresenterPageOrdinal(
  desiredOrdinal: number,
  pageCount: number
): number {
  const normalizedPageCount = normalizePageCount(pageCount)
  if (normalizedPageCount === 0) return 0

  const normalizedOrdinal = Number.isFinite(desiredOrdinal)
    ? Math.trunc(desiredOrdinal)
    : 0
  return Math.min(normalizedPageCount - 1, Math.max(0, normalizedOrdinal))
}

export function applyPresenterPageAction({
  currentOrdinal,
  pageCount,
  action
}: {
  currentOrdinal: number
  pageCount: number
  action: PresenterKeyboardAction
}): number {
  const normalizedPageCount = normalizePageCount(pageCount)
  if (normalizedPageCount === 0) return 0

  const current = clampPresenterPageOrdinal(currentOrdinal, normalizedPageCount)
  switch (action) {
    case 'previous-page':
      return clampPresenterPageOrdinal(current - 1, normalizedPageCount)
    case 'next-page':
      return clampPresenterPageOrdinal(current + 1, normalizedPageCount)
    case 'first-page':
      return 0
    case 'last-page':
      return normalizedPageCount - 1
    case 'toggle-fullscreen':
    case 'exit-presenter':
    case 'open-page-jump':
      return current
  }
}

export function presenterPageNumberToOrdinal(
  pageNumber: number,
  pageCount: number
): number {
  const ordinal = Number.isFinite(pageNumber) ? Math.trunc(pageNumber) - 1 : 0
  return clampPresenterPageOrdinal(ordinal, pageCount)
}

export function mapPresenterKeyboardShortcut(
  shortcut: PresenterKeyboardShortcut
): PresenterKeyboardAction | null {
  if (
    shortcut.isComposing ||
    shortcut.altKey ||
    shortcut.ctrlKey ||
    shortcut.metaKey
  ) {
    return null
  }

  switch (shortcut.key) {
    case 'ArrowLeft':
    case 'ArrowUp':
    case 'PageUp':
      return 'previous-page'
    case 'ArrowRight':
    case 'ArrowDown':
    case 'PageDown':
    case ' ':
    case 'Space':
    case 'Spacebar':
    case 'Enter':
      return 'next-page'
    case 'Home':
      return 'first-page'
    case 'End':
      return 'last-page'
    case 'Escape':
      return 'exit-presenter'
  }

  switch (shortcut.key.toLocaleLowerCase()) {
    case 'f':
      return 'toggle-fullscreen'
    case 'g':
      return 'open-page-jump'
    default:
      return null
  }
}

function normalizePageCount(pageCount: number): number {
  return Number.isFinite(pageCount) ? Math.max(0, Math.trunc(pageCount)) : 0
}
