export const EDITOR_TOOLS_CHANNELS = {
  showFonts: 'tylina:editor-tools:show-fonts',
  showProfiling: 'tylina:editor-tools:show-profiling'
} as const

export interface EditorToolsApi {
  onShowFonts(handler: () => void): () => void
  onShowProfiling(handler: () => void): () => void
}
