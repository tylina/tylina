export type WhitespaceHintDisplay = 'off' | 'symbol' | 'color'

export const EDITOR_SETTINGS_CHANNELS = {
  setWhitespaceHintDisplay: 'tylina:editor-settings:set-whitespace-hint-display',
  updateWhitespaceHintDisplay: 'tylina:editor-settings:update-whitespace-hint-display'
} as const

export interface EditorSettingsApi {
  updateWhitespaceHintDisplay(display: WhitespaceHintDisplay): Promise<void>
  onWhitespaceHintDisplayChange(
    handler: (display: WhitespaceHintDisplay) => void
  ): () => void
}

export function normalizeWhitespaceHintDisplay(
  value: unknown
): WhitespaceHintDisplay | null {
  return value === 'off' || value === 'symbol' || value === 'color' ? value : null
}
