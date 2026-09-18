// Agent page inspection defaults to a layout-readable raster rather than an
// export-quality raster. Agents can request a higher exact PPI when small
// text or fine detail needs another pass. Keep export's default independent.
export const DEFAULT_MCP_PAGE_PPI = 72
export const DEFAULT_MCP_EXPORT_PPI = 144
export const MIN_MCP_PAGE_PPI = 12
export const MAX_MCP_PAGE_PPI = 288
export const DEFAULT_MCP_OVERVIEW_PAGE_COUNT = 6
export const MAX_MCP_OVERVIEW_PAGE_COUNT = 8
export const DEFAULT_MCP_OVERVIEW_PPI = 48
export const MIN_MCP_OVERVIEW_PPI = 36
export const MAX_MCP_OVERVIEW_PPI = 72
