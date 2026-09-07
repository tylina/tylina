export const TYLINA_WORKSPACE_VIEWS = ['workspaces', 'files'] as const
export const TYLINA_SIDEBAR_TOOLS = ['none', 'outline', 'thumbnails', 'bibliography', 'labels', 'nodes', 'git'] as const
export const TYLINA_HISTORY_VIEWS = ['closed', 'edits', 'git'] as const
export const TYLINA_PREVIEW_ZOOM_MIN = 0.1
export const TYLINA_PREVIEW_ZOOM_MAX = 10

/** Observable UI values; null means this host does not provide the surface. */
export interface TylinaViewState {
  mode: 'document' | 'split' | 'source'
  slides: boolean
  workspace: boolean
  agent: boolean | null
  terminal: boolean | null
  templates: boolean | null
  workspaceView: typeof TYLINA_WORKSPACE_VIEWS[number] | null
  sidebarTool: typeof TYLINA_SIDEBAR_TOOLS[number] | null
  history: typeof TYLINA_HISTORY_VIEWS[number] | null
  zoom: number | null
}

export const TYLINA_BOOLEAN_VIEW_TARGETS = ['slides', 'workspace', 'agent', 'terminal', 'templates'] as const
export type TylinaOwnedViewTarget = 'agent' | 'terminal' | 'workspaceView' | 'sidebarTool' | 'history' | 'zoom'
export const EMPTY_TYLINA_OWNED_VIEWS = { workspaceView: null, sidebarTool: null, history: null, zoom: null } as const
export type TylinaViewChange =
  | { target: 'workspaceView'; value: typeof TYLINA_WORKSPACE_VIEWS[number] }
  | { target: 'sidebarTool'; value: typeof TYLINA_SIDEBAR_TOOLS[number] }
  | { target: 'history'; value: typeof TYLINA_HISTORY_VIEWS[number] }
  | { target: 'zoom'; value: number }
  | { target: 'mode'; value: 'document' | 'split' }
  | { target: typeof TYLINA_BOOLEAN_VIEW_TARGETS[number]; value: boolean }

export function normalizeTylinaViewChange(value: unknown): TylinaViewChange | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (Object.keys(candidate).some((key) => key !== 'target' && key !== 'value')) return null
  if (candidate.target === 'workspaceView') {
    const value = TYLINA_WORKSPACE_VIEWS.find((value) => value === candidate.value)
    return value ? { target: 'workspaceView', value } : null
  }
  if (candidate.target === 'sidebarTool') {
    const value = TYLINA_SIDEBAR_TOOLS.find((value) => value === candidate.value)
    return value ? { target: 'sidebarTool', value } : null
  }
  if (candidate.target === 'history') {
    const value = TYLINA_HISTORY_VIEWS.find((value) => value === candidate.value)
    return value ? { target: 'history', value } : null
  }
  if (candidate.target === 'zoom') return typeof candidate.value === 'number' && Number.isFinite(candidate.value) &&
    candidate.value >= TYLINA_PREVIEW_ZOOM_MIN && candidate.value <= TYLINA_PREVIEW_ZOOM_MAX ? { target: 'zoom', value: candidate.value } : null
  if (candidate.target === 'mode') {
    return candidate.value === 'document' || candidate.value === 'split'
      ? { target: 'mode', value: candidate.value } : null
  }
  const target = TYLINA_BOOLEAN_VIEW_TARGETS.find((target) => candidate.target === target)
  return target && typeof candidate.value === 'boolean' ? { target, value: candidate.value } : null
}

export function normalizeTylinaViewState(value: unknown): TylinaViewState | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (candidate.mode !== 'document' && candidate.mode !== 'split' && candidate.mode !== 'source') return null
  if (typeof candidate.slides !== 'boolean' || typeof candidate.workspace !== 'boolean') return null
  if (['agent', 'terminal', 'templates'].some((key) => candidate[key] !== null && typeof candidate[key] !== 'boolean')) return null
  for (const target of ['workspaceView', 'sidebarTool', 'history', 'zoom'] as const) {
    if (candidate[target] !== null && !normalizeTylinaViewChange({ target, value: candidate[target] })) return null
  }
  return { workspaceView: candidate.workspaceView as TylinaViewState['workspaceView'],
    sidebarTool: candidate.sidebarTool as TylinaViewState['sidebarTool'], history: candidate.history as TylinaViewState['history'],
    zoom: candidate.zoom as number | null, mode: candidate.mode, slides: candidate.slides, workspace: candidate.workspace,
    agent: candidate.agent as boolean | null, terminal: candidate.terminal as boolean | null,
    templates: candidate.templates as boolean | null }
}
