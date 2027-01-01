import { useCallback, useLayoutEffect, useSyncExternalStore } from 'react'

import {
  DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES,
  normalizeEditorTypographyPreferences,
  type EditorSettingsApi,
  type EditorTypographyPreferences
} from '@tylina/editor-host/editor-settings'

export const EDITOR_TYPOGRAPHY_STORAGE_KEY = 'tylina.editorTypography'

let preferences: EditorTypographyPreferences | null = null
const listeners = new Set<() => void>()
let connectedSettings: EditorSettingsApi | null = null
let stopListening: (() => void) | null = null
let pendingWrites: {
  confirmed: EditorTypographyPreferences
  tail: Promise<void>
} | null = null

export function scaleSourceEditorLineHeight(
  baseLineHeight: number,
  fontSize: number
): number {
  return Math.round(baseLineHeight * fontSize / 13)
}

export function createInitialEditorTypographyPreferences(): EditorTypographyPreferences {
  try {
    const stored = window.localStorage.getItem(EDITOR_TYPOGRAPHY_STORAGE_KEY)
    if (!stored) return { ...DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES }
    return normalizeEditorTypographyPreferences(JSON.parse(stored)) ??
      { ...DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES }
  } catch {
    return { ...DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES }
  }
}

export function persistEditorTypographyPreferences(
  value: EditorTypographyPreferences
): void {
  const normalized = normalizeEditorTypographyPreferences(value)
  if (!normalized) return
  try {
    window.localStorage.setItem(
      EDITOR_TYPOGRAPHY_STORAGE_KEY,
      JSON.stringify(normalized)
    )
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

export function useEditorTypographyPreferences(
  editorSettings?: EditorSettingsApi
): { preferences: EditorTypographyPreferences } {
  const subscribe = useCallback(
    (listener: () => void) => subscribeToTypography(listener, editorSettings),
    [editorSettings]
  )
  return {
    preferences: useSyncExternalStore(
      subscribe,
      getTypographyPreferences,
      getTypographyPreferences
    )
  }
}

/** Effective text sizes belong at the Monaco/Agent boundary, never in persisted preferences. */
export function useEffectiveEditorTypography(editorSettings?: EditorSettingsApi) {
  const { preferences } = useEditorTypographyPreferences(editorSettings)
  return { preferences: {
    ...preferences,
    sourceFontSize: preferences.sourceFontSize * preferences.uiScale,
    aiFontSize: preferences.aiFontSize * preferences.uiScale
  } }
}

export function applyInterfaceTextScale(scale: number): void {
  document.documentElement.style.setProperty('--tylina-ui-scale', String(scale))
}

export function useInterfaceTextScale(editorSettings?: EditorSettingsApi): void {
  const { preferences } = useEditorTypographyPreferences(editorSettings)
  useLayoutEffect(() => applyInterfaceTextScale(preferences.uiScale), [preferences.uiScale])
}

export function updateEditorTypographyPreferences(
  editorSettings: EditorSettingsApi,
  update: Partial<EditorTypographyPreferences>
): Promise<void> {
  const previous = getTypographyPreferences()
  const next = normalizeEditorTypographyPreferences({ ...previous, ...update })
  if (!next) return Promise.resolve()

  // Only the first draft starts from a confirmed snapshot. Later drafts may
  // include changes that are still waiting for the host, or will be rejected.
  const writes = pendingWrites ?? { confirmed: previous, tail: Promise.resolve() }
  const request = writes.tail
    .catch(() => undefined)
    .then(() => editorSettings.updateTypographyPreferences(next))
  writes.tail = request
  pendingWrites = writes
  publishTypographyPreferences(next)

  return request.then(
    () => {
      writes.confirmed = next
      if (writes.tail === request) pendingWrites = null
    },
    (error: unknown) => {
      if (writes.tail === request) {
        pendingWrites = null
        publishTypographyPreferences(writes.confirmed)
      }
      throw error
    }
  )
}

function getTypographyPreferences(): EditorTypographyPreferences {
  preferences ??= createInitialEditorTypographyPreferences()
  return preferences
}

function subscribeToTypography(
  listener: () => void,
  editorSettings?: EditorSettingsApi
): () => void {
  // Refresh from storage when the last subscriber has unmounted. A newly
  // mounted surface shares one snapshot with every other editor surface.
  if (listeners.size === 0) preferences = createInitialEditorTypographyPreferences()
  listeners.add(listener)
  if (editorSettings) connectTypographySettings(editorSettings)

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stopListening?.()
      stopListening = null
      connectedSettings = null
      preferences = null
    }
  }
}

function connectTypographySettings(editorSettings: EditorSettingsApi): void {
  if (connectedSettings === editorSettings) return
  stopListening?.()
  connectedSettings = editorSettings
  stopListening = editorSettings.onTypographyPreferencesChange((value) => {
    // Host echoes carry no request ID. In A → B → A the first echo can
    // match the latest draft; let the serialized promises settle it instead.
    if (pendingWrites) return
    const next = normalizeEditorTypographyPreferences(value)
    if (!next) return
    publishTypographyPreferences(next)
  })
}

function publishTypographyPreferences(next: EditorTypographyPreferences): void {
  if (sameTypographyPreferences(getTypographyPreferences(), next)) return
  preferences = next
  persistEditorTypographyPreferences(next)
  listeners.forEach((listener) => listener())
}

function sameTypographyPreferences(
  left: EditorTypographyPreferences,
  right: EditorTypographyPreferences
): boolean {
  return left.uiScale === right.uiScale &&
    left.sourceFontFamily === right.sourceFontFamily &&
    left.terminalFontFamily === right.terminalFontFamily &&
    left.sourceFontSize === right.sourceFontSize &&
    left.aiFontSize === right.aiFontSize
}
