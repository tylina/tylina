import { useCallback, useState } from 'react'

export type OutlineSidebarMode = 'document' | 'slides'
export type OutlineSidebarView = 'outline' | 'thumbnails'

export interface OutlineSidebarViewPreferences {
  document: OutlineSidebarView | null
  slides: OutlineSidebarView | null
}

export const OUTLINE_SIDEBAR_VIEW_STORAGE_KEY =
  'tylina.outlineSidebarViewPreferences'

export const DEFAULT_OUTLINE_SIDEBAR_VIEW_PREFERENCES: OutlineSidebarViewPreferences = {
  document: null,
  slides: null
}

export function resolveOutlineSidebarView(
  preferences: OutlineSidebarViewPreferences,
  mode: OutlineSidebarMode
): OutlineSidebarView {
  return preferences[mode] ?? (mode === 'slides' ? 'thumbnails' : 'outline')
}

export function createInitialOutlineSidebarViewPreferences(): OutlineSidebarViewPreferences {
  try {
    return normalizeOutlineSidebarViewPreferences(
      JSON.parse(window.localStorage.getItem(OUTLINE_SIDEBAR_VIEW_STORAGE_KEY) ?? 'null')
    ) ?? DEFAULT_OUTLINE_SIDEBAR_VIEW_PREFERENCES
  } catch {
    return DEFAULT_OUTLINE_SIDEBAR_VIEW_PREFERENCES
  }
}

export function persistOutlineSidebarViewPreferences(
  preferences: OutlineSidebarViewPreferences
): void {
  try {
    window.localStorage.setItem(
      OUTLINE_SIDEBAR_VIEW_STORAGE_KEY,
      JSON.stringify(preferences)
    )
  } catch {
    // Sidebar switching remains available when localStorage is unavailable.
  }
}

export function useOutlineSidebarViewPreference(
  slidesModeEnabled: boolean
): {
  mode: OutlineSidebarMode
  preferences: OutlineSidebarViewPreferences
  view: OutlineSidebarView
  setView(view: OutlineSidebarView): void
} {
  const [preferences, setPreferences] = useState(
    createInitialOutlineSidebarViewPreferences
  )
  const mode: OutlineSidebarMode = slidesModeEnabled ? 'slides' : 'document'
  const setView = useCallback((view: OutlineSidebarView): void => {
    setPreferences((current) => {
      if (current[mode] === view) return current
      const next = { ...current, [mode]: view }
      persistOutlineSidebarViewPreferences(next)
      return next
    })
  }, [mode])

  return {
    mode,
    preferences,
    view: resolveOutlineSidebarView(preferences, mode),
    setView
  }
}

function normalizeOutlineSidebarViewPreferences(
  value: unknown
): OutlineSidebarViewPreferences | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const document = normalizeOutlineSidebarView(record.document)
  const slides = normalizeOutlineSidebarView(record.slides)
  if (document === undefined || slides === undefined) return null
  return { document, slides }
}

function normalizeOutlineSidebarView(
  value: unknown
): OutlineSidebarView | null | undefined {
  if (value === null || value === 'outline' || value === 'thumbnails') return value
  return undefined
}
