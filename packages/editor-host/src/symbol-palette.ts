export const SYMBOL_PALETTE_CHANNELS = {
  show: 'tylina:symbol-palette:show'
} as const

export interface SymbolPaletteApi {
  onShow(handler: () => void): () => void
}
