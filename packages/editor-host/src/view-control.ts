/** Observable UI values; null means this host does not provide the surface. */
export interface TylinaViewState {
  mode: 'document' | 'split' | 'source'
  slides: boolean
  workspace: boolean
  agent: boolean | null
  terminal: boolean | null
  templates: boolean | null
}

export const TYLINA_BOOLEAN_VIEW_TARGETS = ['slides', 'workspace', 'agent', 'terminal', 'templates'] as const
export type TylinaViewChange =
  | { target: 'mode'; value: 'document' | 'split' }
  | { target: typeof TYLINA_BOOLEAN_VIEW_TARGETS[number]; value: boolean }

export function normalizeTylinaViewChange(value: unknown): TylinaViewChange | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (Object.keys(candidate).some((key) => key !== 'target' && key !== 'value')) return null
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
  return { mode: candidate.mode, slides: candidate.slides, workspace: candidate.workspace,
    agent: candidate.agent as boolean | null, terminal: candidate.terminal as boolean | null,
    templates: candidate.templates as boolean | null }
}
