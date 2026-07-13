export const EDITOR_TOOLS_CHANNELS = {
  showFonts: 'tylina:editor-tools:show-fonts',
  showProfiling: 'tylina:editor-tools:show-profiling',
  showStatistics: 'tylina:editor-tools:show-statistics',
  loadProfilingTrace: 'tylina:editor-tools:load-profiling-trace'
} as const

export interface LoadProfilingTraceRequest {
  url: string
}

export interface EditorToolsApi {
  onShowFonts(handler: () => void): () => void
  onShowProfiling(handler: () => void): () => void
  onShowStatistics(handler: () => void): () => void
  loadProfilingTrace(request: LoadProfilingTraceRequest): Promise<ArrayBuffer>
}
