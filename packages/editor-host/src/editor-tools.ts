export const EDITOR_TOOLS_CHANNELS = {
  showFonts: 'tylina:editor-tools:show-fonts',
  showProfiling: 'tylina:editor-tools:show-profiling',
  showStatistics: 'tylina:editor-tools:show-statistics',
  showQuiver: 'tylina:editor-tools:show-quiver',
  showMathEditor: 'tylina:editor-tools:show-math-editor',
  showTableEditor: 'tylina:editor-tools:show-table-editor',
  showMermaidEditor: 'tylina:editor-tools:show-mermaid-editor',
  showDocumentSetup: 'tylina:editor-tools:show-document-setup',
  showPackagePrefix: 'tylina:editor-tools:show-package-prefix',
  showTheoremInsertion: 'tylina:editor-tools:show-theorem-insertion',
  showQuickInsert: 'tylina:editor-tools:show-quick-insert',
  showDocumentReuse: 'tylina:editor-tools:show-document-reuse',
  showAbout: 'tylina:editor-tools:show-about',
  loadProfilingTrace: 'tylina:editor-tools:load-profiling-trace'
} as const

export interface LoadProfilingTraceRequest {
  url: string
}

export interface ShowAboutPayload {
  version: string
}

export interface EditorToolsApi {
  onShowFonts(handler: () => void): () => void
  onShowProfiling?(handler: () => void): () => void
  onShowStatistics(handler: () => void): () => void
  onShowQuiver(handler: () => void): () => void
  onShowMathEditor(handler: () => void): () => void
  onShowTableEditor(handler: () => void): () => void
  onShowMermaidEditor(handler: () => void): () => void
  onShowDocumentSetup(handler: () => void): () => void
  onShowPackagePrefix(handler: () => void): () => void
  onShowTheoremInsertion(handler: () => void): () => void
  onShowQuickInsert(handler: () => void): () => void
  onShowDocumentReuse(handler: () => void): () => void
  onShowAbout(handler: (payload: ShowAboutPayload) => void): () => void
  loadProfilingTrace?(request: LoadProfilingTraceRequest): Promise<ArrayBuffer>
}

export function normalizeShowAboutPayload(value: unknown): ShowAboutPayload | null {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('version' in value) ||
    typeof value.version !== 'string'
  ) {
    return null
  }
  return { version: value.version }
}
